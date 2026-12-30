"use client"

import * as React from "react"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { AdminShell } from "@/components/shell/admin-shell"
import { useAppStore } from "@/lib/store"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  CreditCard,
  Users,
  Building2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Info,
  Sparkles,
} from "lucide-react"

interface BillingSummaryResponse {
  success: boolean
  canManageBilling: boolean
  stripeConfigured: boolean
  stripeWebhookConfigured: boolean
  business: {
    id: string
    name: string
    status: string
  }
  subscription: {
    id: string
    planCode: string
    billingModel: string
    status: string
    unitPricePence: number
    minBillableEmployees: number
    minMonthlyPence: number
    trialEndsAt: string | null
    currentPeriodStart: string | null
    currentPeriodEnd: string | null
    hasStripeCustomer: boolean
    hasStripeSubscription: boolean
    paymentMethodAttached?: boolean
    paymentMethodBrand?: string | null
    paymentMethodLast4?: string | null
  }
  accessState: "active" | "trial" | "trial_expired" | "past_due" | "suspended" | "cancelled"
  trialDaysRemaining: number | null
  isTrialExpired: boolean
  billingPeriod: {
    start: string
    end: string
  }
  counts: {
    activeEmployees: number
    inactiveEmployees: number
    leftEmployees: number
    activeLocations: number
    totalLocations: number
    nonBillableAdminAccounts: number
  }
  estimate: {
    peakActiveEmployees: number
    billableEmployees: number
    extraEmployeesAboveMinimum: number
    unitPricePence: number
    minBillableEmployees: number
    minMonthlyPence: number
    totalPence: number
    formattedTotalGBP: string
    formattedUnitPriceGBP: string
    formattedMinMonthlyGBP: string
  }
  snapshots: Array<{
    id: string
    date: string
    activeEmployees: number
    activeLocations: number
    billableEmployees: number
  }>
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "—"
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
  } catch {
    return iso
  }
}

export default function BillingPage() {
  const { state } = useAppStore()
  const [summary, setSummary] = React.useState<BillingSummaryResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [checkoutLoading, setCheckoutLoading] = React.useState(false)
  const [portalLoading, setPortalLoading] = React.useState(false)
  const [snapshotLoading, setSnapshotLoading] = React.useState(false)
  const [checkoutBanner, setCheckoutBanner] = React.useState<"success" | "cancelled" | null>(null)

  const canManageBilling = state.role === "business_owner" || state.role === "head_office"

  const loadBilling = React.useCallback(async () => {
    if (!canManageBilling) {
      setLoading(false)
      return
    }
    try {
      const res = await fetch(apiUrl("/api/billing/status"))
      const data = await res.json().catch(() => null)
      if (res.ok && data?.success) {
        setSummary(data)
      } else {
        toast.error(data?.message || "Failed to load billing details.")
      }
    } catch {
      toast.error("Unable to connect to billing service.")
    } finally {
      setLoading(false)
    }
  }, [canManageBilling])

  React.useEffect(() => {
    async function init() {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search)
        const checkout = params.get("checkout")
        const sessionId = params.get("session_id")
        if (checkout === "success" || checkout === "cancelled") {
          setCheckoutBanner(checkout)
        }
        if (checkout === "success" && sessionId && canManageBilling) {
          try {
            const verifyRes = await fetch(apiUrl("/api/billing/verify-session"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId }),
            })
            const verifyData = await verifyRes.json().catch(() => null)
            if (verifyRes.ok && verifyData?.success) {
              toast.success(verifyData.message || "Pay-As-You-Go billing updated!")
            }
          } catch {}
        }
      }
      await loadBilling()
    }
    init()
  }, [loadBilling, canManageBilling])

  async function handleStartCheckout() {
    if (checkoutLoading) return
    setCheckoutLoading(true)
    try {
      const res = await fetch(apiUrl("/api/billing/checkout"), { method: "POST" })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.url) {
        toast.error(data?.message || "Unable to launch Stripe Checkout.")
        return
      }
      window.location.href = data.url
    } catch {
      toast.error("Could not start Stripe Checkout session.")
    } finally {
      setCheckoutLoading(false)
    }
  }

  async function handleOpenPortal() {
    if (portalLoading) return
    setPortalLoading(true)
    try {
      const res = await fetch(apiUrl("/api/billing/portal"), { method: "POST" })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.url) {
        toast.error(data?.message || "Unable to open Stripe Billing Portal.")
        return
      }
      window.location.href = data.url
    } catch {
      toast.error("Could not open Stripe Billing Portal.")
    } finally {
      setPortalLoading(false)
    }
  }

  async function handleCaptureSnapshot() {
    if (snapshotLoading) return
    setSnapshotLoading(true)
    try {
      const res = await fetch(apiUrl("/api/billing/usage/snapshot"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        toast.error(data?.message || "Failed to capture usage snapshot.")
        return
      }
      toast.success("Today's active employee usage snapshot recorded.")
      await loadBilling()
    } catch {
      toast.error("Unable to record usage snapshot right now.")
    } finally {
      setSnapshotLoading(false)
    }
  }

  if (!canManageBilling) {
    return (
      <AdminShell crumbs={[{ label: "Billing & Usage" }]}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CreditCard />
            </EmptyMedia>
            <EmptyTitle>Business Owner access required</EmptyTitle>
            <EmptyDescription>
              Only Business Owners or Head Office users can view billing, invoices, and subscription usage.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </AdminShell>
    )
  }

  const statusMeta: Record<
    BillingSummaryResponse["accessState"],
    { label: string; className: string }
  > = {
    active: {
      label: "Active Subscription",
      className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200",
    },
    trial: {
      label: "7-Day Free Trial",
      className: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border-indigo-200",
    },
    trial_expired: {
      label: "Trial Ended",
      className: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-200",
    },
    past_due: {
      label: "Payment Past Due",
      className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 border-amber-200",
    },
    suspended: {
      label: "Suspended",
      className: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-200",
    },
    cancelled: {
      label: "Cancelled",
      className: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300",
    },
  }

  const maxSnapshotEmployees = Math.max(
    10,
    ...(summary?.snapshots.map((s) => s.activeEmployees) || [10])
  )

  return (
    <AdminShell crumbs={[{ label: "Billing & Usage" }]}>
      <div className="flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">
              Billing &amp; Usage
            </h1>
            <p className="text-sm text-muted-foreground">
              Pay-As-You-Go subscription, peak active employee metering, and Stripe billing management.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCaptureSnapshot}
              disabled={snapshotLoading || loading}
            >
              <RefreshCw className={`size-4 mr-1.5 ${snapshotLoading ? "animate-spin" : ""}`} />
              Capture Today&apos;s Snapshot
            </Button>

            {summary?.subscription.hasStripeCustomer ? (
              <Button
                size="sm"
                onClick={handleOpenPortal}
                disabled={portalLoading || !summary.stripeConfigured}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <ExternalLink className="size-4 mr-1.5" />
                {portalLoading ? "Opening Portal…" : "Manage Billing & Invoices"}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={handleStartCheckout}
                disabled={checkoutLoading || loading || !summary?.stripeConfigured}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <CreditCard className="size-4 mr-1.5" />
                {checkoutLoading ? "Redirecting to Stripe…" : "Activate Pay-As-You-Go"}
              </Button>
            )}
          </div>
        </div>

        {/* Checkout Return Banners */}
        {checkoutBanner === "success" && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900 p-4 flex items-start gap-3 text-sm text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="size-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Subscription activated!</p>
              <p className="text-xs mt-0.5 opacity-90">
                Thank you for subscribing to RotaBeat Pay-As-You-Go. Your workspace status updates automatically via Stripe webhook.
              </p>
            </div>
          </div>
        )}

        {checkoutBanner === "cancelled" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-900 p-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Checkout cancelled</p>
              <p className="text-xs mt-0.5 opacity-90">
                No payment was taken. You can activate Pay-As-You-Go billing anytime before your trial ends.
              </p>
            </div>
          </div>
        )}

        {/* Stripe Env Setup Callout when keys are not yet configured locally */}
        {!loading && summary && !summary.stripeConfigured && (
          <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 p-4 flex items-start gap-3 text-xs sm:text-sm text-indigo-950 dark:text-indigo-200">
            <Info className="size-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Stripe API keys not configured in this environment</p>
              <p className="text-xs opacity-90 leading-relaxed">
                Daily active-employee metering and Pay-As-You-Go estimates are live. To enable live Stripe Checkout and Billing Portal redirects, add{" "}
                <code className="px-1 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-mono text-[11px]">STRIPE_SECRET_KEY</code>,{" "}
                <code className="px-1 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-mono text-[11px]">STRIPE_WEBHOOK_SECRET</code>, and optionally{" "}
                <code className="px-1 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-mono text-[11px]">STRIPE_PAYG_PRICE_ID</code> &amp;{" "}
                <code className="px-1 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-mono text-[11px]">CRON_SECRET</code> to your <code className="font-mono">.env</code>.
              </p>
            </div>
          </div>
        )}

        {loading || !summary ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <Card key={n} className="h-28 animate-pulse bg-muted/40" />
            ))}
          </div>
        ) : (
          <>
            {/* KPI Summary Cards */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium flex items-center justify-between">
                    <span>Subscription Status</span>
                    <Sparkles className="size-4 text-indigo-500" />
                  </CardDescription>
                  <div className="pt-1">
                    <Badge variant="outline" className={statusMeta[summary.accessState].className}>
                      {statusMeta[summary.accessState].label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {summary.accessState === "trial" && summary.trialDaysRemaining !== null
                    ? `${summary.trialDaysRemaining} ${summary.trialDaysRemaining === 1 ? "day" : "days"} remaining (ends ${formatDateShort(summary.subscription.trialEndsAt)})`
                    : summary.subscription.currentPeriodEnd
                      ? `Current cycle ends ${formatDateShort(summary.subscription.currentPeriodEnd)}`
                      : `Plan: Pay-As-You-Go`}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium flex items-center justify-between">
                    <span>Estimated Monthly Total</span>
                    <CreditCard className="size-4 text-emerald-600" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold font-heading">
                    {summary.estimate.formattedTotalGBP}
                    <span className="text-xs font-normal text-muted-foreground"> /mo</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {summary.estimate.billableEmployees} billable seats × {summary.estimate.formattedUnitPriceGBP}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium flex items-center justify-between">
                    <span>Peak Active Employees</span>
                    <TrendingUp className="size-4 text-indigo-500" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold font-heading">
                    {summary.estimate.peakActiveEmployees}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {summary.counts.activeEmployees} active right now · pay only for active staff
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium flex items-center justify-between">
                    <span>Active Locations</span>
                    <Building2 className="size-4 text-violet-500" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold font-heading">
                    {summary.counts.activeLocations}
                    <span className="text-xs font-normal text-muted-foreground">
                      {" "}of {summary.counts.totalLocations}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Unlimited branches included at £0 extra
                </CardContent>
              </Card>
            </div>

            {/* Pricing Breakdown & Billable Rules */}
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-base">Pay-As-You-Go Metering Calculation</CardTitle>
                  <CardDescription className="text-xs">
                    Billing cycle: {summary.billingPeriod.start} to {summary.billingPeriod.end} (peak active staff method)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-xl border bg-muted/20 divide-y text-sm">
                    <div className="flex items-center justify-between p-3.5">
                      <div>
                        <p className="font-medium">Active Employees ({summary.estimate.peakActiveEmployees} peak)</p>
                        <p className="text-xs text-muted-foreground">
                          {summary.estimate.peakActiveEmployees} active staff × {summary.estimate.formattedUnitPriceGBP}/mo · no minimum required
                        </p>
                      </div>
                      <span className="font-semibold">{summary.estimate.formattedTotalGBP}</span>
                    </div>

                    <div className="flex items-center justify-between p-3.5">
                      <div>
                        <p className="font-medium">Branches, Clock-In App &amp; Admin Accounts</p>
                        <p className="text-xs text-muted-foreground">
                          Unlimited locations, biometric clock-in, and Owner/Head Office logins
                        </p>
                      </div>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">Free</span>
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-indigo-50/50 dark:bg-indigo-950/20">
                      <span className="font-bold text-foreground">
                        {summary.accessState === "trial" ? "Estimated Monthly Total After Trial" : "Estimated Monthly Invoice"}
                      </span>
                      <span className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                        {summary.estimate.formattedTotalGBP}
                      </span>
                    </div>
                  </div>

                  {/* Who counts vs who is free */}
                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/30 dark:bg-emerald-950/15 p-3.5 space-y-1.5">
                      <p className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <Users className="size-3.5" />
                        Billable ({summary.counts.activeEmployees} currently active)
                      </p>
                      <ul className="space-y-1 text-muted-foreground">
                        <li>• Active shift employees</li>
                        <li>• Active Site Managers with Employee records</li>
                      </ul>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 p-3.5 space-y-1.5">
                      <p className="font-semibold text-foreground flex items-center gap-1.5">
                        <ShieldCheck className="size-3.5 text-indigo-500" />
                        Always Free (Non-Billable)
                      </p>
                      <ul className="space-y-1 text-muted-foreground">
                        <li>• Business Owner &amp; Head Office accounts ({summary.counts.nonBillableAdminAccounts})</li>
                        <li>• Inactive ({summary.counts.inactiveEmployees}) &amp; Left ({summary.counts.leftEmployees}) employees</li>
                      </ul>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Plan Actions Card */}
              <Card className="flex flex-col justify-between">
                <CardHeader>
                  <CardTitle className="text-base">Subscription Controls</CardTitle>
                  <CardDescription className="text-xs">
                    Powered securely by Stripe Billing. Cancel or scale anytime.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                      <span>Automatic scaling as you add or deactivate staff</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                      <span>Download VAT-ready PDF invoices anytime</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="size-4 text-indigo-500 shrink-0" />
                      <span>Daily usage snapshots logged for full transparency</span>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2">
                    {summary.subscription.paymentMethodAttached && (
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200">
                        <p className="font-semibold flex items-center gap-1.5">
                          <CheckCircle2 className="size-3.5 shrink-0" />
                          Card on file
                          {summary.subscription.paymentMethodLast4
                            ? `: ${(summary.subscription.paymentMethodBrand || "Card").toUpperCase()} •••• ${summary.subscription.paymentMethodLast4}`
                            : ""}
                        </p>
                        {summary.accessState === "trial" && summary.subscription.trialEndsAt && (
                          <p className="text-[11px] opacity-90 mt-0.5">
                            £0.00 charged today — first charge on {formatDateShort(summary.subscription.trialEndsAt)}.
                          </p>
                        )}
                      </div>
                    )}

                    {!summary.subscription.hasStripeSubscription && (
                      <Button
                        className="w-full bg-indigo-600 hover:bg-indigo-700 text-white"
                        onClick={handleStartCheckout}
                        disabled={checkoutLoading || !summary.stripeConfigured}
                      >
                        <CreditCard className="size-4 mr-2" />
                        {checkoutLoading
                          ? "Launching Stripe…"
                          : summary.accessState === "trial"
                            ? "Add Card (Free Until Trial Ends)"
                            : "Subscribe with Stripe"}
                      </Button>
                    )}

                    {summary.subscription.hasStripeCustomer && (
                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={handleOpenPortal}
                        disabled={portalLoading || !summary.stripeConfigured}
                      >
                        <ExternalLink className="size-4 mr-2" />
                        {portalLoading ? "Opening Portal…" : "Open Stripe Billing Portal"}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Daily Usage Snapshots History */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base">Daily Usage Metering History</CardTitle>
                  <CardDescription className="text-xs">
                    Daily active-employee snapshots used to determine your peak monthly billable seat count.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-xs">
                  {summary.snapshots.length} recorded {summary.snapshots.length === 1 ? "day" : "days"}
                </Badge>
              </CardHeader>
              <CardContent>
                {summary.snapshots.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center space-y-3">
                    <p className="text-sm font-medium text-foreground">No daily usage snapshots recorded yet</p>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                      Click &ldquo;Capture Today&apos;s Snapshot&rdquo; above to record today&apos;s active headcount immediately, or let the nightly metering job record it automatically.
                    </p>
                    <Button size="sm" variant="outline" onClick={handleCaptureSnapshot} disabled={snapshotLoading}>
                      <RefreshCw className={`size-3.5 mr-1.5 ${snapshotLoading ? "animate-spin" : ""}`} />
                      Capture First Snapshot
                    </Button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-2.5 pr-4 font-medium">Date</th>
                          <th className="py-2.5 pr-4 font-medium">Active Employees</th>
                          <th className="py-2.5 pr-4 font-medium w-48">Peak Bar</th>
                          <th className="py-2.5 pr-4 font-medium">Billable Employees</th>
                          <th className="py-2.5 font-medium text-right">Active Locations</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {summary.snapshots.map((snap) => {
                          const widthPct = Math.max(
                            4,
                            Math.round((snap.activeEmployees / maxSnapshotEmployees) * 100)
                          )
                          return (
                            <tr key={snap.id} className="hover:bg-muted/30">
                              <td className="py-2.5 pr-4 font-mono text-xs">{snap.date}</td>
                              <td className="py-2.5 pr-4 font-semibold">{snap.activeEmployees}</td>
                              <td className="py-2.5 pr-4">
                                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-indigo-600"
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 pr-4 text-xs text-muted-foreground">
                                {snap.billableEmployees} seats (£{((snap.billableEmployees * summary.estimate.unitPricePence) / 100).toFixed(2)}/mo eq.)
                              </td>
                              <td className="py-2.5 text-right text-xs">{snap.activeLocations}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AdminShell>
  )
}
