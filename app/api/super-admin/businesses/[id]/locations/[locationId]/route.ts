import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { formatEmployeeNumber } from "@/lib/location-code"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/businesses/[id]/locations/[locationId]
 * Read-only location overview, operational metrics, paired mobile devices,
 * employee directory (excluding raw PINs and biometric vectors), and recent audit logs.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; locationId: string }> }
) {
  try {
    await enforceSuperAdmin(request)
    const { id, locationId } = await context.params

    const location = await prisma.location.findFirst({
      where: { id: locationId, businessId: id },
      include: {
        business: {
          select: { id: true, name: true, slug: true, status: true },
        },
        _count: {
          select: {
            shifts: true,
            attendance: true,
          },
        },
      },
    })

    if (!location) {
      return NextResponse.json(
        { success: false, message: "Location not found for this business." },
        { status: 404 }
      )
    }

    const [
      employees,
      manager,
      devices,
      publishedRotasCount,
      latestPublishedRota,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.employee.findMany({
        where: { businessId: id, primarySiteId: locationId },
        orderBy: [{ status: "asc" }, { lastName: "asc" }],
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          jobTitle: true,
          payType: true,
          startDate: true,
          status: true,
          leavingDate: true,
          pinSet: true,
          faceEmbedding: true, // Converted to boolean below; raw vector is NEVER returned
          createdAt: true,
        },
      }),
      location.managerId
        ? prisma.user.findUnique({
            where: { id: location.managerId },
            select: { id: true, name: true, email: true, status: true, emailVerifiedAt: true },
          })
        : Promise.resolve(null),
      prisma.kioskDevice.findMany({
        where: { businessId: id, locationId },
        orderBy: [{ status: "asc" }, { registeredAt: "desc" }],
        select: {
          id: true,
          name: true,
          status: true,
          registeredAt: true,
          lastActiveAt: true,
        },
      }),
      prisma.rota.count({
        where: { businessId: id, siteId: locationId, status: { in: ["published", "locked"] } },
      }),
      prisma.rota.findFirst({
        where: { businessId: id, siteId: locationId, status: { in: ["published", "locked"] } },
        orderBy: { weekStart: "desc" },
        select: { weekStart: true, publishedAt: true, status: true },
      }),
      prisma.auditEvent.findMany({
        where: { businessId: id, siteId: locationId },
        orderBy: { timestamp: "desc" },
        take: 10,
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

    const activeCount = employees.filter((e) => e.status === "active").length
    const inactiveCount = employees.filter((e) => e.status === "inactive").length
    const leftCount = employees.filter((e) => e.status === "left").length
    const activeDevicesCount = devices.filter((d) => d.status === "active").length

    return NextResponse.json({
      success: true,
      business: location.business,
      location: {
        id: location.id,
        name: location.name,
        code: location.code ?? null,
        nextEmployeeSeq: location.nextEmployeeSeq,
        nextEmployeePreview: location.code
          ? formatEmployeeNumber(location.code, location.nextEmployeeSeq)
          : null,
        town: location.town,
        address: location.address,
        city: location.city,
        postalCode: location.postalCode,
        phone: location.phone,
        status: location.status,
        timeZone: location.timeZone,
        createdAt: location.createdAt.toISOString(),
        totalEmployees: employees.length,
        activeEmployees: activeCount,
        inactiveEmployees: inactiveCount,
        leftEmployees: leftCount,
        manager: manager
          ? {
              id: manager.id,
              name: manager.name,
              email: manager.email,
              status: manager.status,
              verified: Boolean(manager.emailVerifiedAt),
            }
          : null,
        operations: {
          totalShifts: location._count.shifts,
          publishedRotas: publishedRotasCount,
          latestPublishedWeek: latestPublishedRota?.weekStart ?? null,
          attendanceRecords: location._count.attendance,
          activeDevices: activeDevicesCount,
          totalDevices: devices.length,
        },
      },
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        registeredAt: d.registeredAt.toISOString(),
        lastActiveAt: d.lastActiveAt?.toISOString() ?? null,
      })),
      employees: employees.map(({ faceEmbedding, ...rest }) => ({
        ...rest,
        faceEnrolled: Boolean(faceEmbedding && faceEmbedding.trim().length > 10),
        createdAt: rest.createdAt.toISOString(),
      })),
      recentAuditLogs,
    })
  } catch (err: any) {
    if (err instanceof Response || (err && typeof err.status === "number")) return err
    logger.error("GET /api/super-admin/businesses/[id]/locations/[locationId]", err)
    return NextResponse.json(
      { success: false, message: "Failed to load location details." },
      { status: 500 }
    )
  }
}
