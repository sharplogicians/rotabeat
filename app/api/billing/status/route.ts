import { NextResponse } from "next/server"
import { getApiUser } from "@/lib/auth-guard"
import { getBusinessBillingSummary } from "@/lib/billing"
import { isStripeConfigured, isStripeWebhookConfigured } from "@/lib/stripe"
import { logger } from "@/lib/logger"

/**
 * GET /api/billing/status
 * Returns tenant-scoped Pay-As-You-Go subscription status, active employee metering,
 * peak usage estimate, and daily UsageSnapshot history.
 */
export async function GET(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    const summary = await getBusinessBillingSummary(user.businessId)
    if (!summary) {
      return NextResponse.json({ success: false, message: "Business not found." }, { status: 404 })
    }

    const canManageBilling =
      user.role === "business_owner" ||
      user.role === "head_office" ||
      user.role === "super_admin"

    // Non-owners (e.g., managers) only receive minimal status needed for shell warnings
    if (!canManageBilling) {
      return NextResponse.json({
        success: true,
        canManageBilling: false,
        accessState: summary.accessState,
        trialDaysRemaining: summary.trialDaysRemaining,
        isTrialExpired: summary.isTrialExpired,
        subscription: {
          status: summary.subscription.status,
          trialEndsAt: summary.subscription.trialEndsAt,
        },
      })
    }

    return NextResponse.json({
      success: true,
      canManageBilling: true,
      stripeConfigured: isStripeConfigured(),
      stripeWebhookConfigured: isStripeWebhookConfigured(),
      ...summary,
    })
  } catch (error: any) {
    logger.error("GET /api/billing/status", error)
    return NextResponse.json(
      { success: false, message: "Failed to load billing status." },
      { status: 500 }
    )
  }
}
