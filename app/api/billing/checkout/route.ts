import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser } from "@/lib/auth-guard"
import { createPaygCheckoutSession, isStripeConfigured } from "@/lib/stripe"
import { logger } from "@/lib/logger"

/**
 * POST /api/billing/checkout
 * Starts a Stripe Checkout Session for RotaBeat's Pay-As-You-Go plan
 * (£4.00/active employee/month, £40.00/month minimum covering up to 10 employees).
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
        { success: false, message: "Only Business Owners or Head Office can manage billing." },
        { status: 403 }
      )
    }

    if (!isStripeConfigured()) {
      return NextResponse.json(
        {
          success: false,
          code: "STRIPE_NOT_CONFIGURED",
          message:
            "Stripe Checkout is ready, but STRIPE_SECRET_KEY is not configured in the server environment yet.",
        },
        { status: 503 }
      )
    }

    const ownerUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true },
    })

    if (!ownerUser?.email) {
      return NextResponse.json(
        { success: false, message: "A verified owner email address is required for billing." },
        { status: 400 }
      )
    }

    const origin = request.headers.get("origin") || undefined
    const checkout = await createPaygCheckoutSession({
      businessId: user.businessId,
      ownerEmail: ownerUser.email,
      origin,
    })

    return NextResponse.json({
      success: true,
      sessionId: checkout.sessionId,
      url: checkout.url,
      quantity: checkout.quantity,
    })
  } catch (error: any) {
    logger.error("POST /api/billing/checkout", error)
    return NextResponse.json(
      { success: false, message: error?.message || "Unable to create Stripe Checkout session." },
      { status: 500 }
    )
  }
}
