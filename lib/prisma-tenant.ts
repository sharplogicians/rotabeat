import { prisma } from "@/lib/prisma"

/**
 * Models in Prisma that are logically partitioned by `businessId`.
 * Every query/mutation run through `getTenantPrisma(businessId)` is
 * automatically scoped to this tenant.
 */
export const TENANT_SCOPED_MODELS = new Set<string>([
  "User",
  "Location",
  "KioskDevice",
  "Employee",
  "Shift",
  "Rota",
  "AttendanceRecord",
  "AttendanceAudit",
  "ClockEvent",
  "WeeklyApproval",
  "PayrollExport",
  "AuditEvent",
  "OrgSettings",
  "PayrollAdjustment",
  "EmployeeWarning",
  "AppNotification",
  "NotificationAuditLog",
  "Subscription",
  "UsageSnapshot",
  "OnboardingProgress",
])

/**
 * Returns a tenant-scoped Prisma client using Prisma Client Extensions.
 *
 * Defense-in-depth guarantees:
 * - Reads (findMany, findFirst, count, aggregate, groupBy) always filter by `businessId`.
 * - Single-record reads (findUnique / findUniqueOrThrow) verify the returned row matches `businessId`
 *   and return null / throw if a caller probes another tenant's ID.
 * - Creates (create, createMany) forcibly stamp `businessId`, overriding any client-supplied value.
 * - Updates / Deletes (updateMany, deleteMany, update, delete) enforce `businessId` in `where`.
 */
export function getTenantPrisma(businessId: string) {
  if (!businessId || typeof businessId !== "string" || !businessId.trim()) {
    throw new Error("getTenantPrisma requires a non-empty businessId.")
  }

  const scopedBusinessId = businessId.trim()

  return prisma.$extends({
    name: `tenant-scope:${scopedBusinessId}`,
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_SCOPED_MODELS.has(model)) {
            return query(args)
          }

          const mutableArgs: any = args ? { ...args } : {}

          switch (operation) {
            case "findMany":
            case "findFirst":
            case "findFirstOrThrow":
            case "count":
            case "aggregate":
            case "groupBy":
            case "updateMany":
            case "deleteMany": {
              mutableArgs.where = {
                ...(mutableArgs.where ?? {}),
                businessId: scopedBusinessId,
              }
              return query(mutableArgs)
            }

            case "findUnique":
            case "findUniqueOrThrow": {
              const callerSelected = mutableArgs.select && typeof mutableArgs.select === "object"
              const addedBusinessId = Boolean(callerSelected && !mutableArgs.select.businessId)
              if (addedBusinessId) {
                mutableArgs.select = { ...mutableArgs.select, businessId: true }
              }
              const result: any = await query(mutableArgs)
              if (result && result.businessId !== scopedBusinessId) {
                if (operation === "findUniqueOrThrow") {
                  throw new Error(`${model} not found in tenant scope.`)
                }
                return null
              }
              if (result && addedBusinessId) {
                const { businessId: _omit, ...rest } = result
                return rest
              }
              return result
            }

            case "create": {
              mutableArgs.data = {
                ...(mutableArgs.data ?? {}),
                businessId: scopedBusinessId,
              }
              return query(mutableArgs)
            }

            case "createMany": {
              if (Array.isArray(mutableArgs.data)) {
                mutableArgs.data = mutableArgs.data.map((row: any) => ({
                  ...row,
                  businessId: scopedBusinessId,
                }))
              } else if (mutableArgs.data) {
                mutableArgs.data = {
                  ...mutableArgs.data,
                  businessId: scopedBusinessId,
                }
              }
              return query(mutableArgs)
            }

            case "upsert": {
              mutableArgs.create = {
                ...(mutableArgs.create ?? {}),
                businessId: scopedBusinessId,
              }
              mutableArgs.update = {
                ...(mutableArgs.update ?? {}),
                businessId: scopedBusinessId,
              }
              return query(mutableArgs)
            }

            case "update":
            case "delete": {
              mutableArgs.where = {
                ...(mutableArgs.where ?? {}),
                businessId: scopedBusinessId,
              }
              return query(mutableArgs)
            }

            default:
              return (query as (a: any) => any)(mutableArgs)
          }
        },
      },
    },
  })
}

export type TenantPrismaClient = ReturnType<typeof getTenantPrisma>
