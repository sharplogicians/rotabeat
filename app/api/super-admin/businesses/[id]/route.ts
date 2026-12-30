import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { calculatePaygEstimate } from "@/lib/billing"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/businesses/[id]
 * Detailed view of a single business with strictly scoped locations and per-location employee counts.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await enforceSuperAdmin(request)
    const { id } = await context.params

    const business = await prisma.business.findUnique({
      where: { id },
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
        subscription: true,
        onboardingProgress: {
          select: {
            percentComplete: true,
            completedAt: true,
          },
        },
        locations: {
          where: { businessId: id },
          orderBy: { createdAt: "asc" },
          include: {
            _count: {
              select: { employees: true },
            },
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

    if (!business) {
      return NextResponse.json(
        { success: false, message: "Business not found." },
        { status: 404 }
      )
    }

    // Active employee count per location belonging strictly to this business
    const activeByLocation = await prisma.employee.groupBy({
      by: ["primarySiteId"],
      where: { businessId: id, status: "active" },
      _count: { _all: true },
    })
    const activeLocMap = new Map<string, number>()
    for (const row of activeByLocation) {
      activeLocMap.set(row.primarySiteId, row._count._all)
    }

    const totalActiveEmployees = Array.from(activeLocMap.values()).reduce((sum, n) => sum + n, 0)

    const locations = business.locations.map((loc) => ({
      id: loc.id,
      name: loc.name,
      town: loc.town,
      address: loc.address,
      city: loc.city,
      postalCode: loc.postalCode,
      phone: loc.phone,
      status: loc.status,
      createdAt: loc.createdAt.toISOString(),
      totalEmployees: loc._count.employees,
      activeEmployees: activeLocMap.get(loc.id) ?? 0,
    }))

    const billingEstimate = calculatePaygEstimate({
      peakActiveEmployees: totalActiveEmployees,
      unitPricePence: business.subscription?.unitPricePence ?? 400,
      minBillableEmployees: business.subscription?.minBillableEmployees ?? 10,
      minMonthlyPence: business.subscription?.minMonthlyPence ?? 4000,
    })

    const recentAuditLogs = await prisma.auditEvent.findMany({
      where: { businessId: id },
      orderBy: { timestamp: "desc" },
      take: 15,
      select: {
        id: true,
        timestamp: true,
        userName: true,
        role: true,
        entity: true,
        action: true,
        reason: true,
        source: true,
      },
    })

    const owner = business.users[0] ?? null

    return NextResponse.json({
      success: true,
      business: {
        id: business.id,
        name: business.name,
        slug: business.slug,
        country: business.country,
        timeZone: business.timeZone,
        status: business.status,
        previousStatus: business.previousStatus,
        deactivatedAt: business.deactivatedAt?.toISOString() ?? null,
        archivedAt: business.archivedAt?.toISOString() ?? null,
        createdAt: business.createdAt.toISOString(),
        owner: owner
          ? {
              id: owner.id,
              name: owner.name,
              email: owner.email,
              verified: Boolean(owner.emailVerifiedAt),
              status: owner.status,
            }
          : null,
        totalLocations: business._count.locations,
        totalEmployees: business._count.employees,
        activeEmployees: totalActiveEmployees,
        totalUsers: business._count.users,
        onboardingPercent: business.onboardingProgress?.percentComplete ?? 0,
        subscription: business.subscription
          ? {
              planCode: business.subscription.planCode,
              billingModel: business.subscription.billingModel,
              status: business.subscription.status,
              trialEndsAt: business.subscription.trialEndsAt?.toISOString() ?? null,
              currentPeriodEnd: business.subscription.currentPeriodEnd?.toISOString() ?? null,
              hasStripeCustomer: Boolean(business.subscription.stripeCustomerId),
              hasStripeSubscription: Boolean(business.subscription.stripeSubscriptionId),
              estimateGBP: billingEstimate.formattedTotalGBP,
              billableEmployees: billingEstimate.billableEmployees,
            }
          : null,
      },
      locations,
      recentAuditLogs,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/businesses/[id]", err)
    return NextResponse.json(
      { success: false, message: "Failed to load business details." },
      { status: 500 }
    )
  }
}
