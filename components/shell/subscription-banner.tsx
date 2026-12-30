"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { apiUrl } from "@/lib/api"
import { useAppStore } from "@/lib/store"
import { AlertTriangle, Clock, CreditCard, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"

interface BillingBannerData {
  accessState: "active" | "trial" | "trial_expired" | "past_due" | "suspended" | "cancelled"
  trialDaysRemaining: number | null
  canManageBilling: boolean
}

export function SubscriptionBanner() {
  const { state } = useAppStore()
  const pathname = usePathname()
  const [status, setStatus] = React.useState<BillingBannerData | null>(null)

  const isBillingPage = pathname === "/billing" || pathname.startsWith("/billing/")
  const isEmployee = state.role === "employee"

  React.useEffect(() => {
    if (!state.sessionReady || isEmployee || isBillingPage) return
    let active = true
    async function load() {
      try {
        const res = await fetch(apiUrl("/api/billing/status"))
        if (!res.ok) return
        const data = await res.json()
        if (active && data.success) {
          setStatus({
            accessState: data.accessState,
            trialDaysRemaining: data.trialDaysRemaining ?? null,
            canManageBilling: Boolean(data.canManageBilling),
          })
        }
      } catch {}
    }
    load()
    return () => {
      active = false
    }
  }, [state.sessionReady, isEmployee, isBillingPage])

  if (!status || isEmployee || isBillingPage) return null

  // Active subscription or trial with > 3 days remaining: keep UI clean
  if (
    status.accessState === "active" ||
    (status.accessState === "trial" &&
      (status.trialDaysRemaining === null || status.trialDaysRemaining > 3))
  ) {
    return null
  }

  if (status.accessState === "trial") {
    return (
      <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm text-indigo-950 dark:text-indigo-200">
          <Clock className="size-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>
            <strong>
              {status.trialDaysRemaining} {status.trialDaysRemaining === 1 ? "day" : "days"} left
            </strong>{" "}
            in your 7-day free trial. Add a payment card (£4/active employee/mo, no minimum) — £0.00 is charged until your trial ends.
          </span>
        </div>
        {status.canManageBilling && (
          <Link href="/billing">
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs h-8">
              <CreditCard className="size-3.5 mr-1.5" />
              Activate Billing
            </Button>
          </Link>
        )}
      </div>
    )
  }

  if (status.accessState === "past_due") {
    return (
      <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-950 dark:text-amber-200">
          <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            <strong>Payment past due:</strong> Your latest RotaBeat invoice could not be collected. Update your payment method to avoid suspension.
          </span>
        </div>
        {status.canManageBilling && (
          <Link href="/billing">
            <Button size="sm" variant="outline" className="border-amber-400 text-xs h-8 bg-white dark:bg-slate-900">
              Update Payment Method
            </Button>
          </Link>
        )}
      </div>
    )
  }

  // trial_expired, suspended, or cancelled
  const title =
    status.accessState === "trial_expired"
      ? "Free trial ended:"
      : status.accessState === "suspended"
        ? "Workspace suspended:"
        : "Subscription cancelled:"

  return (
    <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 text-xs sm:text-sm text-rose-950 dark:text-rose-200">
        <ShieldAlert className="size-4 text-rose-600 dark:text-rose-400 shrink-0" />
        <span>
          <strong>{title}</strong> Creating or editing locations, staff, and rotas is paused. Read-only access and payroll CSV exports remain available.
        </span>
      </div>
      {status.canManageBilling && (
        <Link href="/billing">
          <Button size="sm" className="bg-rose-600 hover:bg-rose-700 text-white text-xs h-8">
            <CreditCard className="size-3.5 mr-1.5" />
            Manage Billing
          </Button>
        </Link>
      )}
    </div>
  )
}
