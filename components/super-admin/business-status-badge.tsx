import { Badge } from "@/components/ui/badge"

const BUSINESS_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  active: {
    label: "Active",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900",
  },
  trial: {
    label: "Trial",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-900",
  },
  pending_verification: {
    label: "Pending Email",
    className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900",
  },
  past_due: {
    label: "Past Due",
    className: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900",
  },
  suspended: {
    label: "Deactivated",
    className: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900",
  },
  cancelled: {
    label: "Archived",
    className: "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
}

export function BusinessStatusBadge({ status }: { status: string }) {
  const meta = BUSINESS_STATUS_STYLES[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-700 border-slate-200",
  }
  return (
    <Badge variant="outline" className={`font-medium text-[11px] whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </Badge>
  )
}

export function SubscriptionStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    active: { label: "Active", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    trial: { label: "Trial", className: "bg-indigo-50 text-indigo-700 border-indigo-200" },
    past_due: { label: "Past Due", className: "bg-amber-50 text-amber-800 border-amber-200" },
    suspended: { label: "Suspended", className: "bg-rose-50 text-rose-700 border-rose-200" },
    cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-700 border-slate-300" },
  }
  const meta = map[status] ?? { label: status, className: "bg-slate-100 text-slate-700 border-slate-200" }
  return (
    <Badge variant="outline" className={`font-medium text-[11px] whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </Badge>
  )
}
