import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { verifyPassword } from "@/lib/auth"
import { createDeviceToken } from "@/lib/device-auth"
import { logAuditEvent } from "@/lib/audit"

/**
 * POST /api/device/pair
 * One-time device pairing endpoint for the RotaBeat Android / iOS app.
 *
 * Strictly Site Manager ONLY (`role === "manager"`):
 * - Business Owners and Head Office accounts are rejected (`403 SITE_MANAGER_ONLY`)
 *   so there is never a branch dropdown or risk of pairing to the wrong location.
 * - Automatically resolves the Site Manager's single assigned Location and its parent
 *   Business directly from MySQL, creates an active KioskDevice row, and returns a
 *   signed `deviceToken` + location metadata.
 */
export async function POST(request: Request) {
  const timestamp = new Date().toISOString()

  try {
    const body = await request.json().catch(() => null)
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
    const password = typeof body?.password === "string" ? body.password : ""
    const rawDeviceName = typeof body?.deviceName === "string" ? body.deviceName.trim() : ""
    const deviceName = (rawDeviceName || "RotaBeat Mobile Device").slice(0, 100)

    if (!email || !password) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "VALIDATION_ERROR",
            message: "Site Manager email and password are required.",
          },
        },
        { status: 400 }
      )
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { username: email }],
      },
      include: {
        business: {
          select: { id: true, name: true, status: true },
        },
      },
    })

    if (!user || !user.passwordHash || user.status !== "active") {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid email or password.",
          },
        },
        { status: 401 }
      )
    }

    const passwordOk = await verifyPassword(password, user.passwordHash)
    if (!passwordOk) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid email or password.",
          },
        },
        { status: 401 }
      )
    }

    // Strictly Site Manager ONLY (no Business Owner / Head Office / Super Admin pairing)
    if (user.role !== "manager") {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "SITE_MANAGER_ONLY",
            message: "Only a Site Manager can pair a location device.",
          },
        },
        { status: 403 }
      )
    }

    if (!user.businessId || !user.business) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "BUSINESS_INACTIVE",
            message: "This account is not linked to an active business.",
          },
        },
        { status: 403 }
      )
    }

    if (user.business.status === "suspended" || user.business.status === "cancelled") {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "BUSINESS_INACTIVE",
            message: "This business account is currently inactive. Please contact RotaBeat support.",
          },
        },
        { status: 403 }
      )
    }

    // Resolve the Site Manager's single assigned active Location
    let location = await prisma.location.findFirst({
      where: {
        businessId: user.businessId,
        managerId: user.id,
        status: "active",
      },
      select: {
        id: true,
        name: true,
        code: true,
        town: true,
        businessId: true,
      },
    })

    // Fallback: if manager is linked via Employee record's primarySiteId
    if (!location) {
      const mgrEmp = await prisma.employee.findFirst({
        where: {
          businessId: user.businessId,
          email: user.email,
          status: "active",
        },
        select: { primarySiteId: true },
      })
      if (mgrEmp?.primarySiteId) {
        location = await prisma.location.findFirst({
          where: {
            id: mgrEmp.primarySiteId,
            businessId: user.businessId,
            status: "active",
          },
          select: {
            id: true,
            name: true,
            code: true,
            town: true,
            businessId: true,
          },
        })
      }
    }

    if (!location) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "NO_ASSIGNED_LOCATION",
            message: "No active location is assigned to this Site Manager.",
          },
        },
        { status: 403 }
      )
    }

    const now = new Date()
    const device = await prisma.kioskDevice.create({
      data: {
        businessId: user.businessId,
        locationId: location.id,
        name: deviceName,
        status: "active",
        lastActiveAt: now,
      },
      select: {
        id: true,
        name: true,
        registeredAt: true,
      },
    })

    const deviceToken = createDeviceToken({
      deviceId: device.id,
      businessId: user.businessId,
      locationId: location.id,
    })

    await logAuditEvent({
      businessId: user.businessId,
      userName: user.name,
      role: "manager",
      siteId: location.id,
      entity: "KioskDevice",
      action: "DEVICE_PAIRED",
      newValue: {
        deviceId: device.id,
        deviceName: device.name,
        locationId: location.id,
        locationName: location.name,
        locationCode: location.code,
      },
      reason: "Paired via Site Manager login on mobile app",
      source: "mobile_app",
    })

    return NextResponse.json({
      success: true,
      timestamp,
      data: {
        deviceId: device.id,
        deviceName: device.name,
        deviceToken,
        locationId: location.id,
        locationName: location.name,
        locationCode: location.code ?? null,
        businessName: user.business.name,
      },
    })
  } catch (error: any) {
    console.error("POST /api/device/pair error:", error)
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to pair device. Please try again.",
        },
      },
      { status: 500 }
    )
  }
}
