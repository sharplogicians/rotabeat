import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { verifyPassword } from "@/lib/auth"
import { verifyActiveDeviceFromRequest } from "@/lib/device-auth"
import { logAuditEvent } from "@/lib/audit"

/**
 * POST /api/device/unpair
 * Allows a Site Manager to unpair / change location on a paired mobile device
 * after verifying their credentials. Marks the current KioskDevice as "revoked".
 */
export async function POST(request: Request) {
  const timestamp = new Date().toISOString()

  try {
    const body = await request.json().catch(() => null)
    const deviceCheck = await verifyActiveDeviceFromRequest(request, body?.deviceToken)
    if (!deviceCheck.ok) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: deviceCheck.code,
            message: deviceCheck.message,
          },
        },
        { status: deviceCheck.status }
      )
    }

    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
    const password = typeof body?.password === "string" ? body.password : ""

    if (!email || !password) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "VALIDATION_ERROR",
            message: "Site Manager email and password are required to unpair this device.",
          },
        },
        { status: 400 }
      )
    }

    const user = await prisma.user.findFirst({
      where: {
        businessId: deviceCheck.device.businessId,
        OR: [{ email }, { username: email }],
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

    if (user.role !== "manager") {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "SITE_MANAGER_ONLY",
            message: "Only the assigned Site Manager can unpair this device.",
          },
        },
        { status: 403 }
      )
    }

    // Confirm this Site Manager actually manages the paired location
    const managesLocation = await prisma.location.findFirst({
      where: {
        id: deviceCheck.device.locationId,
        businessId: deviceCheck.device.businessId,
        managerId: user.id,
      },
      select: { id: true },
    })

    if (!managesLocation) {
      const mgrEmp = await prisma.employee.findFirst({
        where: {
          businessId: deviceCheck.device.businessId,
          primarySiteId: deviceCheck.device.locationId,
          email: user.email,
          status: "active",
        },
        select: { id: true },
      })
      if (!mgrEmp) {
        return NextResponse.json(
          {
            success: false,
            timestamp,
            error: {
              code: "WRONG_LOCATION",
              message: `You are not the assigned Site Manager for ${deviceCheck.device.locationName}.`,
            },
          },
          { status: 403 }
        )
      }
    }

    await prisma.kioskDevice.update({
      where: { id: deviceCheck.device.deviceId },
      data: { status: "revoked" },
    })

    await logAuditEvent({
      businessId: deviceCheck.device.businessId,
      userName: user.name,
      role: "manager",
      siteId: deviceCheck.device.locationId,
      entity: "KioskDevice",
      action: "DEVICE_UNPAIRED",
      previousValue: { status: "active", deviceName: deviceCheck.device.deviceName },
      newValue: { status: "revoked", deviceId: deviceCheck.device.deviceId },
      reason: "Unpaired by Site Manager on mobile app",
      source: "mobile_app",
    })

    return NextResponse.json({
      success: true,
      timestamp,
      message: `Device unpaired from ${deviceCheck.device.locationName}.`,
    })
  } catch (error: any) {
    console.error("POST /api/device/unpair error:", error)
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to unpair device.",
        },
      },
      { status: 500 }
    )
  }
}
