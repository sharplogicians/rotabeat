"use client"

import * as React from "react"
import { apiUrl } from "@/lib/api"
import { toast } from "sonner"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SuperAdminShell } from "@/components/super-admin/super-admin-shell"
import {
  BusinessesTable,
  type SuperAdminBusinessRow,
} from "@/components/super-admin/businesses-table"

export default function SuperAdminBusinessesPage() {
  const [businesses, setBusinesses] = React.useState<SuperAdminBusinessRow[]>([])
  const [loading, setLoading] = React.useState(true)

  const loadBusinesses = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(apiUrl("/api/super-admin/businesses"))
      const data = await res.json().catch(() => null)
      if (res.ok && data?.success) {
        setBusinesses(data.businesses)
      } else {
        toast.error(data?.message || "Failed to load businesses.")
      }
    } catch {
      toast.error("Unable to connect to server.")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    loadBusinesses()
  }, [loadBusinesses])

  return (
    <SuperAdminShell
      title="Businesses"
      subtitle="Search, inspect, deactivate, reactivate, or archive any registered business."
      actions={
        <Button variant="outline" size="sm" onClick={loadBusinesses} disabled={loading} className="gap-1.5">
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      <BusinessesTable businesses={businesses} onChanged={loadBusinesses} loading={loading} />
    </SuperAdminShell>
  )
}
