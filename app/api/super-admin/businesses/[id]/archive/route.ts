import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logAuditEvent } from "@/lib/audit"
import { logger } from "@/lib/logger"

/**
 * POST /api/super-admin/businesses/[id]/archive
 * Safe soft-delete / archive: requires typing the exact business name in confirmationName.
 * Revokes all user sessions, marks status = "cancelled" & archivedAt = now,
 * and preserves all financial, subscription, payroll, attendance, and audit records.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await enforceSuperAdmin(request)
    const { id } = await context.params
    const body = await request.json().catch(() => ({}))
    const confirmationName =
      typeof body?.confirmationName === "string" ? body.confirmationName.trim() : ""
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 300)
        : "Archived (soft-deleted) by Super Admin"

    const business = await prisma.business.findUnique({ where: { id } })
    if (!business) {
      return NextResponse.json({ success: false, message: "Business not found." }, { status: 404 })
    }

    if (business.status === "cancelled") {
      return NextResponse.json(
        { success: false, message: "This business is already archived." },
        { status: 400 }
      )
    }

    if (confirmationName !== business.name) {
      return NextResponse.json(
        {
          success: false,
          code: "CONFIRMATION_MISMATCH",
          message: `Please type the exact business name "${business.name}" to confirm archiving.`,
        },
        { status: 400 }
      )
    }

    const now = new Date()
    const [updated] = await prisma.$transaction([
      prisma.business.update({
        where: { id },
        data: {
          previousStatus:
            business.status !== "suspended" ? business.status : business.previousStatus,
          status: "cancelled",
          archivedAt: now,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          archivedAt: true,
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
      action: "BUSINESS_ARCHIVED",
      previousValue: { status: business.status },
      newValue: { status: "cancelled", archivedAt: now.toISOString() },
      reason,
      source: "super_admin",
    })

    return NextResponse.json({
      success: true,
      message: `${updated.name} has been archived. All user access is revoked while billing, payroll, and audit records remain safely preserved.`,
      business: updated,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("POST /api/super-admin/businesses/[id]/archive", err)
    return NextResponse.json(
      { success: false, message: "Failed to archive business." },
      { status: 500 }
    )
  }
}
