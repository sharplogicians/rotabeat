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

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000

function sanitizeReturnPath(returnTo?: string | null): string {
  if (!returnTo || typeof returnTo !== "string") return "/billing"
  const trimmed = returnTo.trim()
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/billing"
  return trimmed.split("?")[0] || "/billing"
}

function buildPaygLineItem(quantity: number, unitAmount: number): Stripe.Checkout.SessionCreateParams.LineItem {
  const configuredPriceId = process.env.STRIPE_PAYG_PRICE_ID?.trim()
  if (configuredPriceId) {
    return {
      price: configuredPriceId,
      quantity,
    }
  }
  return {
    quantity,
    price_data: {
      currency: "gbp",
      unit_amount: unitAmount,
      recurring: { interval: "month" },
      product_data: {
        name: "RotaBeat Pay-As-You-Go Workforce Plan",
        description:
          "£4.00 per active employee/month — no minimum employee count. Owner & Head Office accounts are free; inactive or left staff are never billed.",
      },
    },
  }
}

async function extractCardSummary(stripe: Stripe, paymentMethodRef: any): Promise<{
  attached: boolean
  brand: string | null
  last4: string | null
}> {
  try {
    if (!paymentMethodRef) return { attached: false, brand: null, last4: null }
    const pm =
      typeof paymentMethodRef === "string"
        ? await stripe.paymentMethods.retrieve(paymentMethodRef)
        : paymentMethodRef
    if (pm?.card) {
      return {
        attached: true,
        brand: pm.card.brand || null,
        last4: pm.card.last4 || null,
      }
    }
    return { attached: Boolean(pm?.id), brand: null, last4: null }
  } catch {
    return { attached: false, brand: null, last4: null }
  }
}

/**
 * Creates a Stripe Checkout Session for RotaBeat Pay-As-You-Go monthly billing.
 * - NO 10-employee minimum: quantity = max(1, peakActiveEmployees) at £4.00/employee/month.
 * - During an active 7-day free trial: collects the card with £0.00 charged today and
 *   schedules billing automatically for when trialEndsAt is reached.
 * - If less than 48 hours remain in the trial, uses Checkout `mode: "setup"` (Stripe
 *   Checkout requires >=48h for `trial_end`), then creates the trialing subscription
 *   for the exact remaining time upon completion.
 */
export async function createPaygCheckoutSession(params: {
  businessId: string
  ownerEmail: string
  origin?: string
  returnTo?: string
}) {
  const stripe = getStripeClient()
  const summary = await getBusinessBillingSummary(params.businessId)
  if (!summary) {
    throw new Error("Business not found.")
  }

  const subRecord = await prisma.subscription.findUnique({
    where: { businessId: params.businessId },
    select: {
      stripeCustomerId: true,
      stripeSubscriptionId: true,
      status: true,
      trialEndsAt: true,
    },
  })

  const customerId = await getOrCreateStripeCustomer({
    businessId: summary.business.id,
    businessName: summary.business.name,
    ownerEmail: params.ownerEmail,
    existingCustomerId: subRecord?.stripeCustomerId,
  })

  // Stripe subscriptions require quantity >= 1; daily metering syncs the exact active count.
  const quantity = Math.max(1, summary.estimate.billableEmployees)
  const unitAmount = summary.subscription.unitPricePence || PAYG_UNIT_PRICE_PENCE
  const origin = getAppOrigin(params.origin)
  const returnPath = sanitizeReturnPath(params.returnTo)

  const trialEndsAt = subRecord?.trialEndsAt ? new Date(subRecord.trialEndsAt) : null
  const nowMs = Date.now()
  const remainingTrialMs =
    subRecord?.status === "trial" && trialEndsAt ? trialEndsAt.getTime() - nowMs : 0
  const hasActiveTrial = remainingTrialMs > 60 * 1000 // at least 1 minute remaining

  // Case B: Active trial with < 48h remaining -> Setup mode (save card now, create trialing sub for exact remaining hours)
  if (hasActiveTrial && remainingTrialMs < FORTY_EIGHT_HOURS_MS && trialEndsAt) {
    const setupSession = await stripe.checkout.sessions.create({
      mode: "setup",
      customer: customerId,
      currency: "gbp",
      success_url: `${origin}${returnPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}${returnPath}?checkout=cancelled`,
      metadata: {
        businessId: summary.business.id,
        planCode: summary.subscription.planCode,
        flow: "trial_card_setup",
        trialEndsAt: trialEndsAt.toISOString(),
        quantity: String(quantity),
      },
      setup_intent_data: {
        metadata: {
          businessId: summary.business.id,
          planCode: summary.subscription.planCode,
        },
      },
    })

    return {
      sessionId: setupSession.id,
      url: setupSession.url,
      quantity,
      unitAmount,
      mode: "setup" as const,
      trialEndsAt: trialEndsAt.toISOString(),
    }
  }

  // Case A (active trial >= 48h -> £0 due today, first payment on trialEndsAt)
  // Case C (trial expired / no trial -> charge immediately)
  const lineItem = buildPaygLineItem(quantity, unitAmount)
  const trialEndUnix =
    hasActiveTrial && trialEndsAt ? Math.floor(trialEndsAt.getTime() / 1000) : undefined

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    currency: "gbp",
    adaptive_pricing: { enabled: false },
    line_items: [lineItem],
    payment_method_collection: "always",
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    success_url: `${origin}${returnPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${returnPath}?checkout=cancelled`,
    metadata: {
      businessId: summary.business.id,
      planCode: summary.subscription.planCode,
      flow: trialEndUnix ? "trial_subscription" : "immediate_subscription",
    },
    subscription_data: {
      ...(trialEndUnix ? { trial_end: trialEndUnix } : {}),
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
    mode: "subscription" as const,
    trialEndsAt: trialEndUnix && trialEndsAt ? trialEndsAt.toISOString() : null,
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

  const targetQuantity = Math.max(1, summary.estimate.billableEmployees)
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
      let stripeSubscriptionId: string | undefined =
        typeof obj?.subscription === "string" ? obj.subscription : obj?.subscription?.id

      if (!businessId) {
        logger.warn("STRIPE_WEBHOOK", `checkout.session.completed missing businessId metadata (${event.id})`)
        return { handled: false, reason: "missing_business_id" }
      }

      const existingSub = await prisma.subscription.findUnique({
        where: { businessId },
        select: {
          status: true,
          planCode: true,
          unitPricePence: true,
          trialEndsAt: true,
          stripeSubscriptionId: true,
        },
      })

      let currentPeriodStart: Date | null = null
      let currentPeriodEnd: Date | null = null
      let localSubscriptionStatus: SubscriptionStatus = "active"
      let localBusinessStatus: BusinessStatus = "active"
      let cardInfo = { attached: false, brand: null as string | null, last4: null as string | null }

      // Setup mode flow (< 48h remaining in trial): save card + create trialing subscription for exact remaining time
      if (obj?.mode === "setup" && isStripeConfigured()) {
        const stripe = getStripeClient()
        const setupIntentId =
          typeof obj?.setup_intent === "string" ? obj.setup_intent : obj?.setup_intent?.id

        if (setupIntentId && stripeCustomerId) {
          const setupIntent = await stripe.setupIntents.retrieve(setupIntentId, {
            expand: ["payment_method"],
          })
          const pmId =
            typeof setupIntent.payment_method === "string"
              ? setupIntent.payment_method
              : setupIntent.payment_method?.id

          if (pmId) {
            cardInfo = await extractCardSummary(stripe, setupIntent.payment_method)
            await stripe.customers.update(stripeCustomerId, {
              invoice_settings: { default_payment_method: pmId },
            })

            const existingStripeSubId = stripeSubscriptionId || existingSub?.stripeSubscriptionId
            if (!existingStripeSubId) {
              const qty = Math.max(1, Number(obj?.metadata?.quantity || 1))
              const unitAmount = existingSub?.unitPricePence || PAYG_UNIT_PRICE_PENCE
              const configuredPriceId = process.env.STRIPE_PAYG_PRICE_ID?.trim()
              const subItem: Stripe.SubscriptionCreateParams.Item = configuredPriceId
                ? { price: configuredPriceId, quantity: qty }
                : {
                    quantity: qty,
                    price_data: {
                      currency: "gbp",
                      unit_amount: unitAmount,
                      recurring: { interval: "month" },
                      product: await (async () => {
                        const products = await stripe.products.list({ active: true, limit: 20 })
                        const found = products.data.find((p) => p.metadata?.planCode === "payg_standard")
                        if (found) return found.id
                        const created = await stripe.products.create({
                          name: "RotaBeat Pay-As-You-Go Workforce Plan",
                          description: "£4.00 per active employee/month — no minimum employee count.",
                          metadata: { planCode: "payg_standard" },
                        })
                        return created.id
                      })(),
                    },
                  }

              const trialEndDate = obj?.metadata?.trialEndsAt
                ? new Date(obj.metadata.trialEndsAt)
                : existingSub?.trialEndsAt
                  ? new Date(existingSub.trialEndsAt)
                  : null
              const trialEndUnix =
                trialEndDate && trialEndDate.getTime() > Date.now() + 60 * 1000
                  ? Math.floor(trialEndDate.getTime() / 1000)
                  : undefined

              const createdSub = await stripe.subscriptions.create({
                customer: stripeCustomerId,
                items: [subItem],
                default_payment_method: pmId,
                ...(trialEndUnix ? { trial_end: trialEndUnix } : {}),
                metadata: {
                  businessId,
                  planCode: existingSub?.planCode || "payg_standard",
                },
              })

              stripeSubscriptionId = createdSub.id
              const mapped = mapStripeStatusToLocal(createdSub.status)
              localSubscriptionStatus = mapped.subscriptionStatus
              localBusinessStatus = mapped.businessStatus
              const period = extractPeriodDates(createdSub)
              currentPeriodStart = period.currentPeriodStart
              currentPeriodEnd = period.currentPeriodEnd
            } else {
              stripeSubscriptionId = existingStripeSubId
              const existingStripeSub = await stripe.subscriptions.retrieve(existingStripeSubId)
              const mapped = mapStripeStatusToLocal(existingStripeSub.status)
              localSubscriptionStatus = mapped.subscriptionStatus
              localBusinessStatus = mapped.businessStatus
              const period = extractPeriodDates(existingStripeSub)
              currentPeriodStart = period.currentPeriodStart
              currentPeriodEnd = period.currentPeriodEnd
            }
          }
        }
      } else if (stripeSubscriptionId && isStripeConfigured()) {
        try {
          const stripe = getStripeClient()
          const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId, {
            expand: ["default_payment_method"],
          })
          const mapped = mapStripeStatusToLocal(stripeSub.status)
          localSubscriptionStatus = mapped.subscriptionStatus
          localBusinessStatus = mapped.businessStatus
          const period = extractPeriodDates(stripeSub)
          currentPeriodStart = period.currentPeriodStart
          currentPeriodEnd = period.currentPeriodEnd
          cardInfo = await extractCardSummary(stripe, stripeSub.default_payment_method)
        } catch (err) {
          logger.error("STRIPE_WEBHOOK retrieve subscription", err)
        }
      }

      await prisma.$transaction([
        prisma.subscription.update({
          where: { businessId },
          data: {
            status: localSubscriptionStatus,
            stripeCustomerId: stripeCustomerId || undefined,
            stripeSubscriptionId: stripeSubscriptionId || undefined,
            paymentMethodAttached: cardInfo.attached || Boolean(stripeSubscriptionId),
            ...(cardInfo.brand ? { paymentMethodBrand: cardInfo.brand } : {}),
            ...(cardInfo.last4 ? { paymentMethodLast4: cardInfo.last4 } : {}),
            ...(currentPeriodStart ? { currentPeriodStart } : {}),
            ...(currentPeriodEnd ? { currentPeriodEnd } : {}),
          },
        }),
        prisma.business.update({
          where: { id: businessId },
          data: { status: localBusinessStatus },
        }),
      ])

      await logAuditEvent({
        businessId,
        userName: "Stripe Billing",
        role: "business_owner",
        entity: "Subscription",
        action:
          localSubscriptionStatus === "trial"
            ? "TRIAL_CARD_ATTACHED"
            : "SUBSCRIPTION_ACTIVATED",
        newValue: {
          stripeCustomerId,
          stripeSubscriptionId,
          status: localSubscriptionStatus,
          cardLast4: cardInfo.last4,
          eventId: event.id,
        },
        source: "stripe_webhook",
      })

      return {
        handled: true,
        businessId,
        status: localSubscriptionStatus,
        action: localSubscriptionStatus === "trial" ? "card_saved_trialing" : "activated",
      }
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
          data: {
            status: "active",
            paymentMethodAttached: true,
          },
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
