"use client"

import * as React from "react"
 import { apiUrl } from '@/lib/api';
import { toast } from "sonner"
import { AdminShell } from "@/components/shell/admin-shell"
import { useAppStore } from "@/lib/store"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { SiteFormSheet } from "@/components/sites/site-form-sheet"
import { Building2, MapPin, Pencil, Plus, Trash2, Smartphone, ShieldOff } from "lucide-react"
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
import type { Site } from "@/lib/types"

interface PairedDeviceItem {
  id: string
  locationId: string
  name: string
  status: string
  registeredAt: string
  lastActiveAt: string | null
}

function formatDeviceTime(iso: string | null): string {
  if (!iso) return "Never used"
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })
  } catch {
    return iso
  }
}

export default function SitesPage() {
  const { state, dispatch } = useAppStore()

  const [siteSheetOpen, setSiteSheetOpen] = React.useState(false)
  const [editingSite, setEditingSite] = React.useState<Site | undefined>(undefined)
  const [siteToDelete, setSiteToDelete] = React.useState<Site | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [devices, setDevices] = React.useState<PairedDeviceItem[]>([])
  const [deviceToRevoke, setDeviceToRevoke] = React.useState<(PairedDeviceItem & { siteName: string }) | null>(null)
  const [revokingDevice, setRevokingDevice] = React.useState(false)

  const isOwner = state.role === "business_owner" || state.role === "head_office"

  const loadDevices = React.useCallback(async () => {
    if (!state.sessionReady || !isOwner) return
    try {
      const res = await fetch(apiUrl("/api/device/list"), { cache: "no-store" })
      if (!res.ok) return
      const data = await res.json().catch(() => null)
      if (data?.success && Array.isArray(data.devices)) {
        setDevices(data.devices)
      }
    } catch {}
  }, [state.sessionReady, isOwner])

  React.useEffect(() => {
    loadDevices()
  }, [loadDevices])

  async function handleRevokeDevice(device: PairedDeviceItem & { siteName: string }) {
    setRevokingDevice(true)
    try {
      const res = await fetch(apiUrl("/api/device/revoke"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: device.id }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        toast.error(data?.message || "Failed to revoke device.")
        return
      }
      setDevices((prev) =>
        prev.map((d) => (d.id === device.id ? { ...d, status: "revoked" } : d))
      )
      toast.success(data.message || `Revoked ${device.name}`)
      setDeviceToRevoke(null)
    } catch {
      toast.error("Network error while revoking device.")
    } finally {
      setRevokingDevice(false)
    }
  }

  async function handleDeleteSite(site: Site) {
    setDeleting(true)
    try {
      const res = await fetch(apiUrl(`/api/locations?id=${site.id}`), {
        method: "DELETE",
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete location.")
        setDeleting(false)
        return
      }
      dispatch({ type: "DELETE_SITE", siteId: site.id })
      toast.success(data.message || `Deleted ${site.name} and all associated data.`)
      setSiteToDelete(null)
    } catch {
      toast.error("Network error while deleting location.")
    } finally {
      setDeleting(false)
    }
  }

  if (!isOwner) {
    return (
      <AdminShell crumbs={[{ label: "Locations" }]}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 />
            </EmptyMedia>
            <EmptyTitle>Business Owner access required</EmptyTitle>
            <EmptyDescription>Only Business Owners and admin users can manage locations.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </AdminShell>
    )
  }

  async function handleToggleStatus(site: Site) {
    const updatedStatus = site.status === "active" ? "inactive" : "active"
    try {
      const res = await fetch(apiUrl("/api/locations"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: site.id, status: updatedStatus }),
      })
      const data = await res.json()
      if (data.success) {
        dispatch({ type: "UPDATE_SITE", site: { ...site, status: updatedStatus } })
        toast.success(`${site.name} marked as ${updatedStatus}`)
      } else {
        toast.error(data.message || "Failed to update location status.")
      }
    } catch {
      toast.error("Failed to update status.")
    }
  }

  return (
    <AdminShell crumbs={[{ label: "Manage Locations" }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">Manage Locations</h1>
            <p className="text-sm text-muted-foreground">
              View, edit, activate, deactivate, and add business locations assigned to your account.
            </p>
          </div>
          <Button
            onClick={() => {
              setEditingSite(undefined)
              setSiteSheetOpen(true)
            }}
          >
            <Plus data-icon="inline-start" />
            Add new location
          </Button>
        </div>

        {state.sites.length === 0 ? (
          <Empty className="py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Building2 />
              </EmptyMedia>
              <EmptyTitle>No locations added yet</EmptyTitle>
              <EmptyDescription>
                Get started by adding your first business location. Once created, you will be able to add employees, build rotas, and track attendance.
              </EmptyDescription>
              <div className="pt-2">
                <Button
                  onClick={() => {
                    setEditingSite(undefined)
                    setSiteSheetOpen(true)
                  }}
                  className="gap-2"
                >
                  <Plus className="size-4" />
                  Add your first location
                </Button>
              </div>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {state.sites.map((site) => {
              return (
                <Card key={site.id} className="flex flex-col justify-between">
                  <CardHeader className="flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Building2 className="size-5" />
                        </div>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="font-heading text-base font-semibold">{site.name}</h2>
                            {site.code && (
                              <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0 tracking-wider">
                                {site.code}
                              </Badge>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">{site.town}</span>
                        </div>
                      </div>
                      <Badge variant={site.status === "active" ? "default" : "secondary"} className="font-normal">
                        {site.status === "active" ? "Active" : "Inactive"}
                      </Badge>
                    </div>

                    <div className="flex flex-col gap-1.5 text-sm text-muted-foreground pt-1">
                      <p className="flex items-center gap-1.5">
                        <MapPin className="size-3.5 shrink-0" />
                        {site.address}
                      </p>
                    </div>

                    {/* Paired Mobile Devices for this Location */}
                    {(() => {
                      const siteDevices = devices.filter((d) => d.locationId === site.id)
                      const activeCount = siteDevices.filter((d) => d.status === "active").length
                      return (
                        <div className="mt-2 rounded-lg border border-border/70 bg-muted/30 p-2.5 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-foreground flex items-center gap-1.5">
                              <Smartphone className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                              Paired App Devices
                            </span>
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                              {activeCount} active
                            </Badge>
                          </div>

                          {siteDevices.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground leading-snug">
                              No paired devices yet. A Site Manager pairs the app once on first launch.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {siteDevices.map((dev) => {
                                const isActiveDev = dev.status === "active"
                                return (
                                  <div
                                    key={dev.id}
                                    className="flex items-center justify-between gap-2 rounded-md bg-background/80 border border-border/60 px-2 py-1.5 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-medium truncate">{dev.name}</span>
                                        <span
                                          className={`inline-block size-1.5 rounded-full shrink-0 ${
                                            isActiveDev ? "bg-emerald-500" : "bg-slate-400"
                                          }`}
                                          title={isActiveDev ? "Active" : "Revoked"}
                                        />
                                      </div>
                                      <p className="text-[10px] text-muted-foreground">
                                        {isActiveDev ? `Last active: ${formatDeviceTime(dev.lastActiveAt)}` : "Revoked"}
                                      </p>
                                    </div>
                                    {isActiveDev && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
                                        onClick={() => setDeviceToRevoke({ ...dev, siteName: site.name })}
                                      >
                                        <ShieldOff className="size-3 mr-1" />
                                        Revoke
                                      </Button>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })()}
                  </CardHeader>

                  <CardContent className="pt-0 flex items-center gap-2 border-t border-border mt-3 pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setEditingSite(site)
                        setSiteSheetOpen(true)
                      }}
                    >
                      <Pencil data-icon="inline-start" />
                      Edit Location
                    </Button>
                    <Button
                      variant={site.status === "active" ? "ghost" : "secondary"}
                      size="sm"
                      onClick={() => handleToggleStatus(site)}
                    >
                      {site.status === "active" ? "Deactivate" : "Activate"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive shrink-0"
                      onClick={() => setSiteToDelete(site)}
                      title="Delete location"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <SiteFormSheet
        open={siteSheetOpen}
        onOpenChange={setSiteSheetOpen}
        site={editingSite}
      />

      <AlertDialog open={Boolean(siteToDelete)} onOpenChange={(open) => !open && setSiteToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="size-5" />
              Delete {siteToDelete?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription render={<div />} className="space-y-2">
              <p>
                Are you sure you want to delete <strong>{siteToDelete?.name}</strong>?
              </p>
              <p className="text-xs text-muted-foreground bg-destructive/10 text-destructive p-3 rounded-md border border-destructive/20">
                ⚠️ <strong>Warning:</strong> This action is permanent and cannot be undone. All data belonging to this location will be permanently deleted:
              </p>
              <ul className="text-xs list-disc pl-5 text-muted-foreground space-y-1">
                <li>All employees assigned to this location</li>
                <li>All scheduled shifts and published rotas</li>
                <li>All attendance records and clock events</li>
                <li>All weekly approvals and unresolved exceptions</li>
                <li>All linked device records</li>
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault()
                if (siteToDelete) handleDeleteSite(siteToDelete)
              }}
              disabled={deleting}
            >
              {deleting ? "Deleting location & all data…" : "Yes, delete everything"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={Boolean(deviceToRevoke)}
        onOpenChange={(open) => !open && !revokingDevice && setDeviceToRevoke(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <ShieldOff className="size-5" />
              Revoke {deviceToRevoke?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will immediately disconnect <strong>{deviceToRevoke?.name}</strong> from{" "}
              <strong>{deviceToRevoke?.siteName}</strong>. Employees will no longer be able to log in or clock in on this device until a Site Manager pairs it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokingDevice}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={revokingDevice}
              onClick={(e) => {
                e.preventDefault()
                if (deviceToRevoke) handleRevokeDevice(deviceToRevoke)
              }}
            >
              {revokingDevice ? "Revoking…" : "Yes, revoke device"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  )
}
