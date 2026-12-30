import { NextResponse } from "next/server"
import { getApiUser } from "@/lib/auth-guard"
import { getStripeClient, handleStripeWebhookEvent, isStripeConfigured } from "@/lib/stripe"
import { logger } from "@/lib/logger"

/**
 * POST /api/billing/verify-session
 * Verifies a completed Stripe Checkout session directly with Stripe's API
 * and activates the business subscription immediately on redirect back to /billing.
 * This ensures instant activation even before webhooks arrive (and on localhost).
 */
export async function POST(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    if (
      user.role !== "business_owner" &&
      user.role !== "head_office" &&
      user.role !== "super_admin"
    ) {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can verify billing sessions." },
        { status: 403 }
      )
    }

    if (!isStripeConfigured()) {
      return NextResponse.json(
        { success: false, message: "Stripe is not configured on this server." },
        { status: 503 }
      )
    }

    const body = await request.json().catch(() => null)
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : ""
    if (!sessionId || !sessionId.startsWith("cs_")) {
      return NextResponse.json(
        { success: false, message: "Invalid Stripe Checkout session ID." },
        { status: 400 }
      )
    }

    const stripe = getStripeClient()
    const session = await stripe.checkout.sessions.retrieve(sessionId)

    // Strict tenant ownership check — never allow verifying another business's checkout session
    if (session.metadata?.businessId !== user.businessId) {
      return NextResponse.json(
        { success: false, message: "Forbidden: This checkout session does not belong to your business." },
        { status: 403 }
      )
    }

    const isCompletedSubscription =
      session.mode === "subscription" &&
      session.status === "complete" &&
      (session.payment_status === "paid" || session.payment_status === "no_payment_required")
    const isCompletedSetup = session.mode === "setup" && session.status === "complete"

    if (!isCompletedSubscription && !isCompletedSetup) {
      return NextResponse.json(
        {
          success: false,
          message: "Checkout session is not yet completed.",
          sessionStatus: session.status,
          paymentStatus: session.payment_status,
        },
        { status: 400 }
      )
    }

    const result = await handleStripeWebhookEvent({
      id: `verify_${session.id}`,
      type: "checkout.session.completed",
      data: { object: session },
    })

    return NextResponse.json({
      success: true,
      message:
        (result as any)?.status === "trial"
          ? "Card saved! £0.00 charged today — billing starts automatically when your 7-day free trial ends."
          : "Subscription verified and activated!",
      ...result,
    })
  } catch (error: any) {
    logger.error("POST /api/billing/verify-session", error)
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to verify Stripe Checkout session." },
      { status: 500 }
    )
  }
}
