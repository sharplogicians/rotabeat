import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceBusinessActive } from "@/lib/auth-guard"

export const dynamic = "force-dynamic"

/**
 * GET /api/device/list
 * Lists all paired mobile devices for the authenticated business
 * (scoped to a single location for Site Managers).
 */
export async function GET(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    if (
      user.role !== "business_owner" &&
      user.role !== "head_office" &&
      user.role !== "manager" &&
      user.role !== "super_admin"
    ) {
      return NextResponse.json(
        { success: false, message: "Access denied." },
        { status: 403 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const { searchParams } = new URL(request.url)
    const locationIdParam = searchParams.get("locationId")?.trim() || undefined

    const where: any = { businessId: user.businessId }
    if (user.role === "manager") {
      if (!user.locationId) {
        return NextResponse.json({ success: true, devices: [] })
      }
      where.locationId = user.locationId
    } else if (locationIdParam) {
      where.locationId = locationIdParam
    }

    const devices = await prisma.kioskDevice.findMany({
      where,
      orderBy: [{ status: "asc" }, { registeredAt: "desc" }],
      select: {
        id: true,
        locationId: true,
        name: true,
        status: true,
        registeredAt: true,
        lastActiveAt: true,
        location: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    })

    return NextResponse.json({ success: true, devices })
  } catch (error: any) {
    console.error("GET /api/device/list error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to load paired devices." },
      { status: 500 }
    )
  }
}
