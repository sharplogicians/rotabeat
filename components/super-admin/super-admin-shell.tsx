"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  LayoutDashboard,
  Building2,
  CreditCard,
  ShieldCheck,
  ScrollText,
  LogOut,
  Menu,
  X,
} from "lucide-react"
import { RotaBeatLogo } from "@/components/brand/rotabeat-logo"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useAppStore } from "@/lib/store"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

const SUPER_ADMIN_NAV = [
  { href: "/super-admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/super-admin/businesses", label: "Businesses", icon: Building2, exact: false },
  { href: "/super-admin/subscriptions", label: "Subscriptions & Billing", icon: CreditCard, exact: false },
  { href: "/super-admin/audit-logs", label: "Audit Logs", icon: ScrollText, exact: false },
] as const

export function SuperAdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string
  subtitle?: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const { state } = useAppStore()
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [loggingOut, setLoggingOut] = React.useState(false)

  // Client-side guard complementing server proxy & API guards
  React.useEffect(() => {
    if (state.sessionReady && state.role !== "super_admin") {
      router.replace(state.role === "employee" ? "/attendance/clock" : "/dashboard")
    }
  }, [state.sessionReady, state.role, router])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await fetch(apiUrl("/api/auth/logout"), { method: "POST" })
    } catch {}
    if (typeof window !== "undefined") {
      sessionStorage.clear()
      window.location.replace(apiUrl("/login"))
    } else {
      router.replace("/login")
    }
    toast.success("Signed out")
  }

  const adminName = state.currentUserProfile?.name || "Super Admin"
  const adminEmail = state.currentUserProfile?.email || ""

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-4">
        <Link href="/super-admin" className="flex items-center gap-2">
          <RotaBeatLogo size="sm" priority />
        </Link>
        <div className="mt-2.5 flex items-center gap-1.5">
          <Badge className="bg-indigo-600 hover:bg-indigo-600 text-white text-[10px] font-semibold px-2 py-0.5 gap-1">
            <ShieldCheck className="size-3" />
            Super Admin Console
          </Badge>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {SUPER_ADMIN_NAV.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
              )}
            >
              <item.icon className="size-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          )
        })}
      </nav>

      <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-3">
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 px-3 py-2.5">
          <p className="text-xs font-semibold text-foreground truncate">{adminName}</p>
          {adminEmail && <p className="text-[11px] text-muted-foreground truncate">{adminEmail}</p>}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loggingOut}
          onClick={handleLogout}
          className="w-full justify-start gap-2 text-slate-600 hover:text-rose-600 hover:border-rose-200"
        >
          <LogOut className="size-4" />
          {loggingOut ? "Signing out…" : "Logout"}
        </Button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f19] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1422] z-30">
        {navContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#0f1422] border-r border-slate-200 dark:border-slate-800 h-full z-10">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0f1422]/90 backdrop-blur-md">
          <div className="px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="Open navigation"
              >
                <Menu className="size-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-heading text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs sm:text-sm text-muted-foreground truncate mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-full min-w-0">
          {children}
        </main>
      </div>
    </div>
  )
}
