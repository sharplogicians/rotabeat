import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { calculatePaygEstimate } from "@/lib/billing"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/businesses/[id]
 * Detailed view of a single business with strictly scoped locations,
 * per-location employee counts, paired devices, operational metrics,
 * billing card metadata, legal compliance, users, and recent audit logs.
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
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            emailVerifiedAt: true,
            status: true,
            createdAt: true,
          },
        },
        subscription: true,
        onboardingProgress: {
          select: {
            percentComplete: true,
            completedAt: true,
            welcomeViewed: true,
            locationAdded: true,
            settingsConfigured: true,
            managerAdded: true,
            employeesAdded: true,
            firstRotaPublished: true,
            kioskActivated: true,
            firstCycleCompleted: true,
          },
        },
        locations: {
          where: { businessId: id },
          orderBy: { createdAt: "asc" },
          include: {
            _count: {
              select: { employees: true, shifts: true },
            },
          },
        },
        _count: {
          select: {
            locations: true,
            employees: true,
            users: true,
            shifts: true,
            attendance: true,
            payrollExports: true,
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

    const [
      activeByLocation,
      activeDevicesByLocation,
      publishedRotasCount,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.employee.groupBy({
        by: ["primarySiteId"],
        where: { businessId: id, status: "active" },
        _count: { _all: true },
      }),
      prisma.kioskDevice.groupBy({
        by: ["locationId"],
        where: { businessId: id, status: "active" },
        _count: { _all: true },
      }),
      prisma.rota.count({
        where: { businessId: id, status: { in: ["published", "locked"] } },
      }),
      prisma.auditEvent.findMany({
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
      }),
    ])

    const activeLocMap = new Map<string, number>()
    for (const row of activeByLocation) {
      activeLocMap.set(row.primarySiteId, row._count._all)
    }

    const activeDevicesMap = new Map<string, number>()
    let totalActiveDevices = 0
    for (const row of activeDevicesByLocation) {
      activeDevicesMap.set(row.locationId, row._count._all)
      totalActiveDevices += row._count._all
    }

    const userById = new Map(business.users.map((u) => [u.id, u]))
    const locationByManagerId = new Map<string, { id: string; name: string }>()
    for (const loc of business.locations) {
      if (loc.managerId) {
        locationByManagerId.set(loc.managerId, { id: loc.id, name: loc.name })
      }
    }

    const totalActiveEmployees = Array.from(activeLocMap.values()).reduce((sum, n) => sum + n, 0)

    const locations = business.locations.map((loc) => {
      const mgr = loc.managerId ? userById.get(loc.managerId) : null
      return {
        id: loc.id,
        name: loc.name,
        code: loc.code ?? null,
        nextEmployeeSeq: loc.nextEmployeeSeq,
        town: loc.town,
        address: loc.address,
        city: loc.city,
        postalCode: loc.postalCode,
        phone: loc.phone,
        status: loc.status,
        createdAt: loc.createdAt.toISOString(),
        totalEmployees: loc._count.employees,
        activeEmployees: activeLocMap.get(loc.id) ?? 0,
        totalShifts: loc._count.shifts,
        activeDevices: activeDevicesMap.get(loc.id) ?? 0,
        manager: mgr
          ? { id: mgr.id, name: mgr.name, email: mgr.email, status: mgr.status }
          : null,
      }
    })

    const billingEstimate = calculatePaygEstimate({
      peakActiveEmployees: totalActiveEmployees,
      unitPricePence: business.subscription?.unitPricePence ?? 400,
      minBillableEmployees: business.subscription?.minBillableEmployees ?? 0,
      minMonthlyPence: business.subscription?.minMonthlyPence ?? 0,
    })

    const owner =
      business.users.find((u) => u.role === "business_owner" || u.role === "head_office") ??
      business.users[0] ??
      null

    const users = business.users.map((u) => {
      const assignedLoc = locationByManagerId.get(u.id) ?? null
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        verified: Boolean(u.emailVerifiedAt),
        status: u.status,
        assignedLocationName: assignedLoc?.name ?? null,
        createdAt: u.createdAt.toISOString(),
      }
    })

    return NextResponse.json({
      success: true,
      business: {
        id: business.id,
        name: business.name,
        slug: business.slug,
        country: business.country,
        timeZone: business.timeZone,
        weekStart: business.weekStart,
        status: business.status,
        previousStatus: business.previousStatus,
        deactivatedAt: business.deactivatedAt?.toISOString() ?? null,
        archivedAt: business.archivedAt?.toISOString() ?? null,
        termsAcceptedAt: business.termsAcceptedAt?.toISOString() ?? null,
        dpaAcceptedAt: business.dpaAcceptedAt?.toISOString() ?? null,
        policyVersion: business.policyVersion ?? null,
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
        onboardingChecklist: business.onboardingProgress
          ? {
              locationAdded: business.onboardingProgress.locationAdded,
              settingsConfigured: business.onboardingProgress.settingsConfigured,
              managerAdded: business.onboardingProgress.managerAdded,
              employeesAdded: business.onboardingProgress.employeesAdded,
              firstRotaPublished: business.onboardingProgress.firstRotaPublished,
              kioskActivated: business.onboardingProgress.kioskActivated,
              firstCycleCompleted: business.onboardingProgress.firstCycleCompleted,
              completedAt: business.onboardingProgress.completedAt?.toISOString() ?? null,
            }
          : null,
        operations: {
          totalShifts: business._count.shifts,
          publishedRotas: publishedRotasCount,
          attendanceRecords: business._count.attendance,
          payrollExports: business._count.payrollExports,
          activeDevices: totalActiveDevices,
          lastActivityAt: recentAuditLogs[0]?.timestamp ?? null,
        },
        subscription: business.subscription
          ? {
              planCode: business.subscription.planCode,
              billingModel: business.subscription.billingModel,
              status: business.subscription.status,
              trialEndsAt: business.subscription.trialEndsAt?.toISOString() ?? null,
              currentPeriodEnd: business.subscription.currentPeriodEnd?.toISOString() ?? null,
              hasStripeCustomer: Boolean(business.subscription.stripeCustomerId),
              hasStripeSubscription: Boolean(business.subscription.stripeSubscriptionId),
              paymentMethodAttached: Boolean(
                business.subscription.paymentMethodAttached ||
                  business.subscription.stripeSubscriptionId
              ),
              paymentMethodBrand: business.subscription.paymentMethodBrand ?? null,
              paymentMethodLast4: business.subscription.paymentMethodLast4 ?? null,
              estimateGBP: billingEstimate.formattedTotalGBP,
              billableEmployees: billingEstimate.billableEmployees,
            }
          : null,
      },
      locations,
      users,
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
