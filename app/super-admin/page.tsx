"use client"

import * as React from "react"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import {
  Building2,
  CheckCircle2,
  Clock,
  Ban,
  MapPin,
  Users,
  RefreshCw,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"
import {
  BusinessesTable,
  type SuperAdminBusinessRow,
} from "@/components/super-admin/businesses-table"

interface OverviewKpis {
  totalBusinesses: number
  activeBusinesses: number
  trialBusinesses: number
  deactivatedBusinesses: number
  archivedBusinesses: number
  totalLocations: number
  totalEmployees: number
  activeEmployees: number
  estimatedMonthlyRevenueGBP: string
}

export default function SuperAdminDashboardPage() {
  const [kpis, setKpis] = React.useState<OverviewKpis | null>(null)
  const [businesses, setBusinesses] = React.useState<SuperAdminBusinessRow[]>([])
  const [loading, setLoading] = React.useState(true)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    try {
      const [ovRes, bizRes] = await Promise.all([
        fetch(apiUrl("/api/super-admin/overview")),
        fetch(apiUrl("/api/super-admin/businesses")),
      ])
      const [ovData, bizData] = await Promise.all([
        ovRes.json().catch(() => null),
        bizRes.json().catch(() => null),
      ])

      if (ovRes.ok && ovData?.success) {
        setKpis(ovData.kpis)
      }
      if (bizRes.ok && bizData?.success) {
        setBusinesses(bizData.businesses)
      } else if (!bizRes.ok) {
        toast.error(bizData?.message || "Failed to load businesses.")
      }
    } catch {
      toast.error("Unable to load Super Admin dashboard data.")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    loadData()
  }, [loadData])

  const cards = [
    {
      label: "Total Registered Businesses",
      value: kpis?.totalBusinesses ?? 0,
      hint: kpis?.archivedBusinesses ? `${kpis.archivedBusinesses} archived` : "Across platform",
      icon: Building2,
      iconClass: "text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60",
    },
    {
      label: "Active Businesses",
      value: kpis?.activeBusinesses ?? 0,
      hint: kpis?.estimatedMonthlyRevenueGBP ? `Est. ${kpis.estimatedMonthlyRevenueGBP}/mo` : "Live tenants",
      icon: CheckCircle2,
      iconClass: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60",
    },
    {
      label: "Trial Businesses",
      value: kpis?.trialBusinesses ?? 0,
      hint: "7-day free trial",
      icon: Clock,
      iconClass: "text-blue-600 bg-blue-50 dark:bg-blue-950/60",
    },
    {
      label: "Deactivated Businesses",
      value: kpis?.deactivatedBusinesses ?? 0,
      hint: "Access paused, data kept",
      icon: Ban,
      iconClass: "text-rose-600 bg-rose-50 dark:bg-rose-950/60",
    },
    {
      label: "Total Locations",
      value: kpis?.totalLocations ?? 0,
      hint: "Across all businesses",
      icon: MapPin,
      iconClass: "text-violet-600 bg-violet-50 dark:bg-violet-950/60",
    },
    {
      label: "Total Employees",
      value: kpis?.totalEmployees ?? 0,
      hint: `${kpis?.activeEmployees ?? 0} currently active`,
      icon: Users,
      iconClass: "text-amber-600 bg-amber-50 dark:bg-amber-950/60",
    },
  ]

  return (
    <SuperAdminShell
      title="Super Admin Dashboard"
      subtitle="Centralized multi-tenant management across all registered RotaBeat businesses."
      actions={
        <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="gap-1.5">
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-6">
        {/* 6 Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cards.map((card) => (
            <Card key={card.label} className="border-slate-200/80 dark:border-slate-800 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                <CardDescription className="text-xs font-medium">{card.label}</CardDescription>
                <div className={`size-9 rounded-lg flex items-center justify-center ${card.iconClass}`}>
                  <card.icon className="size-4" />
                </div>
              </CardHeader>
              <CardContent>
                <CardTitle className="text-2xl sm:text-3xl font-extrabold font-heading">
                  {loading && !kpis ? "—" : card.value}
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">{card.hint}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* All Registered Businesses Table */}
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-bold text-foreground">All Registered Businesses</h2>
            <p className="text-xs text-muted-foreground">
              Click any business to inspect its locations and per-location employee counts, or deactivate, reactivate, and archive tenants safely.
            </p>
          </div>
          <BusinessesTable businesses={businesses} onChanged={loadData} loading={loading} />
        </section>
      </div>
    </SuperAdminShell>
  )
}
