import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logger } from "@/lib/logger"
import type { BusinessStatus } from "@prisma/client"

export const dynamic = "force-dynamic"

const VALID_STATUSES = new Set<BusinessStatus>([
  "pending_verification",
  "trial",
  "active",
  "past_due",
  "suspended",
  "cancelled",
])

/**
 * GET /api/super-admin/businesses?search=&status=
 * Lists all registered businesses with exact DB location/employee counts,
 * owner info, and subscription status. Handles 0-location and 0-employee tenants cleanly.
 */
export async function GET(request: Request) {
  try {
    await enforceSuperAdmin(request)

    const { searchParams } = new URL(request.url)
    const search = (searchParams.get("search") || "").trim().toLowerCase()
    const statusParam = (searchParams.get("status") || "all").trim()

    const where: any = {}
    if (statusParam !== "all" && VALID_STATUSES.has(statusParam as BusinessStatus)) {
      where.status = statusParam as BusinessStatus
    }

    const businesses = await prisma.business.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        users: {
          where: { role: { in: ["business_owner", "head_office"] } },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            status: true,
          },
        },
        subscription: {
          select: {
            id: true,
            planCode: true,
            billingModel: true,
            status: true,
            unitPricePence: true,
            minBillableEmployees: true,
            minMonthlyPence: true,
            trialEndsAt: true,
            currentPeriodEnd: true,
            stripeCustomerId: true,
            stripeSubscriptionId: true,
          },
        },
        _count: {
          select: {
            locations: true,
            employees: true,
            users: true,
          },
        },
      },
    })

    // Exact active employee counts grouped by businessId
    const activeEmpGroups = await prisma.employee.groupBy({
      by: ["businessId"],
      where: { status: "active", businessId: { not: null } },
      _count: { _all: true },
    })
    const activeEmpMap = new Map<string, number>()
    for (const g of activeEmpGroups) {
      if (g.businessId) activeEmpMap.set(g.businessId, g._count._all)
    }

    let formatted = businesses.map((b) => {
      const owner = b.users[0] ?? null
      return {
        id: b.id,
        name: b.name,
        slug: b.slug,
        country: b.country,
        timeZone: b.timeZone,
        status: b.status,
        previousStatus: b.previousStatus,
        deactivatedAt: b.deactivatedAt?.toISOString() ?? null,
        archivedAt: b.archivedAt?.toISOString() ?? null,
        createdAt: b.createdAt.toISOString(),
        ownerName: owner?.name ?? "—",
        ownerEmail: owner?.email ?? "—",
        ownerVerified: Boolean(owner?.emailVerifiedAt),
        totalLocations: b._count.locations,
        totalEmployees: b._count.employees,
        activeEmployees: activeEmpMap.get(b.id) ?? 0,
        totalUsers: b._count.users,
        subscriptionStatus: b.subscription?.status ?? "trial",
        planCode: b.subscription?.planCode ?? "payg_standard",
        trialEndsAt: b.subscription?.trialEndsAt?.toISOString() ?? null,
        hasStripeSubscription: Boolean(b.subscription?.stripeSubscriptionId),
      }
    })

    if (search) {
      formatted = formatted.filter(
        (b) =>
          b.name.toLowerCase().includes(search) ||
          b.slug.toLowerCase().includes(search) ||
          b.ownerName.toLowerCase().includes(search) ||
          b.ownerEmail.toLowerCase().includes(search)
      )
    }

    return NextResponse.json({
      success: true,
      total: formatted.length,
      businesses: formatted,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/businesses", err)
    return NextResponse.json(
      { success: false, message: "Failed to load businesses." },
      { status: 500 }
    )
  }
}
