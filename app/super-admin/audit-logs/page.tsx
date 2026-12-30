"use client"

import * as React from "react"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { RefreshCw, Search, ScrollText } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"

interface AuditLogRow {
  id: string
  timestamp: string
  userName: string
  role: string
  businessId: string | null
  businessName: string
  entity: string
  action: string
  reason: string | null
  source: string
}

export default function SuperAdminAuditLogsPage() {
  const [logs, setLogs] = React.useState<AuditLogRow[]>([])
  const [businesses, setBusinesses] = React.useState<Array<{ id: string; name: string }>>([])
  const [search, setSearch] = React.useState("")
  const [businessId, setBusinessId] = React.useState("all")
  const [actionFilter, setActionFilter] = React.useState("all")
  const [loading, setLoading] = React.useState(true)

  const loadLogs = React.useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams()
      if (businessId !== "all") qs.set("businessId", businessId)
      if (actionFilter !== "all") qs.set("action", actionFilter)
      if (search.trim()) qs.set("search", search.trim())
      const res = await fetch(apiUrl(`/api/super-admin/audit-logs?${qs.toString()}`))
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) {
        setLogs(json.logs)
        setBusinesses(json.businesses || [])
      } else {
        toast.error(json?.message || "Failed to load audit logs.")
      }
    } catch {
      toast.error("Unable to load audit logs.")
    } finally {
      setLoading(false)
    }
  }, [businessId, actionFilter, search])

  React.useEffect(() => {
    loadLogs()
  }, [loadLogs])

  return (
    <SuperAdminShell
      title="Audit Logs"
      subtitle="Platform-wide security, authentication, and Super Admin action history."
      actions={
        <Button variant="outline" size="sm" onClick={loadLogs} disabled={loading} className="gap-1.5">
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              placeholder="Search actor, action, entity, or reason…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-white dark:bg-slate-900"
            />
          </div>

          <select
            value={businessId}
            onChange={(e) => setBusinessId(e.target.value)}
            className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-3 text-sm"
            aria-label="Filter by business"
          >
            <option value="all">All Businesses</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-3 text-sm"
            aria-label="Filter by action"
          >
            <option value="all">All Actions</option>
            <option value="BUSINESS_CREATED">BUSINESS_CREATED</option>
            <option value="BUSINESS_DEACTIVATED">BUSINESS_DEACTIVATED</option>
            <option value="BUSINESS_REACTIVATED">BUSINESS_REACTIVATED</option>
            <option value="BUSINESS_ARCHIVED">BUSINESS_ARCHIVED</option>
            <option value="LOGIN_SUCCESS">LOGIN_SUCCESS</option>
            <option value="LOGIN_FAILED">LOGIN_FAILED</option>
            <option value="SUBSCRIPTION_ACTIVATED">SUBSCRIPTION_ACTIVATED</option>
          </select>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-slate-50/80 dark:bg-slate-900/60 text-left font-semibold text-muted-foreground">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-3">Business</th>
                    <th className="py-3 px-3">Actor</th>
                    <th className="py-3 px-3">Action</th>
                    <th className="py-3 px-3">Entity</th>
                    <th className="py-3 px-4">Reason / Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        Loading audit logs…
                      </td>
                    </tr>
                  ) : logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        <ScrollText className="size-7 mx-auto mb-2 opacity-30" />
                        No audit logs found.
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString("en-GB")}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-foreground">{log.businessName}</td>
                        <td className="py-2.5 px-3">
                          {log.userName}{" "}
                          <span className="text-muted-foreground">({log.role})</span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground">{log.entity}</td>
                        <td className="py-2.5 px-4 text-muted-foreground">
                          {log.reason || log.source}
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
