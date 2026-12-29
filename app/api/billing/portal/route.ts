import { NextResponse } from "next/server"
import { getApiUser } from "@/lib/auth-guard"
import { createBillingPortalSession, isStripeConfigured } from "@/lib/stripe"
import { logger } from "@/lib/logger"

/**
 * POST /api/billing/portal
 * Opens the Stripe Customer Billing Portal for updating payment methods,
 * viewing past invoices, or managing subscription cancellation.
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
        { success: false, message: "Only Business Owners or Head Office can access the billing portal." },
        { status: 403 }
      )
    }

    if (!isStripeConfigured()) {
      return NextResponse.json(
        {
          success: false,
          code: "STRIPE_NOT_CONFIGURED",
          message: "Stripe is not configured on this server (STRIPE_SECRET_KEY missing).",
        },
        { status: 503 }
      )
    }

    const origin = request.headers.get("origin") || undefined
    const portal = await createBillingPortalSession({
      businessId: user.businessId,
      origin,
    })

    return NextResponse.json({
      success: true,
      url: portal.url,
    })
  } catch (error: any) {
    logger.error("POST /api/billing/portal", error)
    return NextResponse.json(
      { success: false, message: error?.message || "Unable to open Stripe Billing Portal." },
      { status: 400 }
    )
  }
}
