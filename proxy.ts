import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { getSessionFromRequest } from "@/lib/auth"
import { apiUrl } from "@/lib/api"

// Routes that do NOT require authentication
const PUBLIC_ROUTES = [
  "/",
  "/signup",
  "/verify-email",
  "/dpa",
  "/privacy",
  "/privacy-policy",
  "/terms",
  "/terms-of-service",
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/verify-email",
  "/api/auth/resend-verification",
  "/api/auth/reset-password",
  "/api/device/pair",
  "/api/device/unpair",
  "/api/billing/webhook",
  "/api/billing/usage/snapshot",
  "/api/admin/sync-db",
  "/api/admin/setup-super-admin",
  "/api/attendance/action",
  "/api/attendance/status",
  "/login",
  "/_next",
  "/favicon.ico",
]

// Routes that require authentication
const PROTECTED_PAGE_PREFIXES = [
  "/super-admin",
  "/dashboard",
  "/employees",
  "/attendance",
  "/rota",
  "/sites",
  "/head-office",
  "/settings",
  "/billing",
  "/payroll",
  "/approval",
  "/managers",
  "/audit",
]

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // 1. Allow root landing page exactly
  if (pathname === "/") {
    return NextResponse.next()
  }

  // 2. If user is visiting /login or /signup, check if they are ALREADY authenticated
  if (pathname === "/login" || pathname === "/signup") {
    const session = getSessionFromRequest(request)
    if (session) {
      const destination =
        session.role === "super_admin"
          ? "/super-admin"
          : session.role === "employee"
            ? "/attendance/clock"
            : "/dashboard"
      return NextResponse.redirect(new URL(apiUrl(destination), request.url))
    }
    return NextResponse.next()
  }

  // 3. Allow public routes through
  if (
    PUBLIC_ROUTES.some((route) => route !== "/" && route !== "/login" && pathname.startsWith(route))
  ) {
    return NextResponse.next()
  }

  // 4. Allow static files and public assets
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.endsWith(".ico") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".jpg") ||
    pathname.endsWith(".svg") ||
    pathname.endsWith(".css") ||
    pathname.endsWith(".js")
  ) {
    return NextResponse.next()
  }

  // Check if this is a protected API route
  const isApiRoute = pathname.startsWith("/api/")
  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some((p) => pathname.startsWith(p))

  if (!isApiRoute && !isProtectedPage) {
    return NextResponse.next()
  }

  // ─── Verify session ────────────────────────────────────────────────────
  const session = getSessionFromRequest(request)

  if (!session) {
    if (isApiRoute) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 }
      )
    }
    // Redirect to login for page routes
    const loginUrl = new URL(apiUrl("/login"), request.url)
    loginUrl.searchParams.set("redirect", pathname)
    return NextResponse.redirect(loginUrl)
  }

  // ─── Inject auth headers for downstream API route handlers ─────────────
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-user-id", session.userId)
  requestHeaders.set("x-user-role", session.role)
  requestHeaders.set("x-user-name", session.userName)
  if (session.businessId) {
    requestHeaders.set("x-business-id", session.businessId)
  }
  if (typeof session.sessionVersion === "number") {
    requestHeaders.set("x-session-version", String(session.sessionVersion))
  }
  if (session.locationId) {
    requestHeaders.set("x-user-site", session.locationId)
  }

  // ─── Role-based page & Super Admin API access ──────────────────────────
  if (pathname.startsWith("/api/super-admin") && session.role !== "super_admin") {
    return NextResponse.json(
      { success: false, code: "FORBIDDEN", message: "Access Denied: Super Admin privileges required." },
      { status: 403 }
    )
  }

  if (isProtectedPage) {
    if (pathname.startsWith("/super-admin") && session.role !== "super_admin") {
      const fallback = session.role === "employee" ? "/attendance/clock" : "/dashboard"
      return NextResponse.redirect(new URL(apiUrl(fallback), request.url))
    }

    if (session.role === "super_admin" && !pathname.startsWith("/super-admin")) {
      return NextResponse.redirect(new URL(apiUrl("/super-admin"), request.url))
    }

    if (session.role === "employee") {
      // Employees can access the attendance clock portal and their dashboard
      if (!pathname.startsWith("/attendance/clock") && !pathname.startsWith("/dashboard")) {
        const clockUrl = new URL(apiUrl("/attendance/clock"), request.url)
        return NextResponse.redirect(clockUrl)
      }
    }
  }

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })
}

export default proxy

export const config = {
  matcher: [
    // Match all API routes except auth login
    "/api/:path*",
    // Match root landing page and auth entry pages
    "/",
    "/login",
    "/signup",
    "/verify-email",
    // Match all protected pages
    "/super-admin/:path*",
    "/dashboard/:path*",
    "/employees/:path*",
    "/attendance/:path*",
    "/rota/:path*",
    "/sites/:path*",
    "/head-office/:path*",
    "/settings/:path*",
    "/billing/:path*",
    "/payroll/:path*",
    "/approval/:path*",
    "/managers/:path*",
    "/audit/:path*",
  ],
}
