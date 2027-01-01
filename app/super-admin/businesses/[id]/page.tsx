"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import {
  ArrowLeft,
  Building2,
  MapPin,
  Users,
  Mail,
  Calendar,
  CreditCard,
  Ban,
  RotateCcw,
  Archive,
  Eye,
  AlertTriangle,
  CheckCircle2,
  ScrollText,
  Smartphone,
  ShieldCheck,
  CalendarRange,
  FileSpreadsheet,
  Clock,
  UserCog,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"
import {
  BusinessStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/super-admin/business-status-badge"

interface BusinessDetailsData {
  business: {
    id: string
    name: string
    slug: string
    country: string
    timeZone: string
    status: string
    deactivatedAt: string | null
    archivedAt: string | null
    termsAcceptedAt: string | null
    dpaAcceptedAt: string | null
    policyVersion: string | null
    createdAt: string
    owner: {
      id: string
      name: string
      email: string
      verified: boolean
      status: string
    } | null
    totalLocations: number
    totalEmployees: number
    activeEmployees: number
    totalUsers: number
    onboardingPercent: number
    onboardingChecklist: {
      locationAdded: boolean
      settingsConfigured: boolean
      managerAdded: boolean
      employeesAdded: boolean
      firstRotaPublished: boolean
      kioskActivated: boolean
      firstCycleCompleted: boolean
      completedAt: string | null
    } | null
    operations: {
      totalShifts: number
      publishedRotas: number
      attendanceRecords: number
      payrollExports: number
      activeDevices: number
      lastActivityAt: string | null
    }
    subscription: {
      planCode: string
      billingModel: string
      status: string
      trialEndsAt: string | null
      currentPeriodEnd: string | null
      hasStripeCustomer: boolean
      hasStripeSubscription: boolean
      paymentMethodAttached: boolean
      paymentMethodBrand: string | null
      paymentMethodLast4: string | null
      estimateGBP: string
      billableEmployees: number
    } | null
  }
  locations: Array<{
    id: string
    name: string
    code: string | null
    town: string
    address: string
    city: string | null
    postalCode: string | null
    phone: string | null
    status: string
    createdAt: string
    totalEmployees: number
    activeEmployees: number
    totalShifts: number
    activeDevices: number
    manager: { id: string; name: string; email: string; status: string } | null
  }>
  users: Array<{
    id: string
    name: string
    email: string
    role: string
    verified: boolean
    status: string
    assignedLocationName: string | null
    createdAt: string
  }>
  recentAuditLogs: Array<{
    id: string
    timestamp: string
    userName: string
    role: string
    entity: string
    action: string
    reason: string | null
    source: string
  }>
}

export default function SuperAdminBusinessDetailsPage() {
  const params = useParams<{ id: string }>()
  const businessId = params?.id

  const [data, setData] = React.useState<BusinessDetailsData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [actionLoading, setActionLoading] = React.useState(false)

  const [deactivateOpen, setDeactivateOpen] = React.useState(false)
  const [reactivateOpen, setReactivateOpen] = React.useState(false)
  const [archiveOpen, setArchiveOpen] = React.useState(false)
  const [archiveConfirmText, setArchiveConfirmText] = React.useState("")

  const loadDetails = React.useCallback(async () => {
    if (!businessId) return
    setLoading(true)
    try {
      const res = await fetch(apiUrl(`/api/super-admin/businesses/${businessId}`))
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) {
        setData(json)
      } else {
        toast.error(json?.message || "Failed to load business details.")
      }
    } catch {
      toast.error("Unable to load business details.")
    } finally {
      setLoading(false)
    }
  }, [businessId])

  React.useEffect(() => {
    loadDetails()
  }, [loadDetails])

  async function runAction(path: string, body: Record<string, any>) {
    setActionLoading(true)
    try {
      const res = await fetch(apiUrl(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        toast.error(json?.message || "Action failed.")
        return false
      }
      toast.success(json.message || "Updated successfully.")
      await loadDetails()
      return true
    } catch {
      toast.error("Server connection error.")
      return false
    } finally {
      setActionLoading(false)
    }
  }

  const biz = data?.business

  return (
    <SuperAdminShell
      title={biz ? biz.name : "Business Details"}
      subtitle={biz ? `Slug: ${biz.slug} · Strictly isolated tenant view` : "Loading business information…"}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/super-admin/businesses">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="size-4" />
              All Businesses
            </Button>
          </Link>
          {biz && (biz.status === "suspended" || biz.status === "cancelled") && (
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              onClick={() => setReactivateOpen(true)}
            >
              <RotateCcw className="size-4" />
              Reactivate
            </Button>
          )}
          {biz && biz.status !== "suspended" && biz.status !== "cancelled" && (
            <Button
              size="sm"
              variant="outline"
              className="text-amber-700 border-amber-300 hover:bg-amber-50 gap-1.5"
              onClick={() => setDeactivateOpen(true)}
            >
              <Ban className="size-4" />
              Deactivate
            </Button>
          )}
          {biz && biz.status !== "cancelled" && (
            <Button
              size="sm"
              variant="outline"
              className="text-rose-700 border-rose-300 hover:bg-rose-50 gap-1.5"
              onClick={() => {
                setArchiveConfirmText("")
                setArchiveOpen(true)
              }}
            >
              <Archive className="size-4" />
              Archive
            </Button>
          )}
        </div>
      }
    >
      {loading && !data ? (
        <div className="py-16 text-center text-sm text-muted-foreground">Loading business details…</div>
      ) : !biz ? (
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <Building2 className="size-10 mx-auto text-muted-foreground opacity-40" />
            <p className="text-sm font-semibold">Business not found</p>
            <Link href="/super-admin/businesses">
              <Button variant="outline" size="sm">Back to Businesses</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Status Warning Banner if Deactivated or Archived */}
          {biz.status === "suspended" && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 px-4 py-3 text-sm text-rose-900 dark:text-rose-200 flex items-center gap-2.5">
              <Ban className="size-4 shrink-0" />
              <span>
                <strong>Deactivated:</strong> All users of this business are locked out while all data remains safely preserved.
              </span>
            </div>
          )}
          {biz.status === "cancelled" && (
            <div className="rounded-xl border border-slate-300 bg-slate-100 dark:bg-slate-900 dark:border-slate-700 px-4 py-3 text-sm text-slate-800 dark:text-slate-200 flex items-center gap-2.5">
              <Archive className="size-4 shrink-0" />
              <span>
                <strong>Archived (Soft-Deleted):</strong> All access is revoked. Historical billing, payroll, attendance, and audit records are preserved.
              </span>
            </div>
          )}

          {/* Header Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <Mail className="size-3.5 text-indigo-500" />
                  Business Owner
                </CardDescription>
                <CardTitle className="text-base font-bold flex items-center gap-1.5">
                  {biz.owner?.name ?? "—"}
                  {biz.owner?.verified && <CheckCircle2 className="size-3.5 text-emerald-500" />}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                <p className="truncate">{biz.owner?.email ?? "—"}</p>
                <p className="flex items-center gap-1">
                  <Calendar className="size-3" />
                  Registered{" "}
                  {new Date(biz.createdAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium">Business &amp; Billing Status</CardDescription>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <BusinessStatusBadge status={biz.status} />
                  <SubscriptionStatusBadge status={biz.subscription?.status ?? "trial"} />
                </div>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                <p className="flex items-center gap-1.5">
                  <CreditCard className="size-3.5 text-emerald-600 shrink-0" />
                  Est. {biz.subscription?.estimateGBP ?? "£0.00"}/mo ({biz.subscription?.billableEmployees ?? 0} billable seats)
                </p>
                <p className="text-[11px]">
                  {biz.subscription?.paymentMethodAttached ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Card on file
                      {biz.subscription.paymentMethodLast4
                        ? `: ${(biz.subscription.paymentMethodBrand || "Card").toUpperCase()} •••• ${biz.subscription.paymentMethodLast4}`
                        : ""}
                    </span>
                  ) : (
                    <span>No card attached yet</span>
                  )}
                  {biz.subscription?.status === "trial" && biz.subscription?.trialEndsAt && (
                    <span>
                      {" · Trial ends "}
                      {new Date(biz.subscription.trialEndsAt).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                      })}
                    </span>
                  )}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-violet-500" />
                  Total Locations
                </CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading">
                  {biz.totalLocations}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Scoped strictly to {biz.name}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <Users className="size-3.5 text-amber-500" />
                  Total Employees
                </CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading">
                  {biz.totalEmployees}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {biz.activeEmployees} active · Onboarding {biz.onboardingPercent}%
              </CardContent>
            </Card>
          </div>

          {/* Operational Activity & Compliance Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <CalendarRange className="size-4 text-indigo-500" />
                  Platform Usage &amp; Activity
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <p className="text-lg font-bold font-heading">{biz.operations.publishedRotas}</p>
                    <p className="text-[11px] text-muted-foreground">Published Rotas</p>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <p className="text-lg font-bold font-heading">{biz.operations.totalShifts}</p>
                    <p className="text-[11px] text-muted-foreground">Shifts</p>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <p className="text-lg font-bold font-heading">{biz.operations.attendanceRecords}</p>
                    <p className="text-[11px] text-muted-foreground">Attendance</p>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <p className="text-lg font-bold font-heading">{biz.operations.payrollExports}</p>
                    <p className="text-[11px] text-muted-foreground">Payroll CSVs</p>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <p className="text-lg font-bold font-heading text-indigo-600 dark:text-indigo-400">
                      {biz.operations.activeDevices}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Paired Devices</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground mt-3 flex items-center gap-1.5">
                  <Clock className="size-3.5" />
                  Last recorded activity:{" "}
                  <span className="font-medium text-foreground">
                    {biz.operations.lastActivityAt
                      ? new Date(biz.operations.lastActivityAt).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "No activity yet"}
                  </span>
                  {" · "}Time Zone: <span className="font-medium text-foreground">{biz.timeZone}</span>
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-600" />
                  Legal &amp; Onboarding
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Terms of Service</span>
                  <span className="font-medium">
                    {biz.termsAcceptedAt
                      ? new Date(biz.termsAcceptedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                      : "Not recorded"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">UK GDPR DPA</span>
                  <span className="font-medium">
                    {biz.dpaAcceptedAt
                      ? new Date(biz.dpaAcceptedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                      : "Not recorded"}
                  </span>
                </div>
                {biz.onboardingChecklist && (
                  <div className="pt-2 border-t flex flex-wrap gap-1.5">
                    {[
                      { label: "Location", ok: biz.onboardingChecklist.locationAdded },
                      { label: "Settings", ok: biz.onboardingChecklist.settingsConfigured },
                      { label: "Staff", ok: biz.onboardingChecklist.employeesAdded },
                      { label: "Rota", ok: biz.onboardingChecklist.firstRotaPublished },
                      { label: "Clock-In", ok: biz.onboardingChecklist.kioskActivated },
                      { label: "Payroll", ok: biz.onboardingChecklist.firstCycleCompleted },
                    ].map((item) => (
                      <Badge
                        key={item.label}
                        variant="outline"
                        className={
                          item.ok
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0"
                            : "text-muted-foreground text-[10px] px-1.5 py-0 opacity-60"
                        }
                      >
                        {item.ok ? "✓ " : ""}
                        {item.label}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Location Management Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Locations for {biz.name}</CardTitle>
              <CardDescription className="text-xs">
                Only locations belonging to this business ({biz.slug}) are shown. Employee counts and paired devices are calculated separately per location from live database records.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y bg-slate-50/80 dark:bg-slate-900/60 text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-3 px-4">Location Name</th>
                      <th className="py-3 px-3">Address</th>
                      <th className="py-3 px-3">Site Manager</th>
                      <th className="py-3 px-3 text-center">Employees</th>
                      <th className="py-3 px-3 text-center">Devices</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.locations.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                          <MapPin className="size-7 mx-auto mb-2 opacity-30" />
                          This business has not added any locations yet.
                        </td>
                      </tr>
                    ) : (
                      data.locations.map((loc) => (
                        <tr key={loc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{loc.name}</span>
                              {loc.code && (
                                <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                                  {loc.code}
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs text-muted-foreground">
                            {[loc.address, loc.town, loc.postalCode].filter(Boolean).join(", ") || "—"}
                          </td>
                          <td className="py-3 px-3 text-xs">
                            {loc.manager ? (
                              <div>
                                <p className="font-medium text-foreground">{loc.manager.name}</p>
                                <p className="text-[11px] text-muted-foreground">{loc.manager.email}</p>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Unassigned</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center text-xs">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {loc.activeEmployees}
                            </span>
                            <span className="text-muted-foreground"> / {loc.totalEmployees}</span>
                          </td>
                          <td className="py-3 px-3 text-center text-xs">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <Smartphone className="size-3 text-indigo-500" />
                              {loc.activeDevices}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <Badge
                              variant="outline"
                              className={
                                loc.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]"
                                  : "bg-slate-100 text-slate-600 border-slate-300 text-[11px]"
                              }
                            >
                              {loc.status === "active" ? "Active" : "Inactive"}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Link href={`/super-admin/businesses/${biz.id}/locations/${loc.id}`}>
                              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1">
                                <Eye className="size-3.5" />
                                View Details
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Business Users (Owners & Site Managers) */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <UserCog className="size-4 text-indigo-500" />
                Owners &amp; Manager Accounts ({data.users.length})
              </CardTitle>
              <CardDescription className="text-xs">
                All portal login accounts associated with {biz.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-y bg-slate-50/80 dark:bg-slate-900/60 text-left font-semibold text-muted-foreground">
                      <th className="py-2.5 px-4">Name</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Assigned Location</th>
                      <th className="py-2.5 px-3">Email Verified</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-muted-foreground">
                          No user accounts found.
                        </td>
                      </tr>
                    ) : (
                      data.users.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2.5 px-4 font-medium text-foreground">{u.name}</td>
                          <td className="py-2.5 px-3 text-muted-foreground">{u.email}</td>
                          <td className="py-2.5 px-3 capitalize">{u.role.replace("_", " ")}</td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {u.assignedLocationName ?? (u.role === "business_owner" || u.role === "head_office" ? "All locations" : "—")}
                          </td>
                          <td className="py-2.5 px-3">
                            {u.verified ? (
                              <span className="text-emerald-600 font-medium">Verified</span>
                            ) : (
                              <span className="text-amber-600 font-medium">Pending</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {u.status}
                            </Badge>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Recent Audit Logs for This Business */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ScrollText className="size-4 text-indigo-500" />
                Recent Audit Activity
              </CardTitle>
              <CardDescription className="text-xs">
                Latest administrative and security events recorded for {biz.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-y bg-slate-50/80 dark:bg-slate-900/60 text-left font-semibold text-muted-foreground">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Entity</th>
                      <th className="py-2.5 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.recentAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-muted-foreground">
                          No audit logs recorded yet.
                        </td>
                      </tr>
                    ) : (
                      data.recentAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleString("en-GB")}
                          </td>
                          <td className="py-2.5 px-3">
                            {log.userName}{" "}
                            <span className="text-muted-foreground">({log.role})</span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                            {log.action}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">{log.entity}</td>
                          <td className="py-2.5 px-4 text-muted-foreground">{log.reason || log.source}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Dialogs */}
      <AlertDialog open={deactivateOpen} onOpenChange={setDeactivateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-700">
              <Ban className="size-5" />
              Deactivate {biz?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-2 text-sm">
              <p>All users of <strong>{biz?.name}</strong> will be immediately logged out and blocked from accessing their dashboard.</p>
              <p className="text-xs text-muted-foreground">All locations, employees, rotas, attendance, payroll, and billing records remain safely preserved and can be restored by reactivating later.</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading}
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={async (e) => {
                e.preventDefault()
                const ok = await runAction(`/api/super-admin/businesses/${businessId}/deactivate`, {})
                if (ok) setDeactivateOpen(false)
              }}
            >
              {actionLoading ? "Deactivating…" : "Confirm Deactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={reactivateOpen} onOpenChange={setReactivateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-emerald-700">
              <RotateCcw className="size-5" />
              Reactivate {biz?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              This will restore full access for authorized users of <strong>{biz?.name}</strong> with all existing data preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={async (e) => {
                e.preventDefault()
                const ok = await runAction(`/api/super-admin/businesses/${businessId}/reactivate`, {})
                if (ok) setReactivateOpen(false)
              }}
            >
              {actionLoading ? "Reactivating…" : "Confirm Reactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="size-5" />
              Archive (Soft-Delete) {biz?.name}
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-3 text-sm">
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 text-xs text-rose-900 dark:text-rose-200">
                Archiving immediately revokes all access for <strong>{biz?.name}</strong>. Billing, payroll, attendance, and audit records are safely preserved.
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">
                  Type <strong className="font-mono">{biz?.name}</strong> to confirm:
                </p>
                <Input
                  value={archiveConfirmText}
                  onChange={(e) => setArchiveConfirmText(e.target.value)}
                  placeholder={biz?.name || ""}
                  autoFocus
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading || archiveConfirmText.trim() !== biz?.name}
              className="bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
              onClick={async (e) => {
                e.preventDefault()
                const ok = await runAction(`/api/super-admin/businesses/${businessId}/archive`, {
                  confirmationName: archiveConfirmText.trim(),
                })
                if (ok) {
                  setArchiveOpen(false)
                  setArchiveConfirmText("")
                }
              }}
            >
              {actionLoading ? "Archiving…" : "Archive Business"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SuperAdminShell>
  )
}
