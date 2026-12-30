"use client"

import * as React from "react"
import Link from "next/link"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import {
  Search,
  Eye,
  Ban,
  RotateCcw,
  Archive,
  Building2,
  MapPin,
  Users,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
import {
  BusinessStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/super-admin/business-status-badge"

export interface SuperAdminBusinessRow {
  id: string
  name: string
  slug: string
  status: string
  ownerName: string
  ownerEmail: string
  ownerVerified: boolean
  totalLocations: number
  totalEmployees: number
  activeEmployees: number
  subscriptionStatus: string
  createdAt: string
}

export function BusinessesTable({
  businesses,
  onChanged,
  loading = false,
}: {
  businesses: SuperAdminBusinessRow[]
  onChanged: () => void
  loading?: boolean
}) {
  const [search, setSearch] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState("all")

  // Action dialogs
  const [deactivateTarget, setDeactivateTarget] = React.useState<SuperAdminBusinessRow | null>(null)
  const [reactivateTarget, setReactivateTarget] = React.useState<SuperAdminBusinessRow | null>(null)
  const [archiveTarget, setArchiveTarget] = React.useState<SuperAdminBusinessRow | null>(null)
  const [archiveConfirmText, setArchiveConfirmText] = React.useState("")
  const [actionLoading, setActionLoading] = React.useState(false)

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return businesses.filter((b) => {
      const matchesStatus = statusFilter === "all" || b.status === statusFilter
      const matchesQuery =
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.slug.toLowerCase().includes(q) ||
        b.ownerName.toLowerCase().includes(q) ||
        b.ownerEmail.toLowerCase().includes(q)
      return matchesStatus && matchesQuery
    })
  }, [businesses, search, statusFilter])

  async function runAction(url: string, body: Record<string, any>) {
    setActionLoading(true)
    try {
      const res = await fetch(apiUrl(url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        toast.error(data?.message || "Action failed.")
        return false
      }
      toast.success(data.message || "Action completed.")
      onChanged()
      return true
    } catch {
      toast.error("Unable to reach server. Please try again.")
      return false
    } finally {
      setActionLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Search & Status Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            placeholder="Search by business name, slug, owner name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-white dark:bg-slate-900"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label="Filter by business status"
        >
          <option value="all">All Statuses ({businesses.length})</option>
          <option value="active">Active</option>
          <option value="trial">Trial</option>
          <option value="pending_verification">Pending Verification</option>
          <option value="past_due">Past Due</option>
          <option value="suspended">Deactivated</option>
          <option value="cancelled">Archived</option>
        </select>
      </div>

      {/* Table */}
      <Card className="overflow-hidden border-slate-200/80 dark:border-slate-800 shadow-xs">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50/80 dark:bg-slate-900/60 text-left text-xs font-semibold text-muted-foreground">
                  <th className="py-3 px-4">Business Name</th>
                  <th className="py-3 px-3">Slug / ID</th>
                  <th className="py-3 px-3">Owner</th>
                  <th className="py-3 px-3 text-center">Locations</th>
                  <th className="py-3 px-3 text-center">Employees</th>
                  <th className="py-3 px-3">Billing</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Registered</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-sm text-muted-foreground">
                      Loading registered businesses…
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-sm text-muted-foreground">
                      <Building2 className="size-8 mx-auto mb-2 opacity-30" />
                      No businesses match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((b) => (
                    <tr
                      key={b.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <Link
                          href={`/super-admin/businesses/${b.id}`}
                          className="font-semibold text-foreground hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                        >
                          {b.name}
                        </Link>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-mono text-xs text-muted-foreground bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                          {b.slug}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground text-xs flex items-center gap-1">
                            {b.ownerName}
                            {b.ownerVerified && (
                              <span title="Email verified">
                                <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                            {b.ownerEmail}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          <MapPin className="size-3 text-muted-foreground" />
                          {b.totalLocations}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          <Users className="size-3 text-muted-foreground" />
                          {b.totalEmployees}
                          <span className="text-[10px] text-muted-foreground">({b.activeEmployees} active)</span>
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <SubscriptionStatusBadge status={b.subscriptionStatus} />
                      </td>
                      <td className="py-3 px-3">
                        <BusinessStatusBadge status={b.status} />
                      </td>
                      <td className="py-3 px-3 text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(b.createdAt).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link href={`/super-admin/businesses/${b.id}`}>
                            <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1">
                              <Eye className="size-3.5" />
                              View
                            </Button>
                          </Link>

                          {b.status === "suspended" || b.status === "cancelled" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              onClick={() => setReactivateTarget(b)}
                            >
                              <RotateCcw className="size-3.5" />
                              Reactivate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1 text-amber-700 border-amber-200 hover:bg-amber-50"
                              onClick={() => setDeactivateTarget(b)}
                            >
                              <Ban className="size-3.5" />
                              Deactivate
                            </Button>
                          )}

                          {b.status !== "cancelled" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1 text-rose-700 border-rose-200 hover:bg-rose-50"
                              onClick={() => {
                                setArchiveConfirmText("")
                                setArchiveTarget(b)
                              }}
                              title="Archive (Safe Soft-Delete)"
                            >
                              <Archive className="size-3.5" />
                              Archive
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Deactivate Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-700">
              <Ban className="size-5" />
              Deactivate {deactivateTarget?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-2 text-sm">
              <p>
                Are you sure you want to deactivate <strong>{deactivateTarget?.name}</strong>{" "}
                (<span className="font-mono text-xs">{deactivateTarget?.slug}</span>)?
              </p>
              <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
                <li>All users of this business are logged out immediately and blocked from signing in.</li>
                <li>All locations, employees, shifts, attendance, payroll exports, and billing history are <strong>preserved safely</strong>.</li>
                <li>No other registered business is affected.</li>
                <li>You can reactivate this business at any time to restore full access.</li>
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading}
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={async (e) => {
                e.preventDefault()
                if (!deactivateTarget) return
                const ok = await runAction(
                  `/api/super-admin/businesses/${deactivateTarget.id}/deactivate`,
                  {}
                )
                if (ok) setDeactivateTarget(null)
              }}
            >
              {actionLoading ? "Deactivating…" : "Confirm Deactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reactivate Confirmation Dialog */}
      <AlertDialog
        open={Boolean(reactivateTarget)}
        onOpenChange={(open) => !open && setReactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-emerald-700">
              <RotateCcw className="size-5" />
              Reactivate {reactivateTarget?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-2 text-sm">
              <p>
                This will restore access for <strong>{reactivateTarget?.name}</strong>{" "}
                (<span className="font-mono text-xs">{reactivateTarget?.slug}</span>).
              </p>
              <p className="text-xs text-muted-foreground">
                Authorized owners, managers, and staff will be able to log in again with all existing locations, rotas, attendance, and billing records intact.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={async (e) => {
                e.preventDefault()
                if (!reactivateTarget) return
                const ok = await runAction(
                  `/api/super-admin/businesses/${reactivateTarget.id}/reactivate`,
                  {}
                )
                if (ok) setReactivateTarget(null)
              }}
            >
              {actionLoading ? "Reactivating…" : "Confirm Reactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Archive (Soft-Delete) Strong Confirmation Dialog */}
      <AlertDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveTarget(null)
            setArchiveConfirmText("")
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="size-5" />
              Archive (Soft-Delete) {archiveTarget?.name}
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-3 text-sm">
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 text-xs text-rose-900 dark:text-rose-200">
                Archiving immediately revokes all access for <strong>{archiveTarget?.name}</strong>{" "}
                (<span className="font-mono">{archiveTarget?.slug}</span>). All financial, subscription, payroll, attendance, and audit records are safely preserved for UK compliance.
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">
                  Type <strong className="font-mono">{archiveTarget?.name}</strong> to confirm:
                </p>
                <Input
                  value={archiveConfirmText}
                  onChange={(e) => setArchiveConfirmText(e.target.value)}
                  placeholder={archiveTarget?.name || ""}
                  autoFocus
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionLoading || archiveConfirmText.trim() !== archiveTarget?.name}
              className="bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
              onClick={async (e) => {
                e.preventDefault()
                if (!archiveTarget) return
                const ok = await runAction(
                  `/api/super-admin/businesses/${archiveTarget.id}/archive`,
                  { confirmationName: archiveConfirmText.trim() }
                )
                if (ok) {
                  setArchiveTarget(null)
                  setArchiveConfirmText("")
                }
              }}
            >
              {actionLoading ? "Archiving…" : "Archive Business"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
