import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceBusinessActive } from "@/lib/auth-guard"
import { enforceActiveSubscription } from "@/lib/subscription-guard"
import { isValidLocationCode, normalizeLocationCode } from "@/lib/location-code"
import { generateUniqueLocationCode } from "@/lib/location-code-server"

// GET /api/locations — List locations scoped to authenticated user's business
export async function GET(request: Request) {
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
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const where: any = { businessId: user.businessId }
    if (user.role === "manager" && user.locationId) {
      where.id = user.locationId
    }

    const locations = await prisma.location.findMany({
      where,
      include: {
        kiosks: true,
      },
      orderBy: { createdAt: "asc" },
    })

    return NextResponse.json({ success: true, locations })
  } catch (error: any) {
    console.error("GET /api/locations error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to retrieve locations." },
      { status: 500 }
    )
  }
}

// POST /api/locations — Add new location for authenticated Business Owner
export async function POST(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }
    if (user.role !== "business_owner" && user.role !== "head_office" && user.role !== "super_admin") {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can create locations." },
        { status: 403 }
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
      name,
      code: rawCode,
      town,
      address,
      city,
      postalCode,
      phone,
      email,
      managerId,
      status,
    } = body

    // Input Validation & Security checks
    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ success: false, message: "Location name is required." }, { status: 400 })
    }
    if (!address || typeof address !== "string" || !address.trim()) {
      return NextResponse.json({ success: false, message: "Address is required." }, { status: 400 })
    }
    if (!town || typeof town !== "string" || !town.trim()) {
      return NextResponse.json({ success: false, message: "Town/City is required." }, { status: 400 })
    }

    // Tenant-scoped unique Location name check
    const existingName = await prisma.location.findFirst({
      where: { businessId: user.businessId, name: name.trim() },
    })
    if (existingName) {
      return NextResponse.json({ success: false, message: "A location with this name already exists." }, { status: 400 })
    }

    // Tenant-scoped unique Location phone check
    if (phone && phone.trim()) {
      const existingPhone = await prisma.location.findFirst({
        where: { businessId: user.businessId, phone: phone.trim() },
      })
      if (existingPhone) {
        return NextResponse.json({ success: false, message: "A location with this phone number already exists." }, { status: 400 })
      }
    }

    // Tenant-scoped unique Location email check
    if (email && email.trim()) {
      const existingEmail = await prisma.location.findFirst({
        where: { businessId: user.businessId, email: email.trim() },
      })
      if (existingEmail) {
        return NextResponse.json({ success: false, message: "A location with this email address already exists." }, { status: 400 })
      }
    }

    const cleanManagerId = managerId && managerId.trim() !== "" ? managerId.trim() : null

    // Unique Manager check (scoped to tenant)
    if (cleanManagerId) {
      const mgrUser = await prisma.user.findFirst({
        where: { id: cleanManagerId, businessId: user.businessId },
        select: { id: true },
      })
      if (!mgrUser) {
        return NextResponse.json({ success: false, message: "Selected manager does not belong to your business." }, { status: 403 })
      }
      const existingAssignment = await prisma.location.findFirst({
        where: { businessId: user.businessId, managerId: cleanManagerId },
      })
      if (existingAssignment) {
        return NextResponse.json({
          success: false,
          message: "This Manager is already assigned to another Location.",
        }, { status: 400 })
      }
    }

    // Location ID Prefix / Code (e.g. BIR -> BIR-001, BIR-002...)
    let locationCode: string
    if (typeof rawCode === "string" && rawCode.trim()) {
      const normalized = normalizeLocationCode(rawCode)
      if (!isValidLocationCode(normalized)) {
        return NextResponse.json(
          { success: false, message: "Location code must be 2–6 letters or numbers (e.g. BIR, MAN, BLC)." },
          { status: 400 }
        )
      }
      const existingCode = await prisma.location.findFirst({
        where: { businessId: user.businessId, code: normalized },
      })
      if (existingCode) {
        return NextResponse.json(
          { success: false, message: `Location code "${normalized}" is already used by ${existingCode.name}.` },
          { status: 400 }
        )
      }
      locationCode = normalized
    } else {
      locationCode = await generateUniqueLocationCode(prisma, user.businessId, name.trim(), town.trim())
    }

    const newLocation = await prisma.location.create({
      data: {
        businessId: user.businessId,
        name: name.trim(),
        code: locationCode,
        nextEmployeeSeq: 1,
        town: town.trim(),
        address: address.trim(),
        city: city?.trim() || town.trim(),
        postalCode: postalCode?.trim(),
        country: "UK",
        phone: phone?.trim(),
        email: email?.trim(),
        managerId: cleanManagerId,
        businessOwnerId: user.id,
        timeZone: "Europe/London",
        weekStart: "monday",
        status: status === "inactive" ? "inactive" : "active",
      },
      include: {
        kiosks: true,
      },
    })

    // Mark onboarding Step 2 (locationAdded) complete
    await prisma.onboardingProgress
      .updateMany({
        where: { businessId: user.businessId },
        data: { locationAdded: true },
      })
      .catch(() => {})

    return NextResponse.json({ success: true, location: newLocation }, { status: 201 })
  } catch (error: any) {
    console.error("POST /api/locations error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to create location." },
      { status: 500 }
    )
  }
}

// PUT /api/locations — Update existing location & manager assignment
export async function PUT(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }
    if (user.role !== "business_owner" && user.role !== "head_office" && user.role !== "super_admin") {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can update locations." },
        { status: 403 }
      )
    }

    const body = await request.json()
    const {
      id,
      name,
      code: rawCode,
      town,
      address,
      city,
      postalCode,
      phone,
      email,
      managerId,
      status,
    } = body

    if (!id) {
      return NextResponse.json({ success: false, message: "Location ID is required." }, { status: 400 })
    }

    const existingLoc = await prisma.location.findFirst({
      where: { id, businessId: user.businessId },
    })
    if (!existingLoc) {
      return NextResponse.json({ success: false, message: "Location not found." }, { status: 404 })
    }

    const cleanManagerId = managerId !== undefined
      ? (managerId && managerId.trim() !== "" ? managerId.trim() : null)
      : existingLoc.managerId

    // Unique Manager check if changing manager
    if (cleanManagerId && cleanManagerId !== existingLoc.managerId) {
      const duplicateAssignment = await prisma.location.findFirst({
        where: { businessId: user.businessId, managerId: cleanManagerId, NOT: { id } },
      })
      if (duplicateAssignment) {
        return NextResponse.json({
          success: false,
          message: "This Manager is already assigned to another Location.",
        }, { status: 400 })
      }
    }

    // Tenant-scoped unique Location name check if changing name
    if (name && name.trim() !== existingLoc.name) {
      const duplicateName = await prisma.location.findFirst({
        where: { businessId: user.businessId, name: name.trim(), NOT: { id } },
      })
      if (duplicateName) {
        return NextResponse.json({ success: false, message: "Another location with this name already exists." }, { status: 400 })
      }
    }

    // Tenant-scoped unique Location phone check if changing phone
    if (phone && phone.trim() && phone.trim() !== existingLoc.phone) {
      const duplicatePhone = await prisma.location.findFirst({
        where: { businessId: user.businessId, phone: phone.trim(), NOT: { id } },
      })
      if (duplicatePhone) {
        return NextResponse.json({ success: false, message: "Another location with this phone number already exists." }, { status: 400 })
      }
    }

    // Tenant-scoped unique Location email check if changing email
    if (email && email.trim() && email.trim() !== existingLoc.email) {
      const duplicateEmail = await prisma.location.findFirst({
        where: { businessId: user.businessId, email: email.trim(), NOT: { id } },
      })
      if (duplicateEmail) {
        return NextResponse.json({ success: false, message: "Another location with this email address already exists." }, { status: 400 })
      }
    }

    // Location ID Prefix / Code check if provided or missing
    let updatedCode = existingLoc.code
    if (typeof rawCode === "string" && rawCode.trim()) {
      const normalized = normalizeLocationCode(rawCode)
      if (!isValidLocationCode(normalized)) {
        return NextResponse.json(
          { success: false, message: "Location code must be 2–6 letters or numbers (e.g. BIR, MAN, BLC)." },
          { status: 400 }
        )
      }
      if (normalized !== existingLoc.code) {
        const duplicateCode = await prisma.location.findFirst({
          where: { businessId: user.businessId, code: normalized, NOT: { id } },
        })
        if (duplicateCode) {
          return NextResponse.json(
            { success: false, message: `Location code "${normalized}" is already used by ${duplicateCode.name}.` },
            { status: 400 }
          )
        }
      }
      updatedCode = normalized
    } else if (!existingLoc.code) {
      updatedCode = await generateUniqueLocationCode(
        prisma,
        user.businessId,
        name ? name.trim() : existingLoc.name,
        town ? town.trim() : existingLoc.town,
        undefined,
        id
      )
    }

    const updatedLocation = await prisma.location.update({
      where: { id },
      data: {
        name: name ? name.trim() : existingLoc.name,
        code: updatedCode,
        town: town ? town.trim() : existingLoc.town,
        address: address ? address.trim() : existingLoc.address,
        city: city !== undefined ? city.trim() : existingLoc.city,
        postalCode: postalCode !== undefined ? postalCode.trim() : existingLoc.postalCode,
        phone: phone !== undefined ? phone.trim() : existingLoc.phone,
        email: email !== undefined ? email.trim() : existingLoc.email,
        managerId: cleanManagerId,
        status: status || existingLoc.status,
      },
      include: {
        kiosks: true,
      },
    })

    // Auto-create notification when location is deactivated
    if (updatedLocation.status === "inactive" && existingLoc.status !== "inactive") {
      await prisma.appNotification.create({
        data: {
          businessId: user.businessId,
          recipientRole: "all",
          employeeName: "System",
          siteId: updatedLocation.id,
          siteName: updatedLocation.name,
          type: "location_deactivated",
          title: `Location Deactivated: ${updatedLocation.name}`,
          message: `${updatedLocation.name} has been deactivated. Daily shifts and operations are paused.`,
          timestamp: new Date().toISOString(),
          isWarning: true,
          metaJson: JSON.stringify({
            link: "/dashboard",
            actionText: "View Dashboard",
          }),
        },
      }).catch((err) => console.error("Failed to create location deactivated notification:", err))
    } else if (updatedLocation.status === "active" && existingLoc.status === "inactive") {
      await prisma.appNotification.updateMany({
        where: {
          businessId: user.businessId,
          siteId: updatedLocation.id,
          type: "location_deactivated",
          resolved: false,
        },
        data: {
          resolved: true,
          resolvedAt: new Date(),
        },
      }).catch((err) => console.error("Failed to resolve deactivation notifications:", err))
    }

    return NextResponse.json({
      success: true,
      message: "Location updated successfully.",
      location: updatedLocation,
    })
  } catch (error: any) {
    console.error("PUT /api/locations error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to update location." },
      { status: 500 }
    )
  }
}

// DELETE /api/locations — Delete location and all associated data
export async function DELETE(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }
    if (user.role !== "business_owner" && user.role !== "head_office" && user.role !== "super_admin") {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can delete locations." },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")

    if (!id) {
      return NextResponse.json({ success: false, message: "Location ID is required." }, { status: 400 })
    }

    const existingLoc = await prisma.location.findFirst({
      where: { id, businessId: user.businessId },
      include: {
        employees: { select: { id: true } },
      },
    })

    if (!existingLoc) {
      return NextResponse.json({ success: false, message: "Location not found." }, { status: 404 })
    }

    // 1. Delete notifications related to this site
    await prisma.appNotification.deleteMany({
      where: { businessId: user.businessId, siteId: id },
    }).catch(() => {})

    // 2. Delete notification audit logs related to this site
    await prisma.notificationAuditLog.deleteMany({
      where: { businessId: user.businessId, siteId: id },
    }).catch(() => {})

    // 3. Delete manager user if assigned to this location
    if (existingLoc.managerId) {
      await prisma.user.deleteMany({
        where: { id: existingLoc.managerId, businessId: user.businessId },
      }).catch(() => {})
    }

    // 4. Delete the location itself
    // Cascades delete to: employees, shifts, rotas, attendance records, weekly approvals, kiosk devices
    await prisma.location.delete({
      where: { id },
    })

    return NextResponse.json({
      success: true,
      message: `Location "${existingLoc.name}" and all associated data deleted successfully.`,
    })
  } catch (error: any) {
    console.error("DELETE /api/locations error:", error)
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to delete location and its data." },
      { status: 500 }
    )
  }
}
