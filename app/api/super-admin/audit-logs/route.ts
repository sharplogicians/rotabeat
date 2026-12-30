import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/audit-logs?search=&action=&businessId=&limit=
 * Cross-tenant audit log viewer restricted strictly to Super Admin.
 */
export async function GET(request: Request) {
  try {
    await enforceSuperAdmin(request)

    const { searchParams } = new URL(request.url)
    const search = (searchParams.get("search") || "").trim()
    const action = (searchParams.get("action") || "all").trim()
    const businessId = (searchParams.get("businessId") || "all").trim()
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") || 100)))

    const where: any = {}
    if (action !== "all") where.action = action
    if (businessId !== "all") where.businessId = businessId
    if (search) {
      where.OR = [
        { userName: { contains: search } },
        { action: { contains: search } },
        { entity: { contains: search } },
        { reason: { contains: search } },
      ]
    }

    const [logs, businesses] = await Promise.all([
      prisma.auditEvent.findMany({
        where,
        orderBy: { timestamp: "desc" },
        take: limit,
        include: {
          business: {
            select: { id: true, name: true, slug: true },
          },
        },
      }),
      prisma.business.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      }),
    ])

    return NextResponse.json({
      success: true,
      businesses,
      logs: logs.map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        userName: l.userName,
        role: l.role,
        businessId: l.businessId,
        businessName: l.business?.name ?? "Platform",
        entity: l.entity,
        action: l.action,
        reason: l.reason,
        source: l.source,
      })),
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/audit-logs", err)
    return NextResponse.json(
      { success: false, message: "Failed to load audit logs." },
      { status: 500 }
    )
  }
}
