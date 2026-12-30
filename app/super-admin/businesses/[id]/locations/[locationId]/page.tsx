"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { ArrowLeft, MapPin, Users, Phone, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"

interface LocationDetailsResponse {
  business: { id: string; name: string; slug: string; status: string }
  location: {
    id: string
    name: string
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
  }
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
  }>
}

export default function SuperAdminLocationDetailsPage() {
  const params = useParams<{ id: string; locationId: string }>()
  const businessId = params?.id
  const locationId = params?.locationId

  const [data, setData] = React.useState<LocationDetailsResponse | null>(null)
  const [loading, setLoading] = React.useState(true)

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

  const loc = data?.location
  const biz = data?.business

  return (
    <SuperAdminShell
      title={loc ? loc.name : "Location Details"}
      subtitle={
        biz && loc
          ? `${biz.name} (${biz.slug}) · Read-only employee overview`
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-violet-500" />
                  Address
                </CardDescription>
                <CardTitle className="text-sm font-semibold">
                  {[loc.address, loc.town, loc.postalCode].filter(Boolean).join(", ") || "—"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                {loc.phone && (
                  <p className="flex items-center gap-1">
                    <Phone className="size-3" /> {loc.phone}
                  </p>
                )}
                <p className="flex items-center gap-1">
                  <Clock className="size-3" /> {loc.timeZone}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium">Total Employees</CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading">{loc.totalEmployees}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Assigned to {loc.name}</CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium">Active Employees</CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading text-emerald-600">
                  {loc.activeEmployees}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Counted for billing</CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs font-medium">Inactive / Left</CardDescription>
                <CardTitle className="text-2xl font-extrabold font-heading text-slate-600">
                  {loc.inactiveEmployees + loc.leftEmployees}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {loc.inactiveEmployees} inactive · {loc.leftEmployees} left
              </CardContent>
            </Card>
          </div>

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
                      <th className="py-3 px-3">Start Date</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.employees.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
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
        </div>
      )}
    </SuperAdminShell>
  )
}
