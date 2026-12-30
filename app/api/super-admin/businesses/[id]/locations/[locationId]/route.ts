import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { enforceSuperAdmin } from "@/lib/auth-guard"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"

/**
 * GET /api/super-admin/businesses/[id]/locations/[locationId]
 * Read-only location overview and employee directory for Super Admin.
 * Excludes sensitive employee secrets (pin, pinHash, faceEmbedding).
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
      },
    })

    if (!location) {
      return NextResponse.json(
        { success: false, message: "Location not found for this business." },
        { status: 404 }
      )
    }

    const employees = await prisma.employee.findMany({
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
        createdAt: true,
      },
    })

    const activeCount = employees.filter((e) => e.status === "active").length
    const inactiveCount = employees.filter((e) => e.status === "inactive").length
    const leftCount = employees.filter((e) => e.status === "left").length

    return NextResponse.json({
      success: true,
      business: location.business,
      location: {
        id: location.id,
        name: location.name,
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
      },
      employees: employees.map((e) => ({
        ...e,
        createdAt: e.createdAt.toISOString(),
      })),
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
