import { NextResponse } from "next/server"
import { getApiUser } from "@/lib/auth-guard"
import { getClearSessionCookieHeader } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { logger } from "@/lib/logger"
// GET /api/auth/me — Return current authenticated user from session
export async function GET(request: Request) {
  try {
    const authUser = getApiUser(request)

    if (!authUser) {
      return NextResponse.json(
        { success: false, message: "Not authenticated." },
        { status: 401 }
      )
    }

    // Fetch full user data from database (including tenant business, onboarding & subscription)
    const user = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: {
        id: true,
        businessId: true,
        name: true,
        firstName: true,
        lastName: true,
        email: true,
        username: true,
        role: true,
        status: true,
        avatarInitials: true,
        emailVerifiedAt: true,
        sessionVersion: true,
        business: {
          select: {
            id: true,
            name: true,
            slug: true,
            country: true,
            timeZone: true,
            weekStart: true,
            status: true,
            subscription: {
              select: {
                id: true,
                planCode: true,
                billingModel: true,
                status: true,
                unitPricePence: true,
                minBillableEmployees: true,
                minMonthlyPence: true,
                trialEndsAt: true,
                currentPeriodStart: true,
                currentPeriodEnd: true,
              },
            },
            onboardingProgress: {
              select: {
                currentStep: true,
                welcomeViewed: true,
                locationAdded: true,
                settingsConfigured: true,
                managerAdded: true,
                employeesAdded: true,
                firstRotaPublished: true,
                kioskActivated: true,
                firstCycleCompleted: true,
                percentComplete: true,
                dismissedAt: true,
                completedAt: true,
              },
            },
          },
        },
      },
    })

    if (user) {
      // Enforce account status & sessionVersion revocation (e.g. after password reset)
      if (
        user.status !== "active" ||
        (typeof authUser.sessionVersion === "number" && authUser.sessionVersion !== user.sessionVersion)
      ) {
        const res = NextResponse.json(
          { success: false, code: "SESSION_REVOKED", message: "Session expired or revoked. Please sign in again." },
          { status: 401 }
        )
        res.headers.set("Set-Cookie", getClearSessionCookieHeader())
        return res
      }

      // Enforce business deactivation / archive status on active sessions (Super Admin excluded)
      if (
        user.role !== "super_admin" &&
        user.business &&
        (user.business.status === "suspended" || user.business.status === "cancelled")
      ) {
        const res = NextResponse.json(
          {
            success: false,
            code: user.business.status === "suspended" ? "BUSINESS_DEACTIVATED" : "BUSINESS_ARCHIVED",
            message: "This business account has been deactivated by the administrator.",
          },
          { status: 401 }
        )
        res.headers.set("Set-Cookie", getClearSessionCookieHeader())
        return res
      }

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

      if (user.role !== "super_admin") {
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

      const locationId = assignedLocation?.id ?? authUser.locationId ?? null

      return NextResponse.json({
        success: true,
        user: {
          id: user.id,
          businessId: user.businessId ?? null,
          name: user.name,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          username: user.username,
          role: user.role,
          status: user.status,
          avatarInitials: user.avatarInitials,
          emailVerifiedAt: user.emailVerifiedAt,
          locationId,
          assignedLocation,
        },
        business: user.business
          ? {
              id: user.business.id,
              name: user.business.name,
              slug: user.business.slug,
              country: user.business.country,
              timeZone: user.business.timeZone,
              weekStart: user.business.weekStart,
              status: user.business.status,
            }
          : null,
        subscription: user.business?.subscription ?? null,
        onboardingProgress: user.business?.onboardingProgress ?? null,
      })
    }

    // Might be an employee
    const employee = await prisma.employee.findUnique({
      where: { id: authUser.id },
      include: {
        primarySite: {
          select: { id: true, name: true, town: true },
        },
        business: {
          select: { status: true },
        },
      },
    })

    if (employee) {
      if (employee.business && (employee.business.status === "suspended" || employee.business.status === "cancelled")) {
        const res = NextResponse.json(
          {
            success: false,
            code: employee.business.status === "suspended" ? "BUSINESS_DEACTIVATED" : "BUSINESS_ARCHIVED",
            message: "Your business account has been deactivated.",
          },
          { status: 401 }
        )
        res.headers.set("Set-Cookie", getClearSessionCookieHeader())
        return res
      }

      return NextResponse.json({
        success: true,
        user: {
          id: employee.id,
          businessId: employee.businessId ?? null,
          employeeId: employee.id,
          name: `${employee.firstName} ${employee.lastName}`,
          firstName: employee.firstName,
          lastName: employee.lastName,
          email: employee.email,
          employeeNumber: employee.employeeNumber,
          role: "employee",
          jobTitle: employee.jobTitle,
          locationId: employee.primarySiteId,
          assignedLocation: employee.primarySite ? { id: employee.primarySite.id, name: employee.primarySite.name, town: employee.primarySite.town } : null,
        },
      })
    }

    return NextResponse.json(
      { success: false, message: "User not found." },
      { status: 404 }
    )
  } catch (error: any) {
    logger.error("GET /api/auth/me", error)
    return NextResponse.json(
      { success: false, message: "Failed to verify session." },
      { status: 500 }
    )
  }
}
