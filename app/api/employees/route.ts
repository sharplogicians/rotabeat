import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { hashPassword, hashPin, verifyPassword } from "@/lib/auth"
import { getApiUser, enforceSiteAccess, enforceBusinessActive } from "@/lib/auth-guard"
import { enforceActiveSubscription } from "@/lib/subscription-guard"
import { logAuditEvent } from "@/lib/audit"
import { sendEmailNotification } from "@/lib/email-service"
import { formatEmployeeNumber } from "@/lib/location-code"
import { generateUniqueLocationCode } from "@/lib/location-code-server"
import fs from "fs"
import path from "path"

// GET /api/employees — List tenant-scoped employees (optionally filtered by siteId)
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const rawSiteId = searchParams.get("siteId")

    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    let effectiveSiteId = rawSiteId

    try {
      effectiveSiteId = enforceSiteAccess(user, rawSiteId === "all" ? undefined : rawSiteId) || null
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const where: any = { businessId: user.businessId }
    if (effectiveSiteId && effectiveSiteId !== "all") {
      where.primarySiteId = effectiveSiteId
    }

    const employees = await prisma.employee.findMany({
      where,
      orderBy: { lastName: "asc" },
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        jobTitle: true,
        profileImage: true,
        faceEmbedding: true,
        primarySiteId: true,
        managerId: true,
        payType: true,
        hourlyRate: true,
        salaryAnnual: true,
        startDate: true,
        status: true,
        leavingDate: true,
        leavingReason: true,
        pinSet: true,
        pin: true,
        createdAt: true,
        primarySite: {
          select: { id: true, name: true, town: true },
        },
      },
    })

    return NextResponse.json({ success: true, employees })
  } catch (error: any) {
    console.error("GET /api/employees error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to retrieve employees." },
      { status: 500 }
    )
  }
}

// POST /api/employees — Create a new employee (and User if Site Manager)
export async function POST(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
      await enforceActiveSubscription(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const body = await request.json()
    const {
      employeeNumber: inputEmpNumber,
      firstName,
      lastName,
      email,
      phone,
      jobTitle,
      profileImage,
      primarySiteId,
      managerId,
      payType,
      hourlyRate,
      salaryAnnual,
      startDate,
      status,
      password,
      pin,
    } = body

    // Verify that at least one location exists for THIS business before allowing employee creation
    const totalLocations = await prisma.location.count({ where: { businessId: user.businessId } })
    if (totalLocations === 0) {
      return NextResponse.json(
        { success: false, message: "Location Required: No locations exist. You must create a location before adding employees." },
        { status: 400 }
      )
    }

    // Validate profile image is compulsory
    if (!profileImage || typeof profileImage !== "string" || !profileImage.trim()) {
      return NextResponse.json({ success: false, message: "Profile image is compulsory when adding an employee." }, { status: 400 })
    }
    if (!profileImage.startsWith("data:image/")) {
      return NextResponse.json({ success: false, message: "Profile image must be a valid data URI (data:image/...)." }, { status: 400 })
    }
    if (profileImage.length > 1_400_000) {
      return NextResponse.json({ success: false, message: "Profile image must be less than 1 MB." }, { status: 400 })
    }

    if (!firstName || !firstName.trim()) {
      return NextResponse.json({ success: false, message: "First name is required." }, { status: 400 })
    }
    if (!lastName || !lastName.trim()) {
      return NextResponse.json({ success: false, message: "Last name is required." }, { status: 400 })
    }
    if (!email || !email.trim()) {
      return NextResponse.json({ success: false, message: "Email is required." }, { status: 400 })
    }
    if (!jobTitle || !jobTitle.trim()) {
      return NextResponse.json({ success: false, message: "Job title is required." }, { status: 400 })
    }
    if (!primarySiteId) {
      return NextResponse.json({ success: false, message: "Primary site is required." }, { status: 400 })
    }
    if (!startDate) {
      return NextResponse.json({ success: false, message: "Start date is required." }, { status: 400 })
    }

    // Site permission check
    if (user) {
      try {
        enforceSiteAccess(user, primarySiteId)
      } catch (err: any) {
        if (err instanceof Response || (err && err.status)) return err
      }
    }

    const cleanEmail = email.trim().toLowerCase()
    const isSiteManager = jobTitle.trim() === "Site Manager"

    // If Site Manager, password is compulsory
    if (isSiteManager && (!password || !password.trim())) {
      return NextResponse.json(
        { success: false, message: "Password is required when creating a Site Manager." },
        { status: 400 }
      )
    }

    // Verify site exists AND belongs to this business
    const site = await prisma.location.findFirst({
      where: { id: primarySiteId, businessId: user.businessId },
    })
    if (!site) {
      return NextResponse.json({ success: false, message: "Selected location was not found in your business." }, { status: 400 })
    }

    // Check if Site Manager already exists at this location
    if (isSiteManager) {
      const existingSiteManager = await prisma.employee.findFirst({
        where: {
          primarySiteId,
          jobTitle: "Site Manager",
          status: { not: "left" },
        },
      })
      if (existingSiteManager) {
        return NextResponse.json(
          { success: false, message: "A Site Manager already exists for this location." },
          { status: 400 }
        )
      }
    }

    // Check duplicate employee email
    const existingEmail = await prisma.employee.findUnique({
      where: { email: cleanEmail },
    })
    if (existingEmail) {
      return NextResponse.json({ success: false, message: "An employee with this email already exists." }, { status: 400 })
    }

    // Check duplicate employee name within business
    const existingName = await prisma.employee.findFirst({
      where: {
        businessId: user.businessId,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        status: { not: "left" },
      },
    })
    if (existingName) {
      return NextResponse.json({ success: false, message: `An employee named "${firstName.trim()} ${lastName.trim()}" already exists.` }, { status: 400 })
    }

    // Check duplicate employee phone within business
    if (phone && phone.trim()) {
      const existingPhone = await prisma.employee.findFirst({
        where: { businessId: user.businessId, phone: phone.trim() },
      })
      if (existingPhone) {
        return NextResponse.json({ success: false, message: "An employee with this phone number already exists." }, { status: 400 })
      }
    }

    let createdUserId: string | null = null

    // If Site Manager, create / upsert User in DB with bcrypt password
    if (isSiteManager) {
      const hashedPassword = await hashPassword(password.trim())
      const managerUser = await prisma.user.upsert({
        where: { email: cleanEmail },
        update: {
          businessId: user.businessId,
          name: `${firstName.trim()} ${lastName.trim()}`,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          role: "manager",
          passwordHash: hashedPassword,
          status: status || "active",
          emailVerifiedAt: new Date(),
        },
        create: {
          businessId: user.businessId,
          name: `${firstName.trim()} ${lastName.trim()}`,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: cleanEmail,
          username: cleanEmail.split("@")[0],
          role: "manager",
          passwordHash: hashedPassword,
          status: status || "active",
          emailVerifiedAt: new Date(),
          avatarInitials: `${firstName[0]}${lastName[0]}`.toUpperCase(),
        },
      })
      createdUserId = managerUser.id

      // Link User to Location managerId
      await prisma.location.update({
        where: { id: primarySiteId },
        data: { managerId: managerUser.id },
      })
    }

    if (!isSiteManager && pin && pin.trim()) {
      if (pin.trim().length !== 4 || !/^\d{4}$/.test(pin.trim())) {
        return NextResponse.json(
          { success: false, message: "Employee PIN must be exactly 4 digits." },
          { status: 400 }
        )
      }
    }

    const rawPin = pin && pin.trim() ? pin.trim() : null
    const hashedPin = rawPin ? await hashPin(rawPin) : null
    const explicitEmpNumber = inputEmpNumber?.trim() || null
    const businessId = user.businessId

    const employee = await prisma.$transaction(async (tx) => {
      // Ensure this location has a unique prefix code (handles legacy locations created before prefixes existed)
      let locCode = site.code
      if (!locCode) {
        locCode = await generateUniqueLocationCode(tx, businessId, site.name, site.town, undefined, site.id)
        await tx.location.update({
          where: { id: site.id },
          data: { code: locCode },
        })
      }

      let employeeNumber = explicitEmpNumber
      if (employeeNumber) {
        const taken = await tx.employee.findFirst({
          where: { businessId, employeeNumber },
          select: { id: true },
        })
        if (taken) employeeNumber = null
      }

      // Atomically allocate the next per-location sequence number (starts at 1 for each location -> CODE-001)
      if (!employeeNumber) {
        for (let attempt = 0; attempt < 25; attempt++) {
          const bumped = await tx.location.update({
            where: { id: site.id },
            data: { nextEmployeeSeq: { increment: 1 } },
            select: { nextEmployeeSeq: true },
          })
          const assignedSeq = Math.max(1, bumped.nextEmployeeSeq - 1)
          const candidate = formatEmployeeNumber(locCode, assignedSeq)
          const exists = await tx.employee.findFirst({
            where: { businessId, employeeNumber: candidate },
            select: { id: true },
          })
          if (!exists) {
            employeeNumber = candidate
            break
          }
        }
        if (!employeeNumber) {
          employeeNumber = formatEmployeeNumber(locCode, Date.now() % 100000)
        }
      }

      return tx.employee.create({
        data: {
          businessId,
          employeeNumber,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: cleanEmail,
          phone: (phone || "").trim(),
          jobTitle: jobTitle.trim(),
          profileImage: profileImage || null,
          primarySiteId,
          managerId: createdUserId || managerId || null,
          payType: payType === "salaried" ? "salaried" : "hourly",
          hourlyRate: payType === "hourly" ? Number(hourlyRate) || 0 : null,
          salaryAnnual: payType === "salaried" ? Number(salaryAnnual) || 0 : null,
          startDate,
          status: status || "active",
          pinSet: Boolean(rawPin),
          pin: rawPin,
          pinHash: hashedPin,
        },
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          jobTitle: true,
          profileImage: true,
          primarySiteId: true,
          managerId: true,
          payType: true,
          hourlyRate: true,
          salaryAnnual: true,
          startDate: true,
          status: true,
          leavingDate: true,
          leavingReason: true,
          pinSet: true,
          pin: true,
          createdAt: true,
          primarySite: {
            select: { id: true, name: true, town: true, code: true },
          },
        },
      })
    })

    // Persist face embedding if provided
    if (body.faceEmbedding) {
      try {
        const embStr = typeof body.faceEmbedding === "string" ? body.faceEmbedding : JSON.stringify(body.faceEmbedding)
        await prisma.$executeRawUnsafe(
          'UPDATE `Employee` SET `faceEmbedding` = ? WHERE `id` = ?',
          embStr,
          employee.id
        )
      } catch (embErr) {
        console.error("Failed to persist faceEmbedding on Employee creation:", embErr)
      }
    }

    // Log Audit Event
    await logAuditEvent({
      userName: user?.userName || "Admin",
      role: user?.role,
      siteId: primarySiteId,
      entity: "Employee",
      action: "CREATE_EMPLOYEE",
      newValue: {
        id: employee.id,
        employeeNumber: employee.employeeNumber,
        name: `${employee.firstName} ${employee.lastName}`,
        jobTitle: employee.jobTitle,
        siteId: primarySiteId,
      },
      reason: "Created new employee record",
    })

    // Dispatch welcome onboarding email with login details & official template
    try {
      const attachments: Array<{ filename: string; path: string; cid: string; contentType: string }> = []
      let logoDataUri = ""
      let iconDataUri = ""

      const logoPath = path.join(process.cwd(), "public", "brand", "rotabeat-logo-trimmed.png")
      const iconPath = path.join(process.cwd(), "public", "brand", "rotabeat-icon-trimmed.png")

      if (fs.existsSync(logoPath)) {
        const logoBuffer = fs.readFileSync(logoPath)
        logoDataUri = `data:image/png;base64,${logoBuffer.toString("base64")}`
        attachments.push({
          filename: "rotabeat-logo.png",
          path: logoPath,
          cid: "rotabeat-logo",
          contentType: "image/png",
        })
      }

      if (fs.existsSync(iconPath)) {
        const iconBuffer = fs.readFileSync(iconPath)
        iconDataUri = `data:image/png;base64,${iconBuffer.toString("base64")}`
        attachments.push({
          filename: "rotabeat-icon.png",
          path: iconPath,
          cid: "rotabeat-icon",
          contentType: "image/png",
        })
      }

      const appBase = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "http://localhost:3000"
      const logoSrc = attachments.some((a) => a.cid === "rotabeat-logo")
        ? "cid:rotabeat-logo"
        : logoDataUri || `${appBase}/brand/rotabeat-logo-trimmed.png`
      const iconSrc = attachments.some((a) => a.cid === "rotabeat-icon")
        ? "cid:rotabeat-icon"
        : iconDataUri || `${appBase}/brand/rotabeat-icon-trimmed.png`

      const locationLabel = `${site.name}${site.town ? ` (${site.town})` : ""}`
      const fullName = `${employee.firstName} ${employee.lastName}`
      const pinDisplay = rawPin || "Contact Manager"

      const welcomeHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Welcome to RotaBeat</title>
        </head>
        <body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 40px 16px;">
            <tr>
              <td align="center">
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 540px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.08), 0 2px 4px -2px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
                  
                  <!-- Brand Top Accent Bar -->
                  <tr>
                    <td style="height: 5px; background: linear-gradient(90deg, #4F46E5 0%, #7C3AED 50%, #EC4899 100%);"></td>
                  </tr>

                  <!-- Header with Official RotaBeat Logo -->
                  <tr>
                    <td style="background-color: #ffffff; padding: 28px 24px 20px 24px; text-align: center; border-bottom: 1px solid #f1f5f9;">
                      <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
                        <tr>
                          <td align="center">
                            <img src="${logoSrc}" alt="RotaBeat Logo" width="176" style="display: block; width: 176px; height: auto; border: 0; outline: none; margin: 0 auto;" />
                          </td>
                        </tr>
                      </table>
                      <p style="margin: 8px 0 0 0; color: #64748b; font-size: 13px; font-weight: 500; letter-spacing: 0.2px;">
                        Workforce &amp; Attendance Platform
                      </p>
                    </td>
                  </tr>

                  <!-- Content Area with RotaBeat Icon -->
                  <tr>
                    <td style="padding: 32px 30px;">
                      <table border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 20px;">
                        <tr>
                          <td style="vertical-align: middle; padding-right: 12px;">
                            <img src="${iconSrc}" alt="RotaBeat Icon" width="34" style="display: block; width: 34px; height: auto; border: 0;" />
                          </td>
                          <td style="vertical-align: middle;">
                            <h2 style="margin: 0; color: #0f172a; font-size: 20px; font-weight: 700;">
                              Welcome to the Team!
                            </h2>
                          </td>
                        </tr>
                      </table>

                      <p style="margin: 0 0 16px 0; color: #475569; font-size: 14px; line-height: 1.6;">
                        Hello <strong>${employee.firstName}</strong>,
                      </p>
                      <p style="margin: 0 0 20px 0; color: #475569; font-size: 14px; line-height: 1.6;">
                        You have been registered as an employee on <strong>RotaBeat</strong>. Below are your account Login credentials:
                      </p>

                      <!-- Credentials Card -->
                      <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; margin: 20px 0; overflow: hidden;">
                        <tr>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; width: 35%; color: #64748b; font-size: 13px; font-weight: 600;">
                            User Name :
                          </td>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 14px; font-weight: 700;">
                            ${fullName}
                          </td>
                        </tr>
                        <tr>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 13px; font-weight: 600;">
                            Email :
                          </td>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 14px; font-weight: 500;">
                            ${employee.email}
                          </td>
                        </tr>
                        <tr>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 13px; font-weight: 600;">
                            Pin :
                          </td>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0;">
                            <span style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace; font-size: 18px; font-weight: 800; letter-spacing: 4px; color: #4F46E5; background-color: #eef2ff; border: 1px solid #c7d2fe; padding: 4px 12px; border-radius: 6px; display: inline-block;">
                              ${pinDisplay}
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 13px; font-weight: 600;">
                            Location :
                          </td>
                          <td style="padding: 12px 18px; border-bottom: 1px solid #e2e8f0; color: #0f172a; font-size: 14px; font-weight: 500;">
                            ${locationLabel}
                          </td>
                        </tr>
                        <tr>
                          <td style="padding: 12px 18px; ${isSiteManager ? "border-bottom: 1px solid #e2e8f0;" : ""} color: #64748b; font-size: 13px; font-weight: 600;">
                            Role :
                          </td>
                          <td style="padding: 12px 18px; ${isSiteManager ? "border-bottom: 1px solid #e2e8f0;" : ""} color: #0f172a; font-size: 14px; font-weight: 600;">
                            ${employee.jobTitle}
                          </td>
                        </tr>
                        ${isSiteManager && password
          ? `
                        <tr>
                          <td style="padding: 12px 18px; color: #64748b; font-size: 13px; font-weight: 600;">
                            Portal Password :
                          </td>
                          <td style="padding: 12px 18px; color: #4F46E5; font-size: 14px; font-weight: 700;">
                            ${password}
                          </td>
                        </tr>
                        `
          : ""
        }
                      </table>

                      <p style="margin: 24px 0 16px 0; color: #475569; font-size: 14px; line-height: 1.6;">
                        If you have any questions or need assistance, please contact your manager or system administrator.
                      </p>

                      <p style="margin: 0; color: #475569; font-size: 14px; line-height: 1.6;">
                        Best regards,<br /><br />
                        <strong style="color: #0f172a;">The RotaBeat Team</strong>
                      </p>
                    </td>
                  </tr>

                  <!-- Footer with Brand Icon -->
                  <tr>
                    <td style="background-color: #f8fafc; padding: 22px 24px; border-top: 1px solid #e2e8f0; text-align: center;">
                      <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto 8px auto;">
                        <tr>
                          <td style="vertical-align: middle; padding-right: 6px;">
                            <img src="${iconSrc}" alt="RotaBeat" width="18" style="display: block; width: 18px; height: auto; opacity: 0.85; border: 0;" />
                          </td>
                          <td style="vertical-align: middle;">
                            <span style="color: #475569; font-size: 12px; font-weight: 700; letter-spacing: 0.3px;">RotaBeat Platform</span>
                          </td>
                        </tr>
                      </table>
                      <p style="margin: 0; color: #94a3b8; font-size: 12px;">
                        Fast &middot; Accurate &middot; Compliant Workforce Scheduling &middot; &copy; ${new Date().getFullYear()} RotaBeat
                      </p>
                    </td>
                  </tr>

                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `

      const emailResult = await sendEmailNotification({
        to: employee.email,
        subject: `Welcome to RotaBeat — Your Account & Clock-In Details`,
        html: welcomeHtml,
        attachments,
      })

      // Record in NotificationAuditLog
      await prisma.notificationAuditLog.create({
        data: {
          type: "employee_welcome",
          recipient: employee.email,
          siteId: primarySiteId,
          status: emailResult.success ? "SENT" : "SIMULATED",
          reason: emailResult.success
            ? "Welcome onboarding email dispatched."
            : "Logged (SMTP not configured or simulation mode).",
        },
      }).catch(() => { })
    } catch (emailErr) {
      console.error("Failed to send welcome email to employee:", emailErr)
      // Do not block employee creation if email delivery fails
    }

    return NextResponse.json({ success: true, employee }, { status: 201 })
  } catch (error: any) {
    console.error("POST /api/employees error:", error)
    return NextResponse.json(
      { success: false, message: error.message || "Failed to create employee in database." },
      { status: 500 }
    )
  }
}

// PUT /api/employees — Update employee (and User/Password if Site Manager)
export async function PUT(request: Request) {
  try {
    const user = getApiUser(request)
    const body = await request.json()
    const {
      id,
      firstName,
      lastName,
      email,
      phone,
      jobTitle,
      profileImage,
      primarySiteId,
      managerId,
      payType,
      hourlyRate,
      salaryAnnual,
      startDate,
      status,
      leavingDate,
      leavingReason,
      currentPassword,
      newPassword,
      pin,
    } = body

    // Validate profile image if provided
    if (profileImage && profileImage !== "__REMOVE__") {
      if (typeof profileImage !== "string" || !profileImage.startsWith("data:image/")) {
        return NextResponse.json({ success: false, message: "Profile image must be a valid data URI (data:image/...)." }, { status: 400 })
      }
      if (profileImage.length > 1_400_000) {
        return NextResponse.json({ success: false, message: "Profile image must be less than 1 MB." }, { status: 400 })
      }
    }

    if (!id) {
      return NextResponse.json({ success: false, message: "Employee ID is required." }, { status: 400 })
    }

    const existingEmp = await prisma.employee.findUnique({ where: { id } })
    if (!existingEmp) {
      return NextResponse.json({ success: false, message: "Employee not found." }, { status: 404 })
    }

    // Site permission check
    if (user) {
      try {
        enforceSiteAccess(user, existingEmp.primarySiteId)
        if (primarySiteId && primarySiteId !== existingEmp.primarySiteId) {
          enforceSiteAccess(user, primarySiteId)
        }
      } catch (err: any) {
        if (err instanceof Response || (err && err.status)) return err
      }
    }

    const cleanEmail = email ? email.trim().toLowerCase() : existingEmp.email
    const isSiteManager = (jobTitle ? jobTitle.trim() : existingEmp.jobTitle) === "Site Manager"

    // Check duplicate email if changed
    if (email && cleanEmail !== existingEmp.email) {
      const duplicateEmail = await prisma.employee.findUnique({
        where: { email: cleanEmail },
      })
      if (duplicateEmail) {
        return NextResponse.json({ success: false, message: "Another employee with this email already exists." }, { status: 400 })
      }
    }

    // Check duplicate name if changed
    const targetFirst = firstName ? firstName.trim() : existingEmp.firstName
    const targetLast = lastName ? lastName.trim() : existingEmp.lastName
    if (targetFirst !== existingEmp.firstName || targetLast !== existingEmp.lastName) {
      const duplicateName = await prisma.employee.findFirst({
        where: {
          firstName: targetFirst,
          lastName: targetLast,
          id: { not: id },
          status: { not: "left" },
        },
      })
      if (duplicateName) {
        return NextResponse.json({ success: false, message: `Another employee named "${targetFirst} ${targetLast}" already exists.` }, { status: 400 })
      }
    }

    // Check duplicate phone if changed
    const targetPhone = phone !== undefined ? phone.trim() : existingEmp.phone
    if (targetPhone && targetPhone !== existingEmp.phone) {
      const duplicatePhone = await prisma.employee.findFirst({
        where: {
          phone: targetPhone,
          id: { not: id },
        },
      })
      if (duplicatePhone) {
        return NextResponse.json({ success: false, message: "Another employee with this phone number already exists." }, { status: 400 })
      }
    }

    // Handle password update & User DB record for Site Manager
    if (isSiteManager) {
      const existingUser = await prisma.user.findFirst({
        where: { OR: [{ email: existingEmp.email }, { email: cleanEmail }] },
      })

      // If user provided passwords, verify current password with bcrypt
      let newHashedPassword: string | undefined = undefined
      if (newPassword && newPassword.trim()) {
        if (existingUser && existingUser.passwordHash) {
          if (!currentPassword || !(await verifyPassword(currentPassword.trim(), existingUser.passwordHash))) {
            return NextResponse.json(
              { success: false, message: "Current password does not match." },
              { status: 400 }
            )
          }
        }
        newHashedPassword = await hashPassword(newPassword.trim())
      }

      // Upsert User table
      const updatedUser = await prisma.user.upsert({
        where: { email: cleanEmail },
        update: {
          name: `${firstName ? firstName.trim() : existingEmp.firstName} ${lastName ? lastName.trim() : existingEmp.lastName}`,
          firstName: firstName ? firstName.trim() : existingEmp.firstName,
          lastName: lastName ? lastName.trim() : existingEmp.lastName,
          email: cleanEmail,
          role: "manager",
          status: status || existingEmp.status,
          ...(newHashedPassword ? { passwordHash: newHashedPassword } : {}),
        },
        create: {
          name: `${firstName ? firstName.trim() : existingEmp.firstName} ${lastName ? lastName.trim() : existingEmp.lastName}`,
          firstName: firstName ? firstName.trim() : existingEmp.firstName,
          lastName: lastName ? lastName.trim() : existingEmp.lastName,
          email: cleanEmail,
          username: cleanEmail.split("@")[0],
          role: "manager",
          passwordHash: newHashedPassword || (await hashPassword("123456")),
          status: status || "active",
        },
      })

      // Link Location.managerId
      const targetSiteId = primarySiteId || existingEmp.primarySiteId
      await prisma.location.update({
        where: { id: targetSiteId },
        data: { managerId: updatedUser.id },
      })
    }

    // Hash PIN if changed
    let hashedPin: string | undefined = undefined
    if (pin && pin.trim()) {
      if (!isSiteManager && (pin.trim().length !== 4 || !/^\d{4}$/.test(pin.trim()))) {
        return NextResponse.json(
          { success: false, message: "Employee PIN must be exactly 4 digits." },
          { status: 400 }
        )
      }
      hashedPin = await hashPin(pin.trim())
    }

    const updatedEmployee = await prisma.employee.update({
      where: { id },
      data: {
        firstName: firstName ? firstName.trim() : existingEmp.firstName,
        lastName: lastName ? lastName.trim() : existingEmp.lastName,
        email: cleanEmail,
        phone: phone !== undefined ? phone.trim() : existingEmp.phone,
        jobTitle: jobTitle ? jobTitle.trim() : existingEmp.jobTitle,
        ...(profileImage === "__REMOVE__" ? { profileImage: null } : profileImage ? { profileImage } : {}),
        primarySiteId: primarySiteId || existingEmp.primarySiteId,
        managerId: managerId !== undefined ? managerId : existingEmp.managerId,
        payType: payType || existingEmp.payType,
        hourlyRate: (payType || existingEmp.payType) === "hourly" ? Number(hourlyRate) || 0 : null,
        salaryAnnual: (payType || existingEmp.payType) === "salaried" ? Number(salaryAnnual) || 0 : null,
        startDate: startDate || existingEmp.startDate,
        status: status || existingEmp.status,
        leavingDate: leavingDate !== undefined ? leavingDate : existingEmp.leavingDate,
        leavingReason: leavingReason !== undefined ? leavingReason : existingEmp.leavingReason,
        ...(hashedPin ? { pin: pin.trim(), pinHash: hashedPin, pinSet: true } : {}),
      },
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        jobTitle: true,
        profileImage: true,
        primarySiteId: true,
        managerId: true,
        payType: true,
        hourlyRate: true,
        salaryAnnual: true,
        startDate: true,
        status: true,
        leavingDate: true,
        leavingReason: true,
        pinSet: true,
        pin: true,
        createdAt: true,
        primarySite: {
          select: { id: true, name: true, town: true },
        },
      },
    })

    // Persist or clear face embedding on employee update
    if (body.faceEmbedding) {
      try {
        const embStr = typeof body.faceEmbedding === "string" ? body.faceEmbedding : JSON.stringify(body.faceEmbedding)
        await prisma.$executeRawUnsafe(
          'UPDATE `Employee` SET `faceEmbedding` = ? WHERE `id` = ?',
          embStr,
          id
        )
      } catch (embErr) {
        console.error("Failed to update faceEmbedding for Employee:", embErr)
      }
    } else if (profileImage === "__REMOVE__") {
      try {
        await prisma.$executeRawUnsafe(
          'UPDATE `Employee` SET `faceEmbedding` = NULL WHERE `id` = ?',
          id
        )
      } catch (embErr) { }
    }

    // Log Audit Event
    const isPinReset = Boolean(hashedPin)
    await logAuditEvent({
      userName: user?.userName || "Admin",
      role: user?.role,
      siteId: updatedEmployee.primarySiteId,
      entity: "Employee",
      action: isPinReset ? "RESET_PIN" : "UPDATE_EMPLOYEE",
      previousValue: {
        name: `${existingEmp.firstName} ${existingEmp.lastName}`,
        jobTitle: existingEmp.jobTitle,
        status: existingEmp.status,
      },
      newValue: {
        id: updatedEmployee.id,
        name: `${updatedEmployee.firstName} ${updatedEmployee.lastName}`,
        jobTitle: updatedEmployee.jobTitle,
        status: updatedEmployee.status,
        pinUpdated: isPinReset,
      },
      reason: isPinReset ? "Employee PIN updated/reset" : "Updated employee details",
    })

    return NextResponse.json({ success: true, employee: updatedEmployee })
  } catch (error: any) {
    console.error("PUT /api/employees error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to update employee in database." },
      { status: 500 }
    )
  }
}

// DELETE /api/employees — Remove employee from Database
export async function DELETE(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }
    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")

    if (!id) {
      return NextResponse.json({ success: false, message: "Employee ID is required." }, { status: 400 })
    }

    const emp = await prisma.employee.findFirst({
      where: { id, businessId: user.businessId },
    })
    if (!emp) {
      return NextResponse.json({ success: false, message: "Employee not found." }, { status: 404 })
    }

    try {
      enforceSiteAccess(user, emp.primarySiteId)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    if (emp.jobTitle === "Site Manager") {
      // Clear location managerId ONLY when emp.managerId is defined and within same business
      if (emp.managerId) {
        await prisma.location.updateMany({
          where: { businessId: user.businessId, managerId: emp.managerId },
          data: { managerId: null },
        })
      }
      // Delete user account if exists within same business
      if (emp.email) {
        await prisma.user.deleteMany({
          where: { businessId: user.businessId, email: emp.email, role: "manager" },
        })
      }
    }

    await prisma.employee.delete({ where: { id } })

    // Log Audit Event
    await logAuditEvent({
      businessId: user.businessId,
      userName: user.userName || "Admin",
      role: user.role,
      siteId: emp.primarySiteId,
      entity: "Employee",
      action: "DELETE_EMPLOYEE",
      previousValue: {
        id: emp.id,
        name: `${emp.firstName} ${emp.lastName}`,
        employeeNumber: emp.employeeNumber,
        jobTitle: emp.jobTitle,
      },
      reason: "Employee deleted from database",
    })

    return NextResponse.json({ success: true, message: "Employee deleted successfully." })
  } catch (error: any) {
    console.error("DELETE /api/employees error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to delete employee from database." },
      { status: 500 }
    )
  }
}
