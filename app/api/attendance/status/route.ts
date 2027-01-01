import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { deriveCurrentAttendanceStatus, getAttendanceStateLabel } from "@/lib/attendance"
import { getApiUser } from "@/lib/auth-guard"
import { verifyActiveDeviceFromRequest, DEVICE_TOKEN_HEADER } from "@/lib/device-auth"


export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const employeeId = searchParams.get("employeeId")

    if (!employeeId) {
      return NextResponse.json(
        { success: false, message: "Employee ID or email is required." },
        { status: 400 }
      )
    }

    // Require either a valid web session OR a verified paired device token (strict Approach 1 lock for mobile app)
    const webUser = getApiUser(request)
    const hasDeviceTokenHeader = Boolean(
      request.headers.get(DEVICE_TOKEN_HEADER) || searchParams.get("deviceToken")
    )
    let pairedDevice: { businessId: string; locationId: string; locationName: string } | null = null

    if (!webUser || hasDeviceTokenHeader) {
      const deviceCheck = await verifyActiveDeviceFromRequest(request, searchParams.get("deviceToken"))
      if (!deviceCheck.ok) {
        return NextResponse.json(
          {
            success: false,
            error: { code: deviceCheck.code, message: deviceCheck.message },
            message: deviceCheck.message,
          },
          { status: deviceCheck.status }
        )
      }
      pairedDevice = deviceCheck.device
    }

    const scopedBusinessId = pairedDevice?.businessId || webUser?.businessId || undefined
    const cleanInput = employeeId.trim().toLowerCase()
    const rawInput = employeeId.trim()

    // 1. Search Employee by id, email, or employeeNumber (strictly scoped to business)
    let employee = await prisma.employee.findFirst({
      where: {
        ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
        OR: [
          { id: rawInput },
          { email: cleanInput },
          { employeeNumber: rawInput },
          { employeeNumber: rawInput.toUpperCase() },
        ],
      },
      include: { primarySite: true },
    })

    // 2. If not found (web session only), check if input belongs to a User record
    if (!employee && !pairedDevice) {
      const user = await prisma.user.findFirst({
        where: {
          ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
          OR: [{ id: rawInput }, { email: cleanInput }],
        },
      })
      if (user) {
        employee = await prisma.employee.findFirst({
          where: {
            ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
            OR: [
              { email: user.email },
              { managerId: user.id },
            ],
          },
          include: { primarySite: true },
        })
      }
    }

    if (!employee) {
      return NextResponse.json(
        { success: false, message: "No active employee record found." },
        { status: 404 }
      )
    }

    if (pairedDevice && employee.primarySiteId !== pairedDevice.locationId) {
      const msg = `This employee is assigned to ${employee.primarySite?.name || "another location"} and cannot use the ${pairedDevice.locationName} device.`
      return NextResponse.json(
        {
          success: false,
          error: { code: "WRONG_LOCATION", message: msg },
          message: msg,
        },
        { status: 403 }
      )
    }

    const clientTimeParam = searchParams.get("clientTime")
    const clientDateParam = searchParams.get("clientDate")
    const dateIso = (clientDateParam && /^\d{4}-\d{2}-\d{2}$/.test(clientDateParam))
      ? clientDateParam
      : new Date().toLocaleDateString("en-CA")

    // Today's attendance record & clock events
    const attendanceRecord = await prisma.attendanceRecord.findFirst({
      where: {
        employeeId: employee.id,
        date: dateIso,
      },
      include: {
        events: {
          orderBy: { timestamp: "asc" },
        },
      },
    })

    const events = attendanceRecord?.events || []
    let status = deriveCurrentAttendanceStatus(events)

    // Today's shift from Rota
    const todayShift = await prisma.shift.findFirst({
      where: {
        employeeId: employee.id,
        date: dateIso,
      },
    })

    // Late detection (after 5-min grace period)
    let isLate = false
    let lateMinutes = 0

    if (todayShift?.startTime) {
      const [h, m] = todayShift.startTime.split(":").map(Number)
      const shiftStartMins = (h || 0) * 60 + (m || 0)

      if (events.length === 0) {
        let nowMins = new Date().getHours() * 60 + new Date().getMinutes()
        if (clientTimeParam && clientTimeParam.includes(":")) {
          const [cH, cM] = clientTimeParam.split(":").map(Number)
          if (!isNaN(cH) && !isNaN(cM)) nowMins = cH * 60 + cM
        }
        if (nowMins > shiftStartMins + 5) {
          isLate = true
          lateMinutes = Math.max(0, nowMins - shiftStartMins)
        }
      } else {
        const firstClockIn = events.find((e) => e.type === "clock_in")
        if (firstClockIn) {
          const inD = new Date(firstClockIn.timestamp)
          const inMins = inD.getHours() * 60 + inD.getMinutes()
          if (inMins > shiftStartMins + 5) {
            isLate = true
            lateMinutes = Math.max(0, inMins - shiftStartMins)
          }
        }
      }
    }

    if (isLate && events.length === 0) {
      status = "late" as any
    }

    // Next / upcoming shift on or after today
    let upcomingShift = await prisma.shift.findFirst({
      where: {
        employeeId: employee.id,
        date: { gte: dateIso },
      },
      orderBy: { date: "asc" },
    })

    // Demo fallback for Rota shift dates (e.g. August 2026)
    if (!todayShift && !upcomingShift) {
      upcomingShift = await prisma.shift.findFirst({
        where: {
          employeeId: employee.id,
        },
        orderBy: { date: "asc" },
      })
    }

    return NextResponse.json({
      success: true,
      employee: {
        id: employee.id,
        name: `${employee.firstName} ${employee.lastName}`,
        firstName: employee.firstName,
        lastName: employee.lastName,
        employeeNumber: employee.employeeNumber,
        jobTitle: employee.jobTitle,
        siteName: employee.primarySite?.name || "Main Location",
        siteId: employee.primarySiteId,
        hourlyRate: employee.hourlyRate || 0,
        payType: employee.payType,
        profileImage: employee.profileImage || null,
        faceEmbedding: employee.faceEmbedding || null,
      },
      currentStatus: status,
      currentStatusLabel: status === ("late" as any) ? "Late" : getAttendanceStateLabel(status),
      isLate,
      lateMinutes,
      isAbsent: false,
      todayShift: todayShift ? {
        id: todayShift.id,
        date: todayShift.date,
        startTime: todayShift.startTime,
        endTime: todayShift.endTime,
        unpaidBreakMinutes: todayShift.unpaidBreakMinutes,
        role: todayShift.role,
        late_allowed_minutes: 5,
      } : null,
      upcomingShift: upcomingShift ? {
        id: upcomingShift.id,
        date: upcomingShift.date,
        startTime: upcomingShift.startTime,
        endTime: upcomingShift.endTime,
        unpaidBreakMinutes: upcomingShift.unpaidBreakMinutes,
        role: upcomingShift.role,
      } : null,
      events,
      date: dateIso,
    })
  } catch (error: any) {
    console.error("GET /api/attendance/status error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to fetch attendance status." },
      { status: 500 }
    )
  }
}
