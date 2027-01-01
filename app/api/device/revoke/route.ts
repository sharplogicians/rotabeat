import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceBusinessActive } from "@/lib/auth-guard"
import { logAuditEvent } from "@/lib/audit"

/**
 * POST /api/device/revoke
 * Remotely revokes a paired mobile device from the web dashboard (Manage Locations).
 * Once revoked, any login or clock-in request carrying that deviceToken is rejected immediately.
 */
export async function POST(request: Request) {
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
        { success: false, message: "You are not authorized to revoke devices." },
        { status: 403 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const body = await request.json().catch(() => ({}))
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : ""

    if (!deviceId) {
      return NextResponse.json(
        { success: false, message: "deviceId is required." },
        { status: 400 }
      )
    }

    const existing = await prisma.kioskDevice.findFirst({
      where: {
        id: deviceId,
        businessId: user.businessId,
        ...(user.role === "manager" && user.locationId ? { locationId: user.locationId } : {}),
      },
      include: {
        location: { select: { id: true, name: true } },
      },
    })

    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Device not found for your account." },
        { status: 404 }
      )
    }

    if (existing.status === "revoked") {
      return NextResponse.json({
        success: true,
        message: "Device is already revoked.",
        device: { id: existing.id, status: "revoked" },
      })
    }

    const updated = await prisma.kioskDevice.update({
      where: { id: existing.id },
      data: { status: "revoked" },
      select: {
        id: true,
        locationId: true,
        name: true,
        status: true,
        lastActiveAt: true,
      },
    })

    await logAuditEvent({
      businessId: user.businessId,
      userName: user.userName || "Manager",
      role: user.role,
      siteId: existing.locationId,
      entity: "KioskDevice",
      action: "DEVICE_REVOKED",
      previousValue: { status: existing.status, name: existing.name },
      newValue: { status: "revoked", deviceId: existing.id, locationName: existing.location?.name },
      reason: "Revoked remotely from web dashboard",
      source: "web",
    })

    return NextResponse.json({
      success: true,
      message: `Revoked "${existing.name}" from ${existing.location?.name || "location"}.`,
      device: updated,
    })
  } catch (error: any) {
    console.error("POST /api/device/revoke error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to revoke device." },
      { status: 500 }
    )
  }
}
