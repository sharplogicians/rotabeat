/**
 * Pure client-safe route access helper.
 * Employees can ONLY access their attendance clock portal (/attendance/clock) and /dashboard.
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
