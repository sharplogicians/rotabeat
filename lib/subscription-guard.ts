import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import type { AuthUser } from "@/lib/auth-guard"

export interface SubscriptionAccessCheck {
  allowed: boolean
  state: "active" | "trial" | "trial_expired" | "past_due" | "suspended" | "cancelled"
  code?: "TRIAL_EXPIRED" | "SUBSCRIPTION_SUSPENDED" | "SUBSCRIPTION_CANCELLED"
  message?: string
  trialDaysRemaining?: number | null
}

/**
 * Evaluates whether a business is allowed to perform mutating operational actions
 * (creating locations, employees, shifts, rotas, managers).
 *
 * Read-only access, payroll CSV export, settings, and /billing remain accessible
 * so customers are never locked out of exporting data or paying an overdue invoice.
 */
export async function checkBusinessSubscriptionAccess(
  businessId: string
): Promise<SubscriptionAccessCheck> {
  const subscription = await prisma.subscription.findUnique({
    where: { businessId },
    select: {
      status: true,
      trialEndsAt: true,
    },
  })

  // Legacy/unprovisioned fallback: treat as active rather than unexpectedly locking out
  if (!subscription) {
    return { allowed: true, state: "active" }
  }

  if (subscription.status === "active") {
    return { allowed: true, state: "active" }
  }

  if (subscription.status === "past_due") {
    // Allow temporary grace access while showing prominent overdue banner
    return {
      allowed: true,
      state: "past_due",
      message: "Payment is past due. Please update your payment method in Billing to avoid suspension.",
    }
  }

  if (subscription.status === "trial") {
    if (!subscription.trialEndsAt) {
      return { allowed: true, state: "trial", trialDaysRemaining: null }
    }
    const nowMs = Date.now()
    const endsMs = new Date(subscription.trialEndsAt).getTime()
    if (endsMs > nowMs) {
      const days = Math.max(0, Math.ceil((endsMs - nowMs) / (1000 * 60 * 60 * 24)))
      return { allowed: true, state: "trial", trialDaysRemaining: days }
    }
    return {
      allowed: false,
      state: "trial_expired",
      code: "TRIAL_EXPIRED",
      trialDaysRemaining: 0,
      message:
        "Your 7-day free trial has ended. Please activate your Pay-As-You-Go subscription in Billing to continue adding or modifying operational records.",
    }
  }

  if (subscription.status === "suspended") {
    return {
      allowed: false,
      state: "suspended",
      code: "SUBSCRIPTION_SUSPENDED",
      message:
        "Your workspace is temporarily suspended due to unpaid billing. Please update your payment method in Billing to restore full access.",
    }
  }

  return {
    allowed: false,
    state: "cancelled",
    code: "SUBSCRIPTION_CANCELLED",
    message:
      "Your subscription is cancelled. Please reactivate Pay-As-You-Go billing to resume operational changes.",
  }
}

/**
 * Throws HTTP 402 Payment Required when the user's business cannot perform write operations.
 * Super Admins bypass subscription locks for support operations.
 */
export async function enforceActiveSubscription(user: AuthUser): Promise<void> {
  if (user.role === "super_admin" || !user.businessId) return

  const check = await checkBusinessSubscriptionAccess(user.businessId)
  if (!check.allowed) {
    throw NextResponse.json(
      {
        success: false,
        code: check.code || "PAYMENT_REQUIRED",
        subscriptionState: check.state,
        billingUrl: "/billing",
        message:
          check.message ||
          "An active subscription is required to perform this action. Please visit Billing.",
      },
      { status: 402 }
    )
  }
}
