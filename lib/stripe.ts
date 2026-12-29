import Stripe from "stripe"
import { prisma } from "@/lib/prisma"
import { logger } from "@/lib/logger"
import { logAuditEvent } from "@/lib/audit"
import { getBusinessBillingSummary, PAYG_MIN_BILLABLE_EMPLOYEES, PAYG_UNIT_PRICE_PENCE } from "@/lib/billing"
import type { BusinessStatus, SubscriptionStatus } from "@prisma/client"

let stripeSingleton: Stripe | null = null

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().startsWith("sk_"))
}

export function isStripeWebhookConfigured(): boolean {
  return Boolean(process.env.STRIPE_WEBHOOK_SECRET && process.env.STRIPE_WEBHOOK_SECRET.trim())
}

export function getStripeClient(): Stripe {
  if (!isStripeConfigured()) {
    throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY in environment variables.")
  }
  if (!stripeSingleton) {
    stripeSingleton = new Stripe(process.env.STRIPE_SECRET_KEY!.trim(), {
      typescript: true,
    })
  }
  return stripeSingleton
}

export function mapStripeStatusToLocal(stripeStatus: string): {
  subscriptionStatus: SubscriptionStatus
  businessStatus: BusinessStatus
} {
  switch (stripeStatus) {
    case "active":
      return { subscriptionStatus: "active", businessStatus: "active" }
    case "trialing":
      return { subscriptionStatus: "trial", businessStatus: "trial" }
    case "past_due":
      return { subscriptionStatus: "past_due", businessStatus: "past_due" }
    case "unpaid":
    case "paused":
    case "incomplete_expired":
      return { subscriptionStatus: "suspended", businessStatus: "suspended" }
    case "canceled":
      return { subscriptionStatus: "cancelled", businessStatus: "cancelled" }
    default:
      return { subscriptionStatus: "trial", businessStatus: "trial" }
  }
}

function getAppOrigin(fallbackOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || fallbackOrigin || "http://localhost:3000"
  return configured.replace(/\/$/, "")
}

/**
 * Ensures a Stripe Customer exists for the given business and persists stripeCustomerId.
 */
export async function getOrCreateStripeCustomer(params: {
  businessId: string
  businessName: string
  ownerEmail: string
  existingCustomerId?: string | null
}): Promise<string> {
  if (params.existingCustomerId) {
    return params.existingCustomerId
  }

  const stripe = getStripeClient()
  const customer = await stripe.customers.create({
    name: params.businessName,
    email: params.ownerEmail,
    metadata: {
      businessId: params.businessId,
      platform: "rotabeat",
    },
  })

  await prisma.subscription.update({
    where: { businessId: params.businessId },
    data: { stripeCustomerId: customer.id },
  })

  return customer.id
}

/**
 * Creates a Stripe Checkout Session for RotaBeat Pay-As-You-Go monthly billing.
 * Quantity is initialized to max(10, peakActiveEmployees) at £4.00/employee/month.
 */
export async function createPaygCheckoutSession(params: {
  businessId: string
  ownerEmail: string
  origin?: string
}) {
  const stripe = getStripeClient()
  const summary = await getBusinessBillingSummary(params.businessId)
  if (!summary) {
    throw new Error("Business not found.")
  }

  const customerId = await getOrCreateStripeCustomer({
    businessId: summary.business.id,
    businessName: summary.business.name,
    ownerEmail: params.ownerEmail,
    existingCustomerId: (
      await prisma.subscription.findUnique({
        where: { businessId: params.businessId },
        select: { stripeCustomerId: true },
      })
    )?.stripeCustomerId,
  })

  const quantity = Math.max(
    summary.subscription.minBillableEmployees || PAYG_MIN_BILLABLE_EMPLOYEES,
    summary.estimate.billableEmployees
  )
  const unitAmount = summary.subscription.unitPricePence || PAYG_UNIT_PRICE_PENCE
  const origin = getAppOrigin(params.origin)

  const configuredPriceId = process.env.STRIPE_PAYG_PRICE_ID?.trim()

  const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = configuredPriceId
    ? {
        price: configuredPriceId,
        quantity,
      }
    : {
        quantity,
        price_data: {
          currency: "gbp",
          unit_amount: unitAmount,
          recurring: { interval: "month" },
          product_data: {
            name: "RotaBeat Pay-As-You-Go Workforce Plan",
            description:
              "£4.00 per active employee/month (£40.00/month minimum covering up to 10 active staff). Owner & Head Office accounts free.",
          },
        },
      }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [lineItem],
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    success_url: `${origin}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/billing?checkout=cancelled`,
    metadata: {
      businessId: summary.business.id,
      planCode: summary.subscription.planCode,
    },
    subscription_data: {
      metadata: {
        businessId: summary.business.id,
        planCode: summary.subscription.planCode,
      },
    },
  })

  return {
    sessionId: session.id,
    url: session.url,
    quantity,
    unitAmount,
  }
}

/**
 * Creates a Stripe Customer Billing Portal session so owners can update cards & download invoices.
 */
export async function createBillingPortalSession(params: {
  businessId: string
  origin?: string
}) {
  const stripe = getStripeClient()
  const sub = await prisma.subscription.findUnique({
    where: { businessId: params.businessId },
    select: { stripeCustomerId: true },
  })

  if (!sub?.stripeCustomerId) {
    throw new Error("No Stripe billing account exists yet. Please activate a subscription first.")
  }

  const origin = getAppOrigin(params.origin)
  const portal = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${origin}/billing`,
  })

  return { url: portal.url }
}

/**
 * Syncs a business's peak active employee billable quantity (min 10) to its active Stripe subscription.
 * Called during daily usage metering so upcoming Stripe invoices always match peak monthly usage.
 */
export async function syncStripeSubscriptionQuantity(businessId: string): Promise<{
  synced: boolean
  quantity?: number
  reason?: string
}> {
  if (!isStripeConfigured()) {
    return { synced: false, reason: "Stripe not configured" }
  }

  const sub = await prisma.subscription.findUnique({
    where: { businessId },
    select: { stripeSubscriptionId: true, status: true },
  })
  if (!sub?.stripeSubscriptionId || (sub.status !== "active" && sub.status !== "trial")) {
    return { synced: false, reason: "No active Stripe subscription" }
  }

  const summary = await getBusinessBillingSummary(businessId)
  if (!summary) return { synced: false, reason: "Business not found" }

  const targetQuantity = summary.estimate.billableEmployees
  const stripe = getStripeClient()

  const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId)
  const item = stripeSub.items.data[0]
  if (!item) {
    return { synced: false, reason: "Subscription item missing" }
  }

  if (item.quantity === targetQuantity) {
    return { synced: true, quantity: targetQuantity, reason: "Already up to date" }
  }

  await stripe.subscriptionItems.update(item.id, {
    quantity: targetQuantity,
    proration_behavior: "none",
  })

  return { synced: true, quantity: targetQuantity }
}

/**
 * Helper to read current_period_start / end safely across Stripe API versions.
 */
function extractPeriodDates(stripeSub: any): {
  currentPeriodStart: Date | null
  currentPeriodEnd: Date | null
} {
  const startSec =
    stripeSub?.current_period_start ??
    stripeSub?.items?.data?.[0]?.current_period_start ??
    null
  const endSec =
    stripeSub?.current_period_end ??
    stripeSub?.items?.data?.[0]?.current_period_end ??
    null

  return {
    currentPeriodStart: typeof startSec === "number" ? new Date(startSec * 1000) : null,
    currentPeriodEnd: typeof endSec === "number" ? new Date(endSec * 1000) : null,
  }
}

/**
 * Processes verified Stripe webhook events idempotently and updates
 * Subscription, Business status, Notifications, and AuditEvent tables.
 */
export async function handleStripeWebhookEvent(event: {
  id: string
  type: string
  data: { object: any }
}) {
  const obj = event.data.object

  switch (event.type) {
    case "checkout.session.completed": {
      const businessId: string | undefined = obj?.metadata?.businessId
      const stripeCustomerId: string | undefined =
        typeof obj?.customer === "string" ? obj.customer : obj?.customer?.id
      const stripeSubscriptionId: string | undefined =
        typeof obj?.subscription === "string" ? obj.subscription : obj?.subscription?.id

      if (!businessId) {
        logger.warn("STRIPE_WEBHOOK", `checkout.session.completed missing businessId metadata (${event.id})`)
        return { handled: false, reason: "missing_business_id" }
      }

      let currentPeriodStart: Date | null = null
      let currentPeriodEnd: Date | null = null

      if (stripeSubscriptionId && isStripeConfigured()) {
        try {
          const stripeSub = await getStripeClient().subscriptions.retrieve(stripeSubscriptionId)
          const period = extractPeriodDates(stripeSub)
          currentPeriodStart = period.currentPeriodStart
          currentPeriodEnd = period.currentPeriodEnd
        } catch (err) {
          logger.error("STRIPE_WEBHOOK retrieve subscription", err)
        }
      }

      await prisma.$transaction([
        prisma.subscription.update({
          where: { businessId },
          data: {
            status: "active",
            stripeCustomerId: stripeCustomerId || undefined,
            stripeSubscriptionId: stripeSubscriptionId || undefined,
            ...(currentPeriodStart ? { currentPeriodStart } : {}),
            ...(currentPeriodEnd ? { currentPeriodEnd } : {}),
          },
        }),
        prisma.business.update({
          where: { id: businessId },
          data: { status: "active" },
        }),
      ])

      await logAuditEvent({
        businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action: "SUBSCRIPTION_ACTIVATED",
        newValue: {
          stripeCustomerId,
          stripeSubscriptionId,
          eventId: event.id,
        },
        source: "stripe_webhook",
      })

      return { handled: true, businessId, action: "activated" }
    }

    case "customer.subscription.updated": {
      const stripeSubscriptionId: string | undefined = obj?.id
      const stripeCustomerId: string | undefined =
        typeof obj?.customer === "string" ? obj.customer : obj?.customer?.id
      const metadataBusinessId: string | undefined = obj?.metadata?.businessId

      const subRecord = await prisma.subscription.findFirst({
        where: metadataBusinessId
          ? { businessId: metadataBusinessId }
          : stripeSubscriptionId
            ? { stripeSubscriptionId }
            : stripeCustomerId
              ? { stripeCustomerId }
              : { id: "__none__" },
      })

      if (!subRecord) {
        return { handled: false, reason: "subscription_not_found" }
      }

      const { subscriptionStatus, businessStatus } = mapStripeStatusToLocal(obj?.status || "active")
      const { currentPeriodStart, currentPeriodEnd } = extractPeriodDates(obj)

      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: subRecord.id },
          data: {
            status: subscriptionStatus,
            stripeSubscriptionId: stripeSubscriptionId || subRecord.stripeSubscriptionId,
            stripeCustomerId: stripeCustomerId || subRecord.stripeCustomerId,
            ...(currentPeriodStart ? { currentPeriodStart } : {}),
            ...(currentPeriodEnd ? { currentPeriodEnd } : {}),
          },
        }),
        prisma.business.update({
          where: { id: subRecord.businessId },
          data: { status: businessStatus },
        }),
      ])

      await logAuditEvent({
        businessId: subRecord.businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action: "SUBSCRIPTION_STATUS_UPDATED",
        previousValue: { status: subRecord.status },
        newValue: { status: subscriptionStatus, stripeStatus: obj?.status, eventId: event.id },
        source: "stripe_webhook",
      })

      return { handled: true, businessId: subRecord.businessId, status: subscriptionStatus }
    }

    case "customer.subscription.deleted": {
      const stripeSubscriptionId: string | undefined = obj?.id
      const metadataBusinessId: string | undefined = obj?.metadata?.businessId

      const subRecord = await prisma.subscription.findFirst({
        where: metadataBusinessId
          ? { businessId: metadataBusinessId }
          : stripeSubscriptionId
            ? { stripeSubscriptionId }
            : { id: "__none__" },
      })

      if (!subRecord) {
        return { handled: false, reason: "subscription_not_found" }
      }

      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: subRecord.id },
          data: { status: "cancelled" },
        }),
        prisma.business.update({
          where: { id: subRecord.businessId },
          data: { status: "cancelled" },
        }),
      ])

      await logAuditEvent({
        businessId: subRecord.businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action: "SUBSCRIPTION_CANCELLED",
        previousValue: { status: subRecord.status },
        newValue: { status: "cancelled", eventId: event.id },
        source: "stripe_webhook",
      })

      return { handled: true, businessId: subRecord.businessId, status: "cancelled" }
    }

    case "invoice.payment_failed": {
      const stripeCustomerId: string | undefined =
        typeof obj?.customer === "string" ? obj.customer : obj?.customer?.id
      const stripeSubscriptionId: string | undefined =
        typeof obj?.subscription === "string" ? obj.subscription : obj?.subscription?.id

      const subRecord = await prisma.subscription.findFirst({
        where: stripeSubscriptionId
          ? { stripeSubscriptionId }
          : stripeCustomerId
            ? { stripeCustomerId }
            : { id: "__none__" },
      })

      if (!subRecord) {
        return { handled: false, reason: "subscription_not_found" }
      }

      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: subRecord.id },
          data: { status: "past_due" },
        }),
        prisma.business.update({
          where: { id: subRecord.businessId },
          data: { status: "past_due" },
        }),
      ])

      // Create an in-app warning notification for the Business Owner
      const firstSite = await prisma.location.findFirst({
        where: { businessId: subRecord.businessId },
        select: { id: true, name: true },
      })

      await prisma.appNotification
        .create({
          data: {
            businessId: subRecord.businessId,
            recipientRole: "business_owner",
            employeeName: "Billing System",
            siteId: firstSite?.id || "billing",
            siteName: firstSite?.name || "Organisation Billing",
            type: "billing_payment_failed",
            title: "Subscription Payment Failed",
            message:
              "Your latest RotaBeat Pay-As-You-Go invoice could not be charged. Please update your payment method in Billing to avoid service interruption.",
            timestamp: new Date().toISOString(),
            isWarning: true,
            metaJson: JSON.stringify({ link: "/billing", actionText: "Update Payment Method" }),
          },
        })
        .catch(() => {})

      await logAuditEvent({
        businessId: subRecord.businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action: "INVOICE_PAYMENT_FAILED",
        newValue: { invoiceId: obj?.id, amountDue: obj?.amount_due, eventId: event.id },
        source: "stripe_webhook",
      })

      return { handled: true, businessId: subRecord.businessId, status: "past_due" }
    }

    case "invoice.paid": {
      const stripeCustomerId: string | undefined =
        typeof obj?.customer === "string" ? obj.customer : obj?.customer?.id
      const stripeSubscriptionId: string | undefined =
        typeof obj?.subscription === "string" ? obj.subscription : obj?.subscription?.id

      const subRecord = await prisma.subscription.findFirst({
        where: stripeSubscriptionId
          ? { stripeSubscriptionId }
          : stripeCustomerId
            ? { stripeCustomerId }
            : { id: "__none__" },
      })

      if (!subRecord) {
        return { handled: false, reason: "subscription_not_found" }
      }

      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: subRecord.id },
          data: { status: "active" },
        }),
        prisma.business.update({
          where: { id: subRecord.businessId },
          data: { status: "active" },
        }),
      ])

      // Auto-resolve any past-due billing warnings
      await prisma.appNotification
        .updateMany({
          where: {
            businessId: subRecord.businessId,
            type: "billing_payment_failed",
            resolved: false,
          },
          data: { resolved: true, resolvedAt: new Date() },
        })
        .catch(() => {})

      await logAuditEvent({
        businessId: subRecord.businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action: "INVOICE_PAID",
        newValue: { invoiceId: obj?.id, amountPaid: obj?.amount_paid, eventId: event.id },
        source: "stripe_webhook",
      })

      return { handled: true, businessId: subRecord.businessId, status: "active" }
    }

    default:
      return { handled: false, reason: `unhandled_event_${event.type}` }
  }
}
