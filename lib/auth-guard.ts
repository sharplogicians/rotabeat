import { NextResponse } from "next/server"
import { apiUrl } from '@/lib/api';
import { prisma } from "@/lib/prisma"

export interface AuthUser {
  id: string
  role: "super_admin" | "business_owner" | "head_office" | "manager" | "kiosk" | "employee"
  businessId?: string | null
  locationId?: string | null
  userName?: string
  sessionVersion?: number
}

/**
 * Validates route access based on user role.
 * Employees can ONLY access their attendance clock portal (/attendance/clock).
 * Business Owners, Head Office, & Managers can access management routes.
 */
export function canAccessRoute(role: string, pathname: string): boolean {
  if (role === "employee") {
    if (pathname === "/attendance/clock" || pathname === "/dashboard" || pathname === "/login") {
      return true
    }
    return false
  }
  return true
}

/**
 * Validates if the authenticated user has permission to access the requested location ID.
 * Business Owner / Head Office -> Access to all locations.
 * Manager -> Access ONLY to their single assigned location ID.
 */
export function validateLocationAccess(user: AuthUser, requestedLocationId?: string | null): { allowed: boolean; response?: NextResponse } {
  if (user.role === "business_owner" || user.role === "head_office") {
    return { allowed: true }
  }

  if (user.role === "manager") {
    if (!user.locationId || !requestedLocationId) {
      return {
        allowed: false,
        response: NextResponse.json({
          success: false,
          message: "Access Denied: Unassigned or invalid location.",
        }, { status: 403 }),
      }
    }

    if (user.locationId !== requestedLocationId) {
      return {
        allowed: false,
        response: NextResponse.json({
          success: false,
          message: "Access Denied: You are not authorized to view or manage this location.",
        }, { status: 403 }),
      }
    }

    return { allowed: true }
  }

  if (user.role === "employee") {
    return {
      allowed: false,
      response: NextResponse.json({
        success: false,
        message: "Access Denied: Employees can only access their attendance portal.",
      }, { status: 403 }),
    }
  }

  return {
    allowed: false,
    response: NextResponse.json({
      success: false,
      message: "Access Denied: Unauthorized role.",
    }, { status: 403 }),
  }
}

// ─── Server-side API Auth Enforcement ────────────────────────────────────────

import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth"

/**
 * Extracts the authenticated user from proxy-injected headers or direct cookie.
 * Returns the AuthUser or null if not authenticated.
 * Call this at the top of every protected API route handler.
 */
export function getApiUser(request: Request): AuthUser | null {
  // 1. Check proxy-injected headers
  const userId = request.headers.get("x-user-id")
  const userRole = request.headers.get("x-user-role")
  const userName = request.headers.get("x-user-name")
  const userSite = request.headers.get("x-user-site")
  const businessId = request.headers.get("x-business-id")
  const sessionVerRaw = request.headers.get("x-session-version")

  if (userId && userRole) {
    return {
      id: userId,
      role: userRole as AuthUser["role"],
      businessId: businessId || null,
      locationId: userSite || null,
      userName: userName || undefined,
      sessionVersion: sessionVerRaw !== null ? Number(sessionVerRaw) : undefined,
    }
  }

  // 2. Direct Cookie Fallback (Guarantees authentication works even if proxy headers are bypassed)
  try {
    const cookieHeader = request.headers.get("cookie") || ""
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`))
    if (match && match[1]) {
      const session = verifySessionToken(match[1])
      if (session) {
        return {
          id: session.userId,
          role: session.role as AuthUser["role"],
          businessId: session.businessId || null,
          locationId: session.locationId || null,
          userName: session.userName,
          sessionVersion: session.sessionVersion,
        }
      }
    }
  } catch {}

  return null
}

/**
 * Ensures the authenticated user belongs to a valid business tenant (unless super_admin)
 * and throws HTTP 403 if attempting to access another tenant's businessId.
 */
export function enforceBusinessAccess(user: AuthUser, targetBusinessId?: string | null): string {
  if (user.role === "super_admin") {
    if (!targetBusinessId) {
      throw NextResponse.json(
        { success: false, message: "Target businessId is required for super_admin action." },
        { status: 400 }
      )
    }
    return targetBusinessId
  }

  if (!user.businessId) {
    throw NextResponse.json(
      { success: false, message: "Access Denied: No business context in session." },
      { status: 403 }
    )
  }

  if (targetBusinessId && targetBusinessId !== user.businessId) {
    throw NextResponse.json(
      { success: false, message: "Access Denied: Cross-business access is forbidden." },
      { status: 403 }
    )
  }

  return user.businessId
}

/**
 * Extracts the authenticated user from proxy-injected headers.
 * Returns the AuthUser or throws a 401 JSON response.
 */
export function enforceApiAuth(request: Request): AuthUser {
  const user = getApiUser(request)
  if (!user) {
    throw NextResponse.json(
      { success: false, message: "Authentication required." },
      { status: 401 }
    )
  }
  return user
}

/**
 * Enforces site-based data isolation.
 * Business Owners / Head Office can access any site.
 * Managers can only access their assigned site.
 * If the manager's assigned site doesn't match the requested siteId, throws 403.
 * Returns the effective siteId to use in queries (manager's site for managers, passed siteId for owners).
 */
export function enforceSiteAccess(user: AuthUser, requestedSiteId?: string | null): string | undefined {
  // Business owners and head office can access any site
  if (user.role === "business_owner" || user.role === "head_office") {
    return requestedSiteId || undefined
  }

  // Managers are always scoped to their assigned location
  if (user.role === "manager") {
    if (!user.locationId) {
      throw NextResponse.json(
        { success: false, message: "Access Denied: No site assigned to your account." },
        { status: 403 }
      )
    }

    // If a siteId was requested, verify it matches the manager's site
    if (requestedSiteId && requestedSiteId !== user.locationId) {
      throw NextResponse.json(
        { success: false, message: "Access Denied: You can only access data for your assigned site." },
        { status: 403 }
      )
    }

    // Always return the manager's assigned site
    return user.locationId
  }

  // Kiosk and employee roles — return the requested site if provided
  return requestedSiteId || undefined
}

/**
 * Strictly verifies the authenticated user is a Super Admin from the database
 * (not just trusting a JWT/cookie header or frontend state).
 * Returns the verified AuthUser or throws a 401/403 NextResponse.
 */
export async function enforceSuperAdmin(request: Request): Promise<AuthUser> {
  const user = getApiUser(request)
  if (!user) {
    throw NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401 }
    )
  }

  if (user.role !== "super_admin") {
    throw NextResponse.json(
      { success: false, code: "FORBIDDEN", message: "Access Denied: Super Admin privileges required." },
      { status: 403 }
    )
  }

  // Re-verify role, active status, and sessionVersion directly against MySQL
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, name: true, role: true, status: true, sessionVersion: true },
  })

  if (!dbUser || dbUser.role !== "super_admin" || dbUser.status !== "active") {
    throw NextResponse.json(
      { success: false, code: "FORBIDDEN", message: "Access Denied: Super Admin account is inactive or unauthorized." },
      { status: 403 }
    )
  }

  if (typeof user.sessionVersion === "number" && user.sessionVersion !== dbUser.sessionVersion) {
    throw NextResponse.json(
      { success: false, code: "SESSION_REVOKED", message: "Session expired or revoked. Please sign in again." },
      { status: 401 }
    )
  }

  return {
    id: dbUser.id,
    role: "super_admin",
    businessId: null,
    locationId: null,
    userName: dbUser.name,
    sessionVersion: dbUser.sessionVersion,
  }
}

/**
 * Backend enforcement ensuring a tenant business is NOT deactivated (suspended)
 * or archived (cancelled) before allowing dashboard/API operations.
 * Super Admins bypass this check.
 */
export async function enforceBusinessActive(user: AuthUser): Promise<void> {
  if (user.role === "super_admin" || !user.businessId) return

  const business = await prisma.business.findUnique({
    where: { id: user.businessId },
    select: { status: true, name: true },
  })

  if (!business) {
    throw NextResponse.json(
      { success: false, code: "BUSINESS_NOT_FOUND", message: "Business account not found." },
      { status: 403 }
    )
  }

  if (business.status === "suspended") {
    throw NextResponse.json(
      {
        success: false,
        code: "BUSINESS_DEACTIVATED",
        message: "This business account has been deactivated by the administrator. Please contact RotaBeat support.",
      },
      { status: 403 }
    )
  }

  if (business.status === "cancelled") {
    throw NextResponse.json(
      {
        success: false,
        code: "BUSINESS_ARCHIVED",
        message: "This business account has been archived. Please contact RotaBeat support to restore access.",
      },
      { status: 403 }
    )
  }
}
