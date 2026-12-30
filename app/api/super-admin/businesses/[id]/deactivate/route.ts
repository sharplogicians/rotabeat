import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logAuditEvent } from "@/lib/audit"
import { logger } from "@/lib/logger"

/**
 * POST /api/super-admin/businesses/[id]/deactivate
 * Deactivates (suspends) a business without deleting any data, records previousStatus,
 * and increments sessionVersion on all users of that business for instant logout.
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
      : "Deactivated by Super Admin"

    const business = await prisma.business.findUnique({ where: { id } })
    if (!business) {
      return NextResponse.json({ success: false, message: "Business not found." }, { status: 404 })
    }

    if (business.status === "suspended") {
      return NextResponse.json(
        { success: false, message: "This business is already deactivated." },
        { status: 400 }
      )
    }

    if (business.status === "cancelled") {
      return NextResponse.json(
        { success: false, message: "Archived businesses cannot be deactivated. Reactivate first." },
        { status: 400 }
      )
    }

    const now = new Date()
    const [updated] = await prisma.$transaction([
      prisma.business.update({
        where: { id },
        data: {
          previousStatus: business.status,
          status: "suspended",
          deactivatedAt: now,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          previousStatus: true,
          deactivatedAt: true,
        },
      }),
      // Revoke all active user sessions for this business immediately
      prisma.user.updateMany({
        where: { businessId: id },
        data: { sessionVersion: { increment: 1 } },
      }),
    ])

    await logAuditEvent({
      businessId: id,
      userName: admin.userName || "Super Admin",
      role: "super_admin",
      entity: "Business",
      action: "BUSINESS_DEACTIVATED",
      previousValue: { status: business.status },
      newValue: { status: "suspended", deactivatedAt: now.toISOString() },
      reason,
      source: "super_admin",
    })

    return NextResponse.json({
      success: true,
      message: `${updated.name} has been deactivated. All user sessions were revoked and all data is preserved.`,
      business: updated,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("POST /api/super-admin/businesses/[id]/deactivate", err)
    return NextResponse.json(
      { success: false, message: "Failed to deactivate business." },
      { status: 500 }
    )
  }
}
