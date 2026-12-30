import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { calculatePaygEstimate } from "@/lib/billing"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/subscriptions
 * Cross-tenant Pay-As-You-Go subscription & billing overview for Super Admin.
 */
export async function GET(request: Request) {
  try {
    await enforceSuperAdmin(request)

    const subscriptions = await prisma.subscription.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            users: {
              where: { role: { in: ["business_owner", "head_office"] } },
              take: 1,
              select: { name: true, email: true },
            },
          },
        },
      },
    })

    const activeEmpGroups = await prisma.employee.groupBy({
      by: ["businessId"],
      where: { status: "active", businessId: { not: null } },
      _count: { _all: true },
    })
    const activeMap = new Map<string, number>()
    for (const g of activeEmpGroups) {
      if (g.businessId) activeMap.set(g.businessId, g._count._all)
    }

    let totalEstimatedActiveMrrPence = 0

    const items = subscriptions.map((sub) => {
      const activeEmployees = activeMap.get(sub.businessId) ?? 0
      const est = calculatePaygEstimate({
        peakActiveEmployees: activeEmployees,
        unitPricePence: sub.unitPricePence,
        minBillableEmployees: sub.minBillableEmployees,
        minMonthlyPence: sub.minMonthlyPence,
      })

      if (sub.status === "active" && sub.business.status === "active") {
        totalEstimatedActiveMrrPence += est.totalPence
      }

      return {
        id: sub.id,
        businessId: sub.business.id,
        businessName: sub.business.name,
        businessSlug: sub.business.slug,
        businessStatus: sub.business.status,
        ownerName: sub.business.users[0]?.name ?? "—",
        ownerEmail: sub.business.users[0]?.email ?? "—",
        planCode: sub.planCode,
        billingModel: sub.billingModel,
        status: sub.status,
        activeEmployees,
        billableEmployees: est.billableEmployees,
        estimatedMonthlyPence: est.totalPence,
        estimatedMonthlyGBP: est.formattedTotalGBP,
        trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
        currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
        hasStripeCustomer: Boolean(sub.stripeCustomerId),
        hasStripeSubscription: Boolean(sub.stripeSubscriptionId),
      }
    })

    return NextResponse.json({
      success: true,
      summary: {
        totalSubscriptions: items.length,
        activeCount: items.filter((i) => i.status === "active").length,
        trialCount: items.filter((i) => i.status === "trial").length,
        pastDueCount: items.filter((i) => i.status === "past_due").length,
        stripeLinkedCount: items.filter((i) => i.hasStripeSubscription).length,
        estimatedActiveMrrGBP: `£${(totalEstimatedActiveMrrPence / 100).toFixed(2)}`,
      },
      subscriptions: items,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/subscriptions", err)
    return NextResponse.json(
      { success: false, message: "Failed to load subscriptions." },
      { status: 500 }
    )
  }
}
