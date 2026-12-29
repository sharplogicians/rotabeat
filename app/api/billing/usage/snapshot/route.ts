import { NextResponse } from "next/server"
import crypto from "crypto"
import { getApiUser } from "@/lib/auth-guard"
import {
  recordAllBusinessesDailySnapshots,
  recordDailyUsageSnapshot,
  toUtcDateIso,
} from "@/lib/billing"
import { syncStripeSubscriptionQuantity } from "@/lib/stripe"
import { logger } from "@/lib/logger"

function verifyCronSecret(request: Request): boolean {
  const configured = process.env.CRON_SECRET?.trim()
  if (!configured) return false

  const authHeader = request.headers.get("authorization") || ""
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : ""
  const headerSecret = request.headers.get("x-cron-secret")?.trim() || ""
  const candidate = bearer || headerSecret
  if (!candidate) return false

  const a = Buffer.from(candidate)
  const b = Buffer.from(configured)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * POST /api/billing/usage/snapshot
 *
 * Mode 1 (Daily Cron): Authenticated with `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`.
 *   Captures daily active employee & location counts for ALL active/trial/past_due businesses
 *   and syncs peak billable quantities to Stripe for active subscriptions.
 *
 * Mode 2 (Tenant Owner): Authenticated Business Owner / Head Office / Super Admin session.
 *   Captures/refreshes today's UsageSnapshot for their own business immediately.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))
    const requestedDate =
      typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : toUtcDateIso()

    // Mode 1: Automated daily cron job across all businesses
    if (verifyCronSecret(request)) {
      const results = await recordAllBusinessesDailySnapshots(requestedDate)

      const stripeSyncResults: Array<{ businessId: string; synced: boolean; quantity?: number }> = []
      for (const item of results) {
        if (item.hasStripeSubscription) {
          const syncRes = await syncStripeSubscriptionQuantity(item.businessId).catch((err) => {
            logger.error(`Stripe quantity sync failed for ${item.businessId}`, err)
            return { synced: false }
          })
          stripeSyncResults.push({
            businessId: item.businessId,
            synced: syncRes.synced,
            quantity: "quantity" in syncRes ? syncRes.quantity : undefined,
          })
        }
      }

      logger.info("USAGE_SNAPSHOT_CRON", `Captured ${results.length} daily snapshots for ${requestedDate}`)

      return NextResponse.json({
        success: true,
        mode: "cron",
        date: requestedDate,
        businessesCaptured: results.length,
        results,
        stripeSyncResults,
      })
    }

    // Mode 2: Authenticated owner capturing their own business's snapshot
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 }
      )
    }

    if (
      user.role !== "business_owner" &&
      user.role !== "head_office" &&
      user.role !== "super_admin"
    ) {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can record usage snapshots." },
        { status: 403 }
      )
    }

    const snapshot = await recordDailyUsageSnapshot(user.businessId, requestedDate)
    const stripeSync = await syncStripeSubscriptionQuantity(user.businessId).catch(() => ({
      synced: false,
    }))

    return NextResponse.json({
      success: true,
      mode: "tenant",
      snapshot,
      stripeSync,
    })
  } catch (error: any) {
    logger.error("POST /api/billing/usage/snapshot", error)
    return NextResponse.json(
      { success: false, message: "Failed to record usage snapshot." },
      { status: 500 }
    )
  }
}
