import { prisma } from "@/lib/prisma"

export const PAYG_UNIT_PRICE_PENCE = 400 // £4.00 per active employee / month
export const PAYG_MIN_BILLABLE_EMPLOYEES = 0 // No minimum employee floor
export const PAYG_MIN_MONTHLY_PENCE = 0 // No minimum monthly charge

export interface PaygEstimate {
  peakActiveEmployees: number
  billableEmployees: number
  extraEmployeesAboveMinimum: number
  unitPricePence: number
  minBillableEmployees: number
  minMonthlyPence: number
  totalPence: number
  formattedTotalGBP: string
  formattedUnitPriceGBP: string
  formattedMinMonthlyGBP: string
}

export function formatGBPFromPence(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`
}

/**
 * Pure Pay-As-You-Go pricing calculator:
 * - £4.00 per active employee per month
 * - No minimum employee floor (pay only for active employees: 1 = £4, 3 = £12, 5 = £20, 10 = £40)
 * - Billed on peak active employees during the billing period
 */
export function calculatePaygEstimate(params: {
  peakActiveEmployees: number
  unitPricePence?: number
  minBillableEmployees?: number
  minMonthlyPence?: number
}): PaygEstimate {
  const peak = Math.max(0, Math.floor(params.peakActiveEmployees))
  const unitPricePence = params.unitPricePence ?? PAYG_UNIT_PRICE_PENCE
  const minBillableEmployees = params.minBillableEmployees ?? PAYG_MIN_BILLABLE_EMPLOYEES
  const minMonthlyPence = params.minMonthlyPence ?? PAYG_MIN_MONTHLY_PENCE

  const billableEmployees = Math.max(minBillableEmployees, peak)
  const extraEmployeesAboveMinimum = Math.max(0, peak - minBillableEmployees)
  const totalPence = Math.max(minMonthlyPence, billableEmployees * unitPricePence)

  return {
    peakActiveEmployees: peak,
    billableEmployees,
    extraEmployeesAboveMinimum,
    unitPricePence,
    minBillableEmployees,
    minMonthlyPence,
    totalPence,
    formattedTotalGBP: formatGBPFromPence(totalPence),
    formattedUnitPriceGBP: formatGBPFromPence(unitPricePence),
    formattedMinMonthlyGBP: formatGBPFromPence(minMonthlyPence),
  }
}

export function toUtcDateIso(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

/**
 * Computes the active billing period start/end ISO dates (YYYY-MM-DD).
 * Uses Stripe's currentPeriodStart/End if present, otherwise current UTC calendar month.
 */
export function getBillingPeriodRange(
  subscription?: { currentPeriodStart: Date | null; currentPeriodEnd: Date | null } | null,
  now: Date = new Date()
): { periodStartIso: string; periodEndIso: string } {
  if (subscription?.currentPeriodStart && subscription?.currentPeriodEnd) {
    return {
      periodStartIso: toUtcDateIso(subscription.currentPeriodStart),
      periodEndIso: toUtcDateIso(subscription.currentPeriodEnd),
    }
  }

  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
  return {
    periodStartIso: toUtcDateIso(start),
    periodEndIso: toUtcDateIso(end),
  }
}

/**
 * Counts currently billable active employees & active locations for a business
 * and upserts today's UsageSnapshot record idempotently.
 *
 * Billable rules:
 * - Active Employee records (includes active Site Managers with Employee records) = BILLABLE
 * - Inactive / Left Employee records = NOT billable
 * - Business Owner / Head Office User accounts = NOT billable
 */
export async function recordDailyUsageSnapshot(businessId: string, dateIso: string = toUtcDateIso()) {
  const [activeEmployees, activeLocations] = await Promise.all([
    prisma.employee.count({
      where: { businessId, status: "active" },
    }),
    prisma.location.count({
      where: { businessId, status: "active" },
    }),
  ])

  const snapshot = await prisma.usageSnapshot.upsert({
    where: {
      businessId_date: {
        businessId,
        date: dateIso,
      },
    },
    update: {
      activeEmployees,
      activeLocations,
    },
    create: {
      businessId,
      date: dateIso,
      activeEmployees,
      activeLocations,
    },
  })

  return snapshot
}

/**
 * Batch-records daily usage snapshots across all non-cancelled businesses.
 * Designed to run from a daily scheduled cron job.
 */
export async function recordAllBusinessesDailySnapshots(dateIso: string = toUtcDateIso()) {
  const businesses = await prisma.business.findMany({
    where: {
      status: { in: ["trial", "active", "past_due"] },
    },
    select: {
      id: true,
      name: true,
      subscription: {
        select: {
          status: true,
          stripeSubscriptionId: true,
        },
      },
    },
  })

  const results: Array<{
    businessId: string
    businessName: string
    date: string
    activeEmployees: number
    activeLocations: number
    hasStripeSubscription: boolean
  }> = []

  for (const biz of businesses) {
    const snap = await recordDailyUsageSnapshot(biz.id, dateIso)
    results.push({
      businessId: biz.id,
      businessName: biz.name,
      date: snap.date,
      activeEmployees: snap.activeEmployees,
      activeLocations: snap.activeLocations,
      hasStripeSubscription: Boolean(biz.subscription?.stripeSubscriptionId),
    })
  }

  return results
}

/**
 * Returns the complete billing, subscription, and usage metering summary for a business.
 */
export async function getBusinessBillingSummary(businessId: string) {
  const now = new Date()

  const [
    business,
    existingSubscription,
    activeEmployees,
    inactiveEmployees,
    leftEmployees,
    activeLocations,
    totalLocations,
    ownerAndHeadOfficeCount,
    recentSnapshots,
  ] = await Promise.all([
    prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, name: true, slug: true, status: true, createdAt: true },
    }),
    prisma.subscription.findUnique({
      where: { businessId },
    }),
    prisma.employee.count({ where: { businessId, status: "active" } }),
    prisma.employee.count({ where: { businessId, status: "inactive" } }),
    prisma.employee.count({ where: { businessId, status: "left" } }),
    prisma.location.count({ where: { businessId, status: "active" } }),
    prisma.location.count({ where: { businessId } }),
    prisma.user.count({
      where: { businessId, role: { in: ["business_owner", "head_office"] } },
    }),
    prisma.usageSnapshot.findMany({
      where: { businessId },
      orderBy: { date: "desc" },
      take: 31,
    }),
  ])

  if (!business) {
    return null
  }

  // Ensure a subscription record always exists for legacy/edge tenants
  const subscription =
    existingSubscription ||
    (await prisma.subscription.create({
      data: {
        businessId,
        planCode: "payg_standard",
        billingModel: "payg",
        status: business.status === "active" ? "active" : "trial",
        unitPricePence: PAYG_UNIT_PRICE_PENCE,
        minBillableEmployees: PAYG_MIN_BILLABLE_EMPLOYEES,
        minMonthlyPence: PAYG_MIN_MONTHLY_PENCE,
      },
    }))

  const { periodStartIso, periodEndIso } = getBillingPeriodRange(subscription, now)

  const periodSnapshots = recentSnapshots.filter(
    (s) => s.date >= periodStartIso && s.date <= periodEndIso
  )

  // Peak active employees across current billing period snapshots AND live count
  const peakFromSnapshots = periodSnapshots.reduce(
    (max, s) => (s.activeEmployees > max ? s.activeEmployees : max),
    0
  )
  const peakActiveEmployees = Math.max(activeEmployees, peakFromSnapshots)

  const estimate = calculatePaygEstimate({
    peakActiveEmployees,
    unitPricePence: subscription.unitPricePence,
    minBillableEmployees: subscription.minBillableEmployees,
    minMonthlyPence: subscription.minMonthlyPence,
  })

  const trialEndsMs = subscription.trialEndsAt ? new Date(subscription.trialEndsAt).getTime() : null
  const isTrial = subscription.status === "trial"
  const trialDaysRemaining =
    isTrial && trialEndsMs !== null
      ? Math.max(0, Math.ceil((trialEndsMs - now.getTime()) / (1000 * 60 * 60 * 24)))
      : null
  const isTrialExpired = isTrial && trialEndsMs !== null && trialEndsMs <= now.getTime()

  let accessState: "active" | "trial" | "trial_expired" | "past_due" | "suspended" | "cancelled" =
    subscription.status as any
  if (isTrialExpired) {
    accessState = "trial_expired"
  }

  return {
    business,
    subscription: {
      id: subscription.id,
      planCode: subscription.planCode,
      billingModel: subscription.billingModel,
      status: subscription.status,
      unitPricePence: subscription.unitPricePence,
      minBillableEmployees: subscription.minBillableEmployees,
      minMonthlyPence: subscription.minMonthlyPence,
      trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
      currentPeriodStart: subscription.currentPeriodStart?.toISOString() ?? null,
      currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
      hasStripeCustomer: Boolean(subscription.stripeCustomerId),
      hasStripeSubscription: Boolean(subscription.stripeSubscriptionId),
      paymentMethodAttached: Boolean(
        subscription.paymentMethodAttached || subscription.stripeSubscriptionId
      ),
      paymentMethodBrand: subscription.paymentMethodBrand ?? null,
      paymentMethodLast4: subscription.paymentMethodLast4 ?? null,
    },
    accessState,
    trialDaysRemaining,
    isTrialExpired,
    billingPeriod: {
      start: periodStartIso,
      end: periodEndIso,
    },
    counts: {
      activeEmployees,
      inactiveEmployees,
      leftEmployees,
      activeLocations,
      totalLocations,
      nonBillableAdminAccounts: ownerAndHeadOfficeCount,
    },
    estimate,
    snapshots: recentSnapshots.map((s) => ({
      id: s.id,
      date: s.date,
      activeEmployees: s.activeEmployees,
      activeLocations: s.activeLocations,
      billableEmployees: Math.max(subscription.minBillableEmployees, s.activeEmployees),
    })),
  }
}
