import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { calculatePaygEstimate } from "@/lib/billing"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/overview
 * Centralized KPI summary across all registered businesses on RotaBeat.
 */
export async function GET(request: Request) {
  try {
    await enforceSuperAdmin(request)

    const [businesses, totalLocations, totalEmployees, activeEmployees] = await Promise.all([
      prisma.business.findMany({
        select: {
          id: true,
          status: true,
          subscription: {
            select: {
              status: true,
              unitPricePence: true,
              minBillableEmployees: true,
              minMonthlyPence: true,
            },
          },
          _count: {
            select: {
              employees: true,
              locations: true,
            },
          },
        },
      }),
      prisma.location.count(),
      prisma.employee.count(),
      prisma.employee.count({ where: { status: "active" } }),
    ])

    let activeBusinesses = 0
    let trialBusinesses = 0
    let deactivatedBusinesses = 0
    let archivedBusinesses = 0
    let pendingVerificationBusinesses = 0
    let pastDueBusinesses = 0
    let estimatedMonthlyRevenuePence = 0

    // Count active employees per business for MRR estimate
    const activeByBusiness = await prisma.employee.groupBy({
      by: ["businessId"],
      where: { status: "active", businessId: { not: null } },
      _count: { _all: true },
    })
    const activeMap = new Map<string, number>()
    for (const row of activeByBusiness) {
      if (row.businessId) activeMap.set(row.businessId, row._count._all)
    }

    for (const b of businesses) {
      if (b.status === "active") {
        activeBusinesses += 1
        const est = calculatePaygEstimate({
          peakActiveEmployees: activeMap.get(b.id) ?? 0,
          unitPricePence: b.subscription?.unitPricePence ?? 400,
          minBillableEmployees: b.subscription?.minBillableEmployees ?? 10,
          minMonthlyPence: b.subscription?.minMonthlyPence ?? 4000,
        })
        estimatedMonthlyRevenuePence += est.totalPence
      } else if (b.status === "trial") {
        trialBusinesses += 1
      } else if (b.status === "suspended") {
        deactivatedBusinesses += 1
      } else if (b.status === "cancelled") {
        archivedBusinesses += 1
      } else if (b.status === "pending_verification") {
        pendingVerificationBusinesses += 1
      } else if (b.status === "past_due") {
        pastDueBusinesses += 1
      }
    }

    return NextResponse.json({
      success: true,
      kpis: {
        totalBusinesses: businesses.length,
        activeBusinesses,
        trialBusinesses,
        deactivatedBusinesses,
        archivedBusinesses,
        pendingVerificationBusinesses,
        pastDueBusinesses,
        totalLocations,
        totalEmployees,
        activeEmployees,
        estimatedMonthlyRevenuePence,
        estimatedMonthlyRevenueGBP: `£${(estimatedMonthlyRevenuePence / 100).toFixed(2)}`,
      },
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/overview", err)
    return NextResponse.json(
      { success: false, message: "Failed to load Super Admin overview." },
      { status: 500 }
    )
  }
}
