import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logAuditEvent } from "@/lib/audit"
import { logger } from "@/lib/logger"
import type { BusinessStatus } from "@prisma/client"

/**
 * POST /api/super-admin/businesses/[id]/reactivate
 * Restores a deactivated or archived business to its previous status (or active/trial),
 * preserving all existing data and restoring user access.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await enforceSuperAdmin(request)
    const { id } = await context.params
    const body = await request.json().catch(() => ({}))
    const reason = typeof body?.reason === "string" && body.reason.trim()
      ? body.reason.trim().slice(0, 300)
      : "Reactivated by Super Admin"

    const business = await prisma.business.findUnique({
      where: { id },
      include: {
        subscription: { select: { status: true } },
      },
    })

    if (!business) {
      return NextResponse.json({ success: false, message: "Business not found." }, { status: 404 })
    }

    if (business.status !== "suspended" && business.status !== "cancelled") {
      return NextResponse.json(
        { success: false, message: "Only deactivated or archived businesses can be reactivated." },
        { status: 400 }
      )
    }

    let restoredStatus: BusinessStatus = "active"
    if (
      business.previousStatus &&
      business.previousStatus !== "suspended" &&
      business.previousStatus !== "cancelled"
    ) {
      restoredStatus = business.previousStatus
    } else if (business.subscription?.status === "trial") {
      restoredStatus = "trial"
    }

    const updated = await prisma.business.update({
      where: { id },
      data: {
        status: restoredStatus,
        previousStatus: null,
        deactivatedAt: null,
        archivedAt: null,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
      },
    })

    await logAuditEvent({
      businessId: id,
      userName: admin.userName || "Super Admin",
      role: "super_admin",
      entity: "Business",
      action: "BUSINESS_REACTIVATED",
      previousValue: { status: business.status },
      newValue: { status: restoredStatus },
      reason,
      source: "super_admin",
    })

    return NextResponse.json({
      success: true,
      message: `${updated.name} has been reactivated (status: ${restoredStatus}).`,
      business: updated,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("POST /api/super-admin/businesses/[id]/reactivate", err)
    return NextResponse.json(
      { success: false, message: "Failed to reactivate business." },
      { status: 500 }
    )
  }
}
