import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

import { verifyPassword, hashPassword, verifyPin, hashPin, createSessionToken, getSessionCookieHeader } from "@/lib/auth"
import { verifyActiveDeviceFromRequest } from "@/lib/device-auth"
import { logAuditEvent } from "@/lib/audit"
import { deriveCurrentAttendanceStatus } from "@/lib/attendance"
import { logger } from "@/lib/logger"

async function handleManagerSuccessResponse(user: any, request: Request, todayIso: string) {
  // Check if there is a previously remembered site from cookie
  let preferredSiteId: string | null = null
  try {
    const cookieHeader = request.headers.get("cookie") || ""
    const match = cookieHeader.match(/rotabeat_last_site=([^;]+)/) || cookieHeader.match(/rotaflow_last_site=([^;]+)/)
    if (match && match[1]) {
      preferredSiteId = decodeURIComponent(match[1].trim())
    }
  } catch { }

  let assignedLocation = null
  const isSuperAdmin = user.role === "super_admin"

  if (!isSuperAdmin) {
    // For business owners / head office, prioritize the site they previously selected/logged out from
    if (preferredSiteId && (user.role === "business_owner" || user.role === "head_office")) {
      assignedLocation = await prisma.location.findFirst({
        where: {
          id: preferredSiteId,
          ...(user.businessId ? { businessId: user.businessId } : { businessOwnerId: user.id }),
          status: "active",
        },
        select: {
          id: true,
          name: true,
          town: true,
        },
      })
    }

    // If preferred location not found or for managers, find assigned location
    if (!assignedLocation) {
      assignedLocation = await prisma.location.findFirst({
        where: {
          ...(user.businessId ? { businessId: user.businessId } : {}),
          OR: [
            { managerId: user.id },
            { businessOwnerId: user.id },
          ],
          status: "active",
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          town: true,
        },
      })
    }
  }

  // Check if there is an associated Employee record for this user
  const associatedEmployee = isSuperAdmin
    ? null
    : await prisma.employee.findFirst({
        where: {
          OR: [
            { email: user.email },
            { managerId: user.id },
          ],
        },
      })

  let todayShift = null
  let upcomingShift = null

  if (associatedEmployee) {
    todayShift = await prisma.shift.findFirst({
      where: { employeeId: associatedEmployee.id, date: todayIso },
    })
    upcomingShift = await prisma.shift.findFirst({
      where: { employeeId: associatedEmployee.id, date: { gte: todayIso } },
      orderBy: { date: "asc" },
    })
  }

  // Create session token with businessId & sessionVersion
  const sessionToken = createSessionToken({
    userId: user.id,
    role: user.role,
    businessId: user.businessId ?? null,
    locationId: assignedLocation?.id ?? associatedEmployee?.primarySiteId ?? null,
    userName: user.name,
    sessionVersion: user.sessionVersion ?? 0,
  })

  // Log successful login
  await prisma.auditEvent.create({
    data: {
      businessId: user.businessId ?? null,
      timestamp: new Date().toISOString(),
      userName: user.name,
      role: user.role,
      siteId: assignedLocation?.id ?? null,
      entity: "User",
      action: "LOGIN_SUCCESS",
      previousValue: null,
      newValue: JSON.stringify({ userId: user.id, role: user.role, businessId: user.businessId ?? null }),
      reason: null,
      source: "web",
    },
  }).catch(() => { })

  const response = NextResponse.json({
    success: true,
    message: `Signed in as ${user.name}`,
    user: {
      id: user.id,
      businessId: user.businessId ?? null,
      employeeId: associatedEmployee?.id ?? null,
      name: user.name,
      email: user.email,
      username: user.username,
      role: user.role,
      status: user.status,
      hourlyRate: associatedEmployee?.hourlyRate ?? 0,
      locationId: assignedLocation?.id ?? associatedEmployee?.primarySiteId ?? null,
      assignedLocation: assignedLocation ? { id: assignedLocation.id, name: assignedLocation.name, town: assignedLocation.town } : null,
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
    },
  })

  // Set HttpOnly session cookie
  response.headers.set("Set-Cookie", getSessionCookieHeader(sessionToken))
  if (assignedLocation?.id) {
    response.headers.append("Set-Cookie", `rotabeat_last_site=${assignedLocation.id}; Path=/; Max-Age=31536000; SameSite=Lax`)
    response.headers.append("Set-Cookie", `rotaflow_last_site=${assignedLocation.id}; Path=/; Max-Age=31536000; SameSite=Lax`)
  }

  return response
}

async function handleEmployeeSuccessResponse(employee: any, secretInput: string, todayIso: string) {
  // Auto-sync pinHash if needed
  if (secretInput && (!employee.pinHash || !(await verifyPin(secretInput, employee.pinHash)))) {
    const newHash = await hashPin(secretInput)
    await prisma.employee.update({
      where: { id: employee.id },
      data: { pin: secretInput, pinHash: newHash },
    }).catch(() => {})
  }

  // Fetch today's shift and upcoming shift for employee from Rota
  const todayShift = await prisma.shift.findFirst({
    where: {
      employeeId: employee.id,
      date: todayIso,
    },
  })

  const upcomingShift = await prisma.shift.findFirst({
    where: {
      employeeId: employee.id,
      date: { gte: todayIso },
    },
    orderBy: { date: "asc" },
  })

  // Create session token for employee
  const sessionToken = createSessionToken({
    userId: employee.id,
    role: "employee",
    businessId: employee.businessId ?? null,
    locationId: employee.primarySiteId,
    userName: `${employee.firstName} ${employee.lastName}`,
  })

  // Log successful employee login
  await prisma.auditEvent.create({
    data: {
      businessId: employee.businessId ?? null,
      timestamp: new Date().toISOString(),
      userName: `${employee.firstName} ${employee.lastName}`,
      role: "employee",
      siteId: employee.primarySiteId,
      entity: "Employee",
      action: "LOGIN_SUCCESS",
      previousValue: null,
      newValue: JSON.stringify({ employeeId: employee.id }),
      reason: null,
      source: "web",
    },
  }).catch(() => { })

  const response = NextResponse.json({
    success: true,
    message: `Signed in as ${employee.firstName} ${employee.lastName}`,
    user: {
      id: employee.id,
      employeeId: employee.id,
      name: `${employee.firstName} ${employee.lastName}`,
      firstName: employee.firstName,
      lastName: employee.lastName,
      email: employee.email,
      employeeNumber: employee.employeeNumber,
      role: "employee",
      jobTitle: employee.jobTitle,
      payType: employee.payType,
      hourlyRate: employee.hourlyRate || 0,
      salaryAnnual: employee.salaryAnnual || 0,
      locationId: employee.primarySiteId,
      profileImage: employee.profileImage ?? null,
      assignedLocation: employee.primarySite ? { id: employee.primarySite.id, name: employee.primarySite.name, town: employee.primarySite.town } : null,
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
    },
  })

  // Set HttpOnly session cookie (both rotabeat_session and legacy rotaflow_session)
  response.headers.set("Set-Cookie", getSessionCookieHeader(sessionToken))
  response.headers.append("Set-Cookie", `rotaflow_session=${sessionToken}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${12 * 60 * 60}`)

  logger.info("AUTH_LOGIN", `Employee signed in: ${employee.firstName} ${employee.lastName}`, { employeeId: employee.id })
  return response
}

// ─────────────────────────────────────────────────────────────────────────────
// APP LOGIN HANDLER (Mobile App Endpoint Branch)
// ─────────────────────────────────────────────────────────────────────────────
async function handleAppLoginRequest(body: any, request: Request, todayIso: string) {
  const timestamp = new Date().toISOString()

  // 1. Strict Approach 1 Device-to-Location Lock (verify signed x-device-token + active KioskDevice)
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
  const pairedDevice = deviceCheck.device

  const username = (body.username || body.identifier || "").trim()
  const pin = (body.pin || body.password || "").trim()

  // 400 Bad Request - Missing or Invalid Parameters
  if (!username || !pin || !/^\d{4}$/.test(pin)) {
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "VALIDATION_ERROR",
          message: "Username is required and PIN must be exactly 4 digits.",
        },
      },
      { status: 400 }
    )
  }

  const cleanInput = username.toLowerCase()

  // Ensure Owner and Site Manager user accounts cannot access the mobile app
  const managerUser = await prisma.user.findFirst({
    where: {
      businessId: pairedDevice.businessId,
      OR: [{ email: cleanInput }, { username: cleanInput }],
    },
  })

  if (managerUser && (managerUser.role === "business_owner" || managerUser.role === "head_office" || managerUser.role === "manager")) {
    // Check if there is an employee record for them in this business, if not block immediately
    const linkedEmployee = await prisma.employee.findFirst({
      where: { businessId: pairedDevice.businessId, email: cleanInput, status: "active" },
    })

    if (!linkedEmployee) {
      return NextResponse.json(
        {
          success: false,
          timestamp,
          error: {
            code: "FORBIDDEN",
            message: "The mobile app is for employees only. Business owners and site managers must use the web portal.",
          },
        },
        { status: 403 }
      )
    }
  }

  // Search employee strictly within the paired device's business
  const employee = await prisma.employee.findFirst({
    where: {
      businessId: pairedDevice.businessId,
      OR: [
        { email: cleanInput },
        { employeeNumber: username },
        { employeeNumber: username.toUpperCase() },
        { id: username },
      ],
    },
    include: {
      primarySite: true,
    },
  })

  // 401 Unauthorized - Invalid Credentials (Employee not found in this business or inactive)
  if (!employee || employee.status !== "active") {
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Incorrect username or 4-digit PIN. Please try again.",
        },
      },
      { status: 401 }
    )
  }

  // 403 Forbidden - Employee belongs to a different location in the same business
  if (employee.primarySiteId !== pairedDevice.locationId) {
    await logAuditEvent({
      businessId: pairedDevice.businessId,
      userName: `${employee.firstName} ${employee.lastName}`,
      role: "employee",
      siteId: pairedDevice.locationId,
      entity: "Employee",
      action: "WRONG_LOCATION_LOGIN_BLOCKED",
      newValue: {
        employeeId: employee.id,
        employeeSiteId: employee.primarySiteId,
        employeeSiteName: employee.primarySite?.name || null,
        deviceId: pairedDevice.deviceId,
        deviceLocationId: pairedDevice.locationId,
        deviceLocationName: pairedDevice.locationName,
      },
      reason: "Blocked mobile login attempt from a different location",
      source: "mobile_app",
    }).catch(() => {})

    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "WRONG_LOCATION",
          message: `This employee is assigned to ${employee.primarySite?.name || "another location"} and cannot log in on the ${pairedDevice.locationName} device.`,
        },
      },
      { status: 403 }
    )
  }

  // Validate 4-digit PIN
  let pinValid = false
  if (employee.pin && pin === employee.pin) {
    pinValid = true
  } else if (employee.pinHash) {
    pinValid = await verifyPin(pin, employee.pinHash)
  }

  if (!pinValid) {
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Incorrect username or 4-digit PIN. Please try again.",
        },
      },
      { status: 401 }
    )
  }

  // Check today's shift scheduled on rota
  const todayShift = await prisma.shift.findFirst({
    where: {
      employeeId: employee.id,
      date: todayIso,
    },
  })

  // 403 Forbidden - No Active Shift Today
  if (!todayShift) {
    return NextResponse.json(
      {
        success: false,
        timestamp,
        error: {
          code: "NO_ACTIVE_SHIFT",
          message: "No active shift scheduled for today. Please contact your manager.",
        },
      },
      { status: 403 }
    )
  }

  // Query today's attendance record and events to determine live shift status
  const attendanceRecord = await prisma.attendanceRecord.findFirst({
    where: {
      employeeId: employee.id,
      date: todayIso,
    },
    include: {
      events: {
        orderBy: { timestamp: "asc" },
      },
    },
  })

  const events = attendanceRecord?.events || []
  const currentStatus = deriveCurrentAttendanceStatus(events)

  const [h, m] = todayShift?.startTime ? todayShift.startTime.split(":").map(Number) : [0, 0]
  const shiftStartMins = (h || 0) * 60 + (m || 0)
  const nowObj = new Date()
  const nowMins = nowObj.getHours() * 60 + nowObj.getMinutes()
  const isLate = Boolean(todayShift?.startTime && events.length === 0 && nowMins > shiftStartMins + 5)
  const lateMinutes = isLate ? Math.max(0, nowMins - shiftStartMins) : 0

  let shiftStatus = "NOT_CHECKED_IN"
  let allowedActions: string[] = ["clock_in"]

  switch (currentStatus) {
    case "not_clocked_in":
      shiftStatus = isLate ? "LATE" : "NOT_CHECKED_IN"
      allowedActions = ["clock_in"]
      break
    case "working":
      shiftStatus = "CLOCKED_IN"
      allowedActions = ["break_start", "clock_out"]
      break
    case "on_break":
      shiftStatus = "ON_BREAK"
      allowedActions = ["break_end"]
      break
    case "clocked_out":
      shiftStatus = "CLOCKED_OUT"
      allowedActions = []
      break
  }

  // Compute event history for today (preserving previous punches on re-login)
  function formatEventTime(isoString: string): string {
    try {
      const d = new Date(isoString)
      return d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
    } catch {
      return isoString
    }
  }

  const clockInEvt = events.find((e) => e.type === "clock_in")
  const breakStartEvt = events.find((e) => e.type === "break_start")
  const breakEndEvt = events.find((e) => e.type === "break_end")
  const clockOutEvt = events.find((e) => e.type === "clock_out")

  const history = {
    clock_in: clockInEvt ? formatEventTime(clockInEvt.timestamp) : null,
    break_start: breakStartEvt ? formatEventTime(breakStartEvt.timestamp) : null,
    break_end: breakEndEvt ? formatEventTime(breakEndEvt.timestamp) : null,
    clock_out: clockOutEvt ? formatEventTime(clockOutEvt.timestamp) : null,
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      time: formatEventTime(e.timestamp),
      timestamp: e.timestamp,
    })),
  }

  // Generate session token
  const sessionToken = createSessionToken({
    userId: employee.id,
    role: "employee",
    businessId: employee.businessId ?? null,
    locationId: employee.primarySiteId,
    userName: `${employee.firstName} ${employee.lastName}`,
  })

  // Parse face embedding vector if available
  let parsedFaceEmbedding: number[] | null = null
  if (employee.faceEmbedding) {
    try {
      parsedFaceEmbedding =
        typeof employee.faceEmbedding === "string"
          ? JSON.parse(employee.faceEmbedding)
          : employee.faceEmbedding
    } catch {}
  }

  const response = NextResponse.json({
    success: true,
    timestamp,
    data: {
      employee: {
        employeeId: employee.id,
        employeeNumber: employee.employeeNumber,
        name: `${employee.firstName} ${employee.lastName}`,
        firstName: employee.firstName,
        lastName: employee.lastName,
        email: employee.email,
        role: "employee",
        jobTitle: employee.jobTitle,
        locationId: employee.primarySiteId,
        profileImage: employee.profileImage ?? null,
        faceEmbedding: parsedFaceEmbedding,
      },
      todayShift: {
        id: todayShift.id,
        date: todayShift.date,
        startTime: todayShift.startTime,
        endTime: todayShift.endTime,
        unpaidBreakMinutes: todayShift.unpaidBreakMinutes ?? 0,
        role: todayShift.role || employee.jobTitle || "Staff",
        status: shiftStatus,
        allowed_actions: allowedActions,
        late_allowed_minutes: 5,
        is_late: isLate,
        late_minutes: lateMinutes,
      },
      history,
    },
  })

  response.headers.set("Set-Cookie", getSessionCookieHeader(sessionToken))
  return response
}

// POST /api/auth/login — Authenticate user (Business Owner / Manager) or Employee (via PIN)
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const todayIso = new Date().toLocaleDateString("en-CA")

    // Detect if this request is from the Mobile App
    const clientType = (
      body.clientType ||
      body.platform ||
      body.source ||
      body.client ||
      request.headers.get("x-client-type") ||
      request.headers.get("x-platform") ||
      ""
    ).toLowerCase()

    const isAppRequest = clientType === "app" || clientType === "mobile" || body.loginType === "app"

    if (isAppRequest) {
      return handleAppLoginRequest(body, request, todayIso)
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // WEB LOGIN FLOW (Unchanged, backwards-compatible)
    // ─────────────────────────────────────────────────────────────────────────────
    const { identifier, password, pin, loginType } = body

    const secretInput = (pin || password || "").trim()

    if (!identifier || !identifier.trim()) {
      return NextResponse.json({ success: false, message: "Please enter your email, username, or employee number." }, { status: 400 })
    }
    if (!secretInput) {
      return NextResponse.json({
        success: false,
        message: loginType === "employee" ? "Please enter your 4-digit PIN." : "Please enter your password."
      }, { status: 400 })
    }

    const cleanInput = identifier.trim().toLowerCase()
    const rawInput = identifier.trim()

    // ─────────────────────────────────────────────────────────────────────────────
    // PORTAL 1: OWNER / SITE MANAGER LOGIN
    // ─────────────────────────────────────────────────────────────────────────────
    if (loginType === "manager") {
      // 1. Look in User table (Super Admins, Business Owners, Head Office, Site Managers)
      const user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: cleanInput },
            { username: cleanInput },
          ],
        },
        include: {
          business: {
            select: { id: true, name: true, status: true },
          },
        },
      })

      // If not in User table, check if an Employee is attempting to log in on the Manager portal
      if (!user) {
        const employee = await prisma.employee.findFirst({
          where: {
            OR: [
              { email: cleanInput },
              { employeeNumber: rawInput },
              { employeeNumber: rawInput.toUpperCase() },
              { id: rawInput },
            ],
          },
        })

        if (employee) {
          return NextResponse.json({
            success: false,
            message: "Employee accounts cannot log in from the Owner / Manager portal. Please switch to the Employee PIN tab.",
          }, { status: 403 })
        }

        return NextResponse.json({ success: false, message: "Invalid username, email, or password." }, { status: 401 })
      }

      // If user is found, ensure they are a Super Admin, Owner, Head Office, or Site Manager
      if (
        user.role !== "super_admin" &&
        user.role !== "business_owner" &&
        user.role !== "head_office" &&
        user.role !== "manager"
      ) {
        return NextResponse.json({
          success: false,
          message: "Employee accounts cannot log in from the Owner / Manager portal. Please switch to the Employee PIN tab.",
        }, { status: 403 })
      }

      // Verify password strictly (no demo-password / admin fallback)
      const passwordValid = user.passwordHash
        ? await verifyPassword(secretInput, user.passwordHash)
        : false

      if (!passwordValid) {
        await prisma.auditEvent.create({
          data: {
            businessId: user.businessId ?? null,
            timestamp: new Date().toISOString(),
            userName: cleanInput,
            role: user.role,
            siteId: null,
            entity: "User",
            action: "LOGIN_FAILED",
            previousValue: null,
            newValue: JSON.stringify({ identifier: cleanInput, reason: "Invalid credentials" }),
            reason: "Invalid password",
            source: "web",
          },
        }).catch(() => { })

        return NextResponse.json({ success: false, message: "Incorrect password." }, { status: 401 })
      }

      if (user.status === "inactive") {
        return NextResponse.json({
          success: false,
          message: "Your account is inactive. Please contact the administrator.",
        }, { status: 403 })
      }

      // Enforce business deactivation / archive status (Super Admin excluded)
      if (user.role !== "super_admin" && user.business) {
        if (user.business.status === "suspended") {
          return NextResponse.json({
            success: false,
            code: "BUSINESS_DEACTIVATED",
            message: `Access paused: ${user.business.name} has been deactivated by the administrator. Please contact RotaBeat support.`,
          }, { status: 403 })
        }
        if (user.business.status === "cancelled") {
          return NextResponse.json({
            success: false,
            code: "BUSINESS_ARCHIVED",
            message: `Access paused: ${user.business.name} has been archived. Please contact RotaBeat support.`,
          }, { status: 403 })
        }
      }

      // Gate login on verified email address
      if (!user.emailVerifiedAt) {
        return NextResponse.json({
          success: false,
          code: "EMAIL_NOT_VERIFIED",
          email: user.email,
          message: "Please verify your email address before signing in. Check your inbox or request a new verification link.",
        }, { status: 403 })
      }

      return handleManagerSuccessResponse(user, request, todayIso)
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // PORTAL 2: EMPLOYEE PIN LOGIN
    // ─────────────────────────────────────────────────────────────────────────────
    if (loginType === "employee") {
      // 1. Check if an Owner or Site Manager is attempting to log in on the Employee portal
      const user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: cleanInput },
            { username: cleanInput },
          ],
        },
      })

      if (user && (user.role === "super_admin" || user.role === "business_owner" || user.role === "head_office" || user.role === "manager")) {
        return NextResponse.json({
          success: false,
          message: "Admin, Owner and Site Manager accounts cannot log in from the Employee portal. Please switch to the Owner / Manager tab.",
        }, { status: 403 })
      }

      // 2. Fetch Employee record
      const employee = await prisma.employee.findFirst({
        where: {
          OR: [
            { email: cleanInput },
            { employeeNumber: rawInput },
            { employeeNumber: rawInput.toUpperCase() },
            { id: rawInput },
          ],
        },
        include: {
          primarySite: true,
          business: {
            select: { id: true, name: true, status: true },
          },
        },
      })

      if (!employee) {
        return NextResponse.json({ success: false, message: "Invalid employee number, email, or PIN." }, { status: 401 })
      }

      // Enforce business deactivation / archive status for employees
      if (employee.business && (employee.business.status === "suspended" || employee.business.status === "cancelled")) {
        return NextResponse.json({
          success: false,
          code: employee.business.status === "suspended" ? "BUSINESS_DEACTIVATED" : "BUSINESS_ARCHIVED",
          message: "Your business account is currently deactivated. Please contact your manager or RotaBeat support.",
        }, { status: 403 })
      }

      // Double-check if this employee also holds an administrative Owner / Manager role
      const isOwnerOrManagerUser = await prisma.user.findFirst({
        where: {
          email: employee.email.toLowerCase(),
          role: { in: ["business_owner", "head_office", "manager"] },
        },
      })
      const isLocationManager = await prisma.location.findFirst({
        where: { managerId: employee.id },
      })

      if (isOwnerOrManagerUser || isLocationManager) {
        return NextResponse.json({
          success: false,
          message: "Owner and Site Manager accounts cannot log in from the Employee portal. Please switch to the Owner / Manager tab.",
        }, { status: 403 })
      }

      if (employee.status !== "active") {
        return NextResponse.json({
          success: false,
          message: `Your employee account is ${employee.status}. Please contact your site manager.`,
        }, { status: 403 })
      }

      // Verify Employee PIN against stored pin or pinHash
      let pinValid = false
      if (employee.pin && secretInput === employee.pin) {
        pinValid = true
      } else if (employee.pinHash) {
        pinValid = await verifyPin(secretInput, employee.pinHash)
      }

      if (!pinValid) {
        await prisma.auditEvent.create({
          data: {
            timestamp: new Date().toISOString(),
            userName: `${employee.firstName} ${employee.lastName}`,
            role: "manager", // AuditEvent requires a Role enum value
            siteId: employee.primarySiteId,
            entity: "Employee",
            action: "LOGIN_FAILED",
            previousValue: null,
            newValue: JSON.stringify({ employeeId: employee.id, reason: "Invalid PIN" }),
            reason: "Invalid employee PIN",
            source: "web",
          },
        }).catch(() => { })

        return NextResponse.json({ success: false, message: "Incorrect employee PIN." }, { status: 401 })
      }

      return handleEmployeeSuccessResponse(employee, secretInput, todayIso)
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // FALLBACK: When loginType is not specified (e.g. legacy/API)
    // ─────────────────────────────────────────────────────────────────────────────
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: cleanInput },
          { username: cleanInput },
        ],
      },
      include: {
        business: {
          select: { id: true, name: true, status: true },
        },
      },
    })

    if (user) {
      const passwordValid = user.passwordHash
        ? await verifyPassword(secretInput, user.passwordHash)
        : false

      if (!passwordValid) {
        return NextResponse.json({ success: false, message: "Incorrect password." }, { status: 401 })
      }

      if (user.status === "inactive") {
        return NextResponse.json({
          success: false,
          message: "Your account is inactive. Please contact the administrator.",
        }, { status: 403 })
      }

      if (user.role !== "super_admin" && user.business && (user.business.status === "suspended" || user.business.status === "cancelled")) {
        return NextResponse.json({
          success: false,
          code: user.business.status === "suspended" ? "BUSINESS_DEACTIVATED" : "BUSINESS_ARCHIVED",
          message: "This business account is currently deactivated. Please contact RotaBeat support.",
        }, { status: 403 })
      }

      return handleManagerSuccessResponse(user, request, todayIso)
    }

    const employee = await prisma.employee.findFirst({
      where: {
        OR: [
          { email: cleanInput },
          { employeeNumber: rawInput },
          { employeeNumber: rawInput.toUpperCase() },
          { id: rawInput },
        ],
      },
      include: {
        primarySite: true,
      },
    })

    if (!employee) {
      return NextResponse.json({ success: false, message: "Invalid username, email, or employee number." }, { status: 401 })
    }

    if (employee.status !== "active") {
      return NextResponse.json({
        success: false,
        message: `Your employee account is ${employee.status}. Please contact your site manager.`,
      }, { status: 403 })
    }

    let pinValid = false
    if (employee.pin && secretInput === employee.pin) {
      pinValid = true
    } else if (employee.pinHash) {
      pinValid = await verifyPin(secretInput, employee.pinHash)
    }

    if (!pinValid) {
      return NextResponse.json({ success: false, message: "Incorrect employee PIN." }, { status: 401 })
    }

    return handleEmployeeSuccessResponse(employee, secretInput, todayIso)
  } catch (error: any) {
    logger.error("POST /api/auth/login", error)
    return NextResponse.json(
      { success: false, message: "Authentication failed." },
      { status: 500 }
    )
  }
}
