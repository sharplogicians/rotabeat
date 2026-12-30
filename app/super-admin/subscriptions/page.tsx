"use client"

import * as React from "react"
import Link from "next/link"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { CreditCard, RefreshCw, CheckCircle2, Clock, AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"
import {
  BusinessStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/super-admin/business-status-badge"

interface SubRow {
  id: string
  businessId: string
  businessName: string
  businessSlug: string
  businessStatus: string
  ownerName: string
  ownerEmail: string
  planCode: string
  status: string
  activeEmployees: number
  billableEmployees: number
  estimatedMonthlyGBP: string
  trialEndsAt: string | null
  hasStripeSubscription: boolean
}

export default function SuperAdminSubscriptionsPage() {
  const [summary, setSummary] = React.useState<{
    totalSubscriptions: number
    activeCount: number
    trialCount: number
    pastDueCount: number
    stripeLinkedCount: number
    estimatedActiveMrrGBP: string
  } | null>(null)
  const [rows, setRows] = React.useState<SubRow[]>([])
  const [loading, setLoading] = React.useState(true)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(apiUrl("/api/super-admin/subscriptions"))
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) {
        setSummary(json.summary)
        setRows(json.subscriptions)
      } else {
        toast.error(json?.message || "Failed to load subscriptions.")
      }
    } catch {
      toast.error("Unable to load subscriptions.")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  return (
    <SuperAdminShell
      title="Subscriptions & Billing"
      subtitle="Pay-As-You-Go subscription statuses and estimated monthly revenue across all businesses."
      actions={
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5">
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <CreditCard className="size-3.5 text-emerald-600" />
                Estimated Active MRR
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold font-heading">
                {summary?.estimatedActiveMrrGBP ?? "£0.00"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {summary?.stripeLinkedCount ?? 0} linked to Stripe
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
                Active Subscriptions
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold font-heading">
                {summary?.activeCount ?? 0}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              of {summary?.totalSubscriptions ?? 0} total
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <Clock className="size-3.5 text-indigo-600" />
                Free Trials
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold font-heading">
                {summary?.trialCount ?? 0}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">7-day trial accounts</CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 text-amber-600" />
                Past Due
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold font-heading">
                {summary?.pastDueCount ?? 0}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">Require payment update</CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50/80 dark:bg-slate-900/60 text-left text-xs font-semibold text-muted-foreground">
                    <th className="py-3 px-4">Business</th>
                    <th className="py-3 px-3">Owner</th>
                    <th className="py-3 px-3">Business Status</th>
                    <th className="py-3 px-3">Billing Status</th>
                    <th className="py-3 px-3 text-center">Active Staff</th>
                    <th className="py-3 px-3 text-center">Billable Seats</th>
                    <th className="py-3 px-3">Est. Monthly</th>
                    <th className="py-3 px-4">Stripe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-sm text-muted-foreground">
                        Loading subscriptions…
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-sm text-muted-foreground">
                        No subscriptions found.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="py-3 px-4">
                          <Link
                            href={`/super-admin/businesses/${r.businessId}`}
                            className="font-semibold hover:text-indigo-600"
                          >
                            {r.businessName}
                          </Link>
                          <p className="text-[11px] font-mono text-muted-foreground">{r.businessSlug}</p>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <p className="font-medium">{r.ownerName}</p>
                          <p className="text-muted-foreground">{r.ownerEmail}</p>
                        </td>
                        <td className="py-3 px-3">
                          <BusinessStatusBadge status={r.businessStatus} />
                        </td>
                        <td className="py-3 px-3">
                          <SubscriptionStatusBadge status={r.status} />
                        </td>
                        <td className="py-3 px-3 text-center text-xs font-medium">{r.activeEmployees}</td>
                        <td className="py-3 px-3 text-center text-xs font-medium">{r.billableEmployees}</td>
                        <td className="py-3 px-3 text-xs font-bold">{r.estimatedMonthlyGBP}</td>
                        <td className="py-3 px-4 text-xs">
                          {r.hasStripeSubscription ? (
                            <span className="text-emerald-600 font-semibold">Connected</span>
                          ) : (
                            <span className="text-muted-foreground">Not linked</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </SuperAdminShell>
  )
}
