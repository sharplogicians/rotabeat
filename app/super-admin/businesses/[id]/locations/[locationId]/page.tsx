"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import {
  ArrowLeft,
  MapPin,
  Users,
  Phone,
  Clock,
  Copy,
  Check,
  UserCog,
  Smartphone,
  ScanFace,
  KeyRound,
  ScrollText,
  CalendarRange,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"

interface LocationDetailsResponse {
  business: { id: string; name: string; slug: string; status: string }
  location: {
    id: string
    name: string
    code: string | null
    nextEmployeeSeq: number
    nextEmployeePreview: string | null
    town: string
    address: string
    city: string | null
    postalCode: string | null
    phone: string | null
    status: string
    timeZone: string
    totalEmployees: number
    activeEmployees: number
    inactiveEmployees: number
    leftEmployees: number
    manager: {
      id: string
      name: string
      email: string
      status: string
      verified: boolean
    } | null
    operations: {
      totalShifts: number
      publishedRotas: number
      latestPublishedWeek: string | null
      attendanceRecords: number
      activeDevices: number
      totalDevices: number
    }
  }
  devices: Array<{
    id: string
    name: string
    status: string
    registeredAt: string
    lastActiveAt: string | null
  }>
  employees: Array<{
    id: string
    employeeNumber: string
    firstName: string
    lastName: string
    email: string
    phone: string
    jobTitle: string
    payType: string
    startDate: string
    status: string
    leavingDate: string | null
    pinSet: boolean
    faceEnrolled: boolean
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

export default function SuperAdminLocationDetailsPage() {
  const params = useParams<{ id: string; locationId: string }>()
  const businessId = params?.id
  const locationId = params?.locationId

  const [data, setData] = React.useState<LocationDetailsResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [copiedId, setCopiedId] = React.useState(false)

  React.useEffect(() => {
    if (!businessId || !locationId) return
    let active = true
    async function load() {
      setLoading(true)
      try {
        const res = await fetch(
          apiUrl(`/api/super-admin/businesses/${businessId}/locations/${locationId}`)
        )
        const json = await res.json().catch(() => null)
        if (active && res.ok && json?.success) {
          setData(json)
        } else if (active) {
          toast.error(json?.message || "Failed to load location details.")
        }
      } catch {
        if (active) toast.error("Unable to load location details.")
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [businessId, locationId])

  async function handleCopyLocationId(idToCopy: string) {
    try {
      await navigator.clipboard.writeText(idToCopy)
      setCopiedId(true)
      toast.success("Location ID copied to clipboard")
      setTimeout(() => setCopiedId(false), 1800)
    } catch {
      toast.error("Could not copy Location ID")
    }
  }

  const loc = data?.location
  const biz = data?.business

  return (
    <SuperAdminShell
      title={loc ? (loc.code ? `${loc.name} (${loc.code})` : loc.name) : "Location Details"}
      subtitle={
        biz && loc
          ? `${biz.name} (${biz.slug}) · Read-only location, device & employee overview`
          : "Loading location information…"
      }
      actions={
        <Link href={`/super-admin/businesses/${businessId}`}>
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="size-4" />
            Back to {biz?.name || "Business"}
          </Button>
        </Link>
      }
    >
      {loading && !data ? (
        <div className="py-16 text-center text-sm text-muted-foreground">Loading location details…</div>
      ) : !loc || !biz ? (
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <MapPin className="size-10 mx-auto text-muted-foreground opacity-40" />
            <p className="text-sm font-semibold">Location not found for this business.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Top Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-violet-500" />
                    Location &amp; Address
                  </span>
                  {loc.code && (
                    <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                      {loc.code}
                    </Badge>
                  )}
                </CardDescription>
                <CardTitle className="text-sm font-semibold">
                  {[loc.address, loc.town, loc.postalCode].filter(Boolean).join(", ") || "—"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                {loc.phone && (
                  <p className="flex items-center gap-1">
                    <Phone className="size-3" /> {loc.phone}
                  </p>
                )}
                <p className="flex items-center gap-1">
                  <Clock className="size-3" /> {loc.timeZone}
                  {loc.nextEmployeePreview && (
                    <span> · Next ID: <code className="font-mono text-foreground">{loc.nextEmployeePreview}</code></span>
                  )}
                </p>
                <div className="flex items-center gap-1.5 pt-1">
                  <code className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded truncate max-w-[170px]" title={loc.id}>
                    {loc.id}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    onClick={() => handleCopyLocationId(loc.id)}
                    title="Copy locationId"
                  >
                    {copiedId ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <UserCog className="size-3.5 text-indigo-500" />
                  Assigned Site Manager
                </CardDescription>
                <CardTitle className="text-sm font-semibold">
                  {loc.manager ? loc.manager.name : "Unassigned"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                {loc.manager ? (
                  <>
                    <p className="truncate">{loc.manager.email}</p>
                    <p className="capitalize">
                      Status: <span className="font-medium text-foreground">{loc.manager.status}</span>
                    </p>
                  </>
                ) : (
                  <p>No Site Manager assigned to this branch yet.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium">Employees</CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading">
                  <span className="text-emerald-600">{loc.activeEmployees}</span>
                  <span className="text-sm font-normal text-muted-foreground"> / {loc.totalEmployees}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {loc.activeEmployees} active · {loc.inactiveEmployees} inactive · {loc.leftEmployees} left
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <CalendarRange className="size-3.5 text-amber-500" />
                  Branch Operations
                </CardDescription>
                <CardTitle className="text-sm font-semibold">
                  {loc.operations.publishedRotas} Published {loc.operations.publishedRotas === 1 ? "Rota" : "Rotas"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                <p>
                  {loc.operations.totalShifts} shifts · {loc.operations.attendanceRecords} attendance logs
                </p>
                <p>
                  {loc.operations.activeDevices} active paired {loc.operations.activeDevices === 1 ? "device" : "devices"}
                  {loc.operations.latestPublishedWeek ? ` · Latest week ${loc.operations.latestPublishedWeek}` : ""}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Paired Mobile Devices (Read-Only) */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Smartphone className="size-4 text-indigo-500" />
                Paired Mobile App Devices ({data.devices.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Mobile devices paired to {loc.name} via Site Manager setup.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-y bg-slate-50/80 dark:bg-slate-900/60 text-left font-semibold text-muted-foreground">
                      <th className="py-2.5 px-4">Device Name</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Paired On</th>
                      <th className="py-2.5 px-4">Last Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.devices.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-7 text-center text-muted-foreground">
                          No mobile devices have been paired to this location yet.
                        </td>
                      </tr>
                    ) : (
                      data.devices.map((dev) => (
                        <tr key={dev.id}>
                          <td className="py-2.5 px-4 font-medium text-foreground">{dev.name}</td>
                          <td className="py-2.5 px-3">
                            <Badge
                              variant="outline"
                              className={
                                dev.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                  : "bg-slate-100 text-slate-600 border-slate-300 text-[10px]"
                              }
                            >
                              {dev.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {new Date(dev.registeredAt).toLocaleString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-2.5 px-4 text-muted-foreground">
                            {dev.lastActiveAt
                              ? new Date(dev.lastActiveAt).toLocaleString("en-GB", {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Never"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Employee Directory */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="size-4 text-indigo-500" />
                Employees at {loc.name}
              </CardTitle>
              <CardDescription className="text-xs">
                Read-only employee directory. Sensitive credentials (PINs and biometric vectors) are never exposed.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y bg-slate-50/80 dark:bg-slate-900/60 text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-3">ID</th>
                      <th className="py-3 px-3">Job Title</th>
                      <th className="py-3 px-3">Email</th>
                      <th className="py-3 px-3">Pay Type</th>
                      <th className="py-3 px-3 text-center">Face / PIN</th>
                      <th className="py-3 px-3">Start Date</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.employees.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                          No employees have been assigned to this location yet.
                        </td>
                      </tr>
                    ) : (
                      data.employees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="py-3 px-4 font-semibold text-foreground">
                            {emp.firstName} {emp.lastName}
                          </td>
                          <td className="py-3 px-3 font-mono text-xs text-muted-foreground">
                            {emp.employeeNumber}
                          </td>
                          <td className="py-3 px-3 text-xs">{emp.jobTitle}</td>
                          <td className="py-3 px-3 text-xs text-muted-foreground">{emp.email}</td>
                          <td className="py-3 px-3 text-xs capitalize">{emp.payType}</td>
                          <td className="py-3 px-3 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={
                                  emp.faceEnrolled
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0 gap-1"
                                    : "text-muted-foreground text-[10px] px-1.5 py-0 gap-1 opacity-60"
                                }
                                title={emp.faceEnrolled ? "Face embedding enrolled" : "No face embedding"}
                              >
                                <ScanFace className="size-3" />
                                {emp.faceEnrolled ? "Face" : "No Face"}
                              </Badge>
                              <Badge
                                variant="outline"
                                className={
                                  emp.pinSet
                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px] px-1.5 py-0 gap-1"
                                    : "text-muted-foreground text-[10px] px-1.5 py-0 gap-1 opacity-60"
                                }
                                title={emp.pinSet ? "PIN configured" : "PIN not set"}
                              >
                                <KeyRound className="size-3" />
                                {emp.pinSet ? "PIN" : "No PIN"}
                              </Badge>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs text-muted-foreground">{emp.startDate}</td>
                          <td className="py-3 px-4">
                            <Badge
                              variant="outline"
                              className={
                                emp.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]"
                                  : emp.status === "inactive"
                                    ? "bg-amber-50 text-amber-800 border-amber-200 text-[11px]"
                                    : "bg-slate-100 text-slate-600 border-slate-300 text-[11px]"
                              }
                            >
                              {emp.status}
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

          {/* Recent Location Audit Logs */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ScrollText className="size-4 text-indigo-500" />
                Recent Location Audit Activity
              </CardTitle>
              <CardDescription className="text-xs">
                Latest device pairing, blocked wrong-location logins, and operational events at {loc.name}.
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
                        <td colSpan={5} className="py-7 text-center text-muted-foreground">
                          No audit events recorded for this location yet.
                        </td>
                      </tr>
                    ) : (
                      data.recentAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-2.5 px-3 font-medium">{log.userName}</td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">{log.action}</td>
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
    </SuperAdminShell>
  )
}
