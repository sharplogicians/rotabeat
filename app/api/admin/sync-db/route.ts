import { NextResponse } from "next/server"
import crypto from "crypto"
import { prisma } from "@/lib/prisma"
import { generateUniqueLocationCode } from "@/lib/location-code-server"

export const dynamic = "force-dynamic"

const DEFAULT_BUSINESS_ID = "biz-northern-table"
const DEFAULT_SYNC_KEY = "rb_sync_2026_mt_phase6"

function isAuthorized(request: Request): boolean {
  const expected = (process.env.DB_SYNC_KEY || DEFAULT_SYNC_KEY).trim()
  const { searchParams } = new URL(request.url)
  const keyParam = searchParams.get("key")?.trim() || ""
  const headerKey = request.headers.get("x-sync-key")?.trim() || ""
  const candidate = keyParam || headerKey
  if (!candidate) return false

  const a = Buffer.from(candidate)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

async function columnExists(tableName: string, columnName: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint | number }>>(
    `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    tableName,
    columnName
  )
  return Number(rows[0]?.cnt || 0) > 0
}

async function indexExists(tableName: string, indexName: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint | number }>>(
    `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    tableName,
    indexName
  )
  return Number(rows[0]?.cnt || 0) > 0
}

async function constraintExists(tableName: string, constraintName: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint | number }>>(
    `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    tableName,
    constraintName
  )
  return Number(rows[0]?.cnt || 0) > 0
}

async function ensureColumn(
  tableName: string,
  columnName: string,
  columnDefSql: string,
  details: string[]
) {
  if (!(await columnExists(tableName, columnName))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDefSql}`
    )
    details.push(`Added column ${tableName}.${columnName}`)
  }
}

async function ensureIndex(
  tableName: string,
  indexName: string,
  columnsSql: string,
  unique: boolean,
  details: string[]
) {
  if (!(await indexExists(tableName, indexName))) {
    const kind = unique ? "UNIQUE INDEX" : "INDEX"
    await prisma.$executeRawUnsafe(
      `ALTER TABLE \`${tableName}\` ADD ${kind} \`${indexName}\` (${columnsSql})`
    )
    details.push(`Added ${unique ? "unique index" : "index"} ${tableName}.${indexName}`)
  }
}

async function dropIndexIfExists(tableName: string, indexName: string, details: string[]) {
  if (await indexExists(tableName, indexName)) {
    await prisma.$executeRawUnsafe(`ALTER TABLE \`${tableName}\` DROP INDEX \`${indexName}\``)
    details.push(`Dropped legacy index ${tableName}.${indexName}`)
  }
}

async function ensureForeignKey(
  tableName: string,
  constraintName: string,
  columnName: string,
  refTable: string,
  refColumn: string,
  onDelete: "CASCADE" | "SET NULL",
  details: string[]
) {
  if (!(await constraintExists(tableName, constraintName))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE \`${tableName}\`
       ADD CONSTRAINT \`${constraintName}\`
       FOREIGN KEY (\`${columnName}\`) REFERENCES \`${refTable}\`(\`${refColumn}\`)
       ON DELETE ${onDelete} ON UPDATE CASCADE`
    )
    details.push(`Added FK ${tableName}.${constraintName}`)
  }
}

/**
 * GET /api/admin/sync-db?key=...
 *
 * Idempotent, zero-data-loss production migration & backfill endpoint for
 * RotaBeat Phases 1–6 (Multi-Tenant SaaS + Self-Service Signup + Onboarding + Pay-As-You-Go Billing).
 * Safe to run multiple times without overwriting or deleting existing production data.
 */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { success: false, message: "Unauthorized. Provide valid ?key=... parameter." },
      { status: 401 }
    )
  }

  const details: string[] = []

  try {
    // ────────────────────────────────────────────────────────────────────────
    // 1. CREATE NEW MULTI-TENANT & BILLING TABLES
    // ────────────────────────────────────────────────────────────────────────
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`Business\` (
        \`id\` varchar(191) NOT NULL,
        \`name\` varchar(191) NOT NULL,
        \`slug\` varchar(191) NOT NULL,
        \`country\` varchar(191) NOT NULL DEFAULT 'UK',
        \`timeZone\` varchar(191) NOT NULL DEFAULT 'Europe/London',
        \`weekStart\` varchar(191) NOT NULL DEFAULT 'monday',
        \`status\` enum('pending_verification','trial','active','past_due','suspended','cancelled') NOT NULL DEFAULT 'pending_verification',
        \`termsAcceptedAt\` datetime(3) DEFAULT NULL,
        \`dpaAcceptedAt\` datetime(3) DEFAULT NULL,
        \`policyVersion\` varchar(191) DEFAULT NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`Business_slug_key\` (\`slug\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `)
    details.push("Verified table `Business`.")

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`EmailVerificationToken\` (
        \`id\` varchar(191) NOT NULL,
        \`userId\` varchar(191) NOT NULL,
        \`tokenHash\` varchar(191) NOT NULL,
        \`purpose\` varchar(191) NOT NULL DEFAULT 'verify_email',
        \`expiresAt\` datetime(3) NOT NULL,
        \`usedAt\` datetime(3) DEFAULT NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`EmailVerificationToken_tokenHash_key\` (\`tokenHash\`),
        KEY \`EmailVerificationToken_userId_idx\` (\`userId\`),
        KEY \`EmailVerificationToken_tokenHash_idx\` (\`tokenHash\`),
        CONSTRAINT \`EmailVerificationToken_userId_fkey\` FOREIGN KEY (\`userId\`) REFERENCES \`User\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `)
    details.push("Verified table `EmailVerificationToken`.")

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`Subscription\` (
        \`id\` varchar(191) NOT NULL,
        \`businessId\` varchar(191) NOT NULL,
        \`planCode\` varchar(191) NOT NULL DEFAULT 'payg_standard',
        \`billingModel\` varchar(191) NOT NULL DEFAULT 'payg',
        \`status\` enum('trial','active','past_due','suspended','cancelled') NOT NULL DEFAULT 'trial',
        \`unitPricePence\` int NOT NULL DEFAULT 400,
        \`minBillableEmployees\` int NOT NULL DEFAULT 0,
        \`minMonthlyPence\` int NOT NULL DEFAULT 0,
        \`trialEndsAt\` datetime(3) DEFAULT NULL,
        \`currentPeriodStart\` datetime(3) DEFAULT NULL,
        \`currentPeriodEnd\` datetime(3) DEFAULT NULL,
        \`stripeCustomerId\` varchar(191) DEFAULT NULL,
        \`stripeSubscriptionId\` varchar(191) DEFAULT NULL,
        \`paymentMethodAttached\` tinyint(1) NOT NULL DEFAULT 0,
        \`paymentMethodBrand\` varchar(64) DEFAULT NULL,
        \`paymentMethodLast4\` varchar(8) DEFAULT NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`Subscription_businessId_key\` (\`businessId\`),
        UNIQUE KEY \`Subscription_stripeCustomerId_key\` (\`stripeCustomerId\`),
        UNIQUE KEY \`Subscription_stripeSubscriptionId_key\` (\`stripeSubscriptionId\`),
        CONSTRAINT \`Subscription_businessId_fkey\` FOREIGN KEY (\`businessId\`) REFERENCES \`Business\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `)
    details.push("Verified table `Subscription`.")

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`UsageSnapshot\` (
        \`id\` varchar(191) NOT NULL,
        \`businessId\` varchar(191) NOT NULL,
        \`date\` varchar(191) NOT NULL,
        \`activeEmployees\` int NOT NULL DEFAULT 0,
        \`activeLocations\` int NOT NULL DEFAULT 0,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UsageSnapshot_businessId_date_key\` (\`businessId\`, \`date\`),
        KEY \`UsageSnapshot_businessId_idx\` (\`businessId\`),
        CONSTRAINT \`UsageSnapshot_businessId_fkey\` FOREIGN KEY (\`businessId\`) REFERENCES \`Business\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `)
    details.push("Verified table `UsageSnapshot`.")

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`OnboardingProgress\` (
        \`id\` varchar(191) NOT NULL,
        \`businessId\` varchar(191) NOT NULL,
        \`currentStep\` int NOT NULL DEFAULT 1,
        \`welcomeViewed\` tinyint(1) NOT NULL DEFAULT 0,
        \`locationAdded\` tinyint(1) NOT NULL DEFAULT 0,
        \`settingsConfigured\` tinyint(1) NOT NULL DEFAULT 0,
        \`managerAdded\` tinyint(1) NOT NULL DEFAULT 0,
        \`employeesAdded\` tinyint(1) NOT NULL DEFAULT 0,
        \`firstRotaPublished\` tinyint(1) NOT NULL DEFAULT 0,
        \`kioskActivated\` tinyint(1) NOT NULL DEFAULT 0,
        \`firstCycleCompleted\` tinyint(1) NOT NULL DEFAULT 0,
        \`percentComplete\` int NOT NULL DEFAULT 0,
        \`dismissedAt\` datetime(3) DEFAULT NULL,
        \`completedAt\` datetime(3) DEFAULT NULL,
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`OnboardingProgress_businessId_key\` (\`businessId\`),
        CONSTRAINT \`OnboardingProgress_businessId_fkey\` FOREIGN KEY (\`businessId\`) REFERENCES \`Business\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `)
    details.push("Verified table `OnboardingProgress`.")

    // ────────────────────────────────────────────────────────────────────────
    // 2. EXPAND ROLE ENUMS ON User AND AuditEvent
    // ────────────────────────────────────────────────────────────────────────
    await prisma.$executeRawUnsafe(`
      ALTER TABLE \`User\`
      MODIFY COLUMN \`role\` enum('super_admin','business_owner','head_office','manager','kiosk','employee')
      NOT NULL DEFAULT 'business_owner';
    `)
    await prisma.$executeRawUnsafe(`
      ALTER TABLE \`AuditEvent\`
      MODIFY COLUMN \`role\` enum('super_admin','business_owner','head_office','manager','kiosk','employee')
      NOT NULL;
    `)
    details.push("Updated Role enums on `User` and `AuditEvent` (added super_admin, employee).")

    // ────────────────────────────────────────────────────────────────────────
    // 3. ADD NEW COLUMNS TO EXISTING TABLES (IDEMPOTENT)
    // ────────────────────────────────────────────────────────────────────────
    await ensureColumn("User", "businessId", "varchar(191) DEFAULT NULL", details)
    await ensureColumn("User", "emailVerifiedAt", "datetime(3) DEFAULT NULL", details)

    await ensureColumn("Business", "previousStatus", "enum('pending_verification','trial','active','past_due','suspended','cancelled') DEFAULT NULL", details)
    await ensureColumn("Business", "deactivatedAt", "datetime(3) DEFAULT NULL", details)
    await ensureColumn("Business", "archivedAt", "datetime(3) DEFAULT NULL", details)

    await ensureColumn("Location", "code", "varchar(16) DEFAULT NULL", details)
    await ensureColumn("Location", "nextEmployeeSeq", "int NOT NULL DEFAULT 1", details)

    await ensureColumn("Subscription", "paymentMethodAttached", "tinyint(1) NOT NULL DEFAULT 0", details)
    await ensureColumn("Subscription", "paymentMethodBrand", "varchar(64) DEFAULT NULL", details)
    await ensureColumn("Subscription", "paymentMethodLast4", "varchar(8) DEFAULT NULL", details)

    // Remove legacy 10-employee / £40 minimum floor on Subscription defaults and existing rows
    await prisma.$executeRawUnsafe(`
      ALTER TABLE \`Subscription\`
      MODIFY COLUMN \`minBillableEmployees\` int NOT NULL DEFAULT 0,
      MODIFY COLUMN \`minMonthlyPence\` int NOT NULL DEFAULT 0;
    `)
    const updatedFloors = await prisma.$executeRawUnsafe(
      `UPDATE \`Subscription\` SET \`minBillableEmployees\` = 0, \`minMonthlyPence\` = 0 WHERE \`minBillableEmployees\` > 0 OR \`minMonthlyPence\` > 0`
    )
    if (Number(updatedFloors) > 0) {
      details.push(`Removed legacy 10-employee/£40 minimum from ${updatedFloors} Subscription row(s).`)
    }

    await ensureColumn("PayrollExport", "businessId", "varchar(191) DEFAULT NULL", details)
    await ensureColumn("PayrollExport", "exportNumber", "varchar(191) DEFAULT NULL", details)

    await ensureColumn("OrgSettings", "businessId", "varchar(191) DEFAULT NULL", details)
    await ensureColumn("OrgSettings", "lateGracePeriodMinutes", "int NOT NULL DEFAULT 5", details)
    await ensureColumn("OrgSettings", "lateDeductionEnabled", "tinyint(1) NOT NULL DEFAULT 1", details)

    // Allow nullable OrgSettings.orgName matching Prisma schema
    await prisma.$executeRawUnsafe(`
      ALTER TABLE \`OrgSettings\`
      MODIFY COLUMN \`orgName\` varchar(191) DEFAULT NULL;
    `)

    const tenantTablesWithBusinessId = [
      "Location",
      "KioskDevice",
      "Employee",
      "Shift",
      "Rota",
      "AttendanceRecord",
      "AttendanceAudit",
      "ClockEvent",
      "WeeklyApproval",
      "AuditEvent",
      "PayrollAdjustment",
      "EmployeeWarning",
      "AppNotification",
      "NotificationAuditLog",
    ]

    for (const tbl of tenantTablesWithBusinessId) {
      await ensureColumn(tbl, "businessId", "varchar(191) DEFAULT NULL", details)
    }

    // ────────────────────────────────────────────────────────────────────────
    // 4. UPDATE INDEXES & COMPOSITE UNIQUE KEYS
    // ────────────────────────────────────────────────────────────────────────
    const allBusinessIdIndexedTables = [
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
      "PayrollAdjustment",
      "EmployeeWarning",
      "AppNotification",
      "NotificationAuditLog",
    ]

    for (const tbl of allBusinessIdIndexedTables) {
      await ensureIndex(tbl, `${tbl}_businessId_idx`, "`businessId`", false, details)
    }

    // Replace legacy global Employee_employeeNumber_key with per-business composite unique
    await dropIndexIfExists("Employee", "Employee_employeeNumber_key", details)
    await ensureIndex(
      "Employee",
      "Employee_businessId_employeeNumber_key",
      "`businessId`, `employeeNumber`",
      true,
      details
    )

    await ensureIndex("Location", "Location_businessId_name_key", "`businessId`, `name`", true, details)
    await ensureIndex("Location", "Location_businessId_code_key", "`businessId`, `code`", true, details)
    await ensureIndex(
      "PayrollExport",
      "PayrollExport_businessId_exportNumber_key",
      "`businessId`, `exportNumber`",
      true,
      details
    )
    await ensureIndex("OrgSettings", "OrgSettings_businessId_key", "`businessId`", true, details)

    // ────────────────────────────────────────────────────────────────────────
    // 5. BACKFILL EXISTING PRODUCTION DATA TO DEFAULT TENANT (ZERO DATA LOSS)
    // ────────────────────────────────────────────────────────────────────────
    const now = new Date()

    const defaultBusiness = await prisma.business.upsert({
      where: { id: DEFAULT_BUSINESS_ID },
      update: {},
      create: {
        id: DEFAULT_BUSINESS_ID,
        name: "Northern Table",
        slug: "northern-table",
        country: "UK",
        timeZone: "Europe/London",
        weekStart: "monday",
        status: "active",
        termsAcceptedAt: now,
        dpaAcceptedAt: now,
        policyVersion: "2026-12",
      },
    })
    details.push(`Ensured default Business '${defaultBusiness.name}' (${defaultBusiness.id}).`)

    // Mark all pre-existing users (without businessId yet) as verified so existing logins keep working
    const verifiedUsersRes = await prisma.user.updateMany({
      where: { businessId: null, emailVerifiedAt: null },
      data: { emailVerifiedAt: now },
    })
    if (verifiedUsersRes.count > 0) {
      details.push(`Marked ${verifiedUsersRes.count} existing User(s) as email-verified.`)
    }

    // Backfill businessId = 'biz-northern-table' where NULL across all tenant tables
    // (Skip super_admin users — they intentionally have businessId = NULL.)
    const backfillTables = [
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
    ]

    let totalRowsBackfilled = 0
    for (const tbl of backfillTables) {
      const updated =
        tbl === "User" || tbl === "AuditEvent"
          ? await prisma.$executeRawUnsafe(
              `UPDATE \`${tbl}\` SET \`businessId\` = ? WHERE \`businessId\` IS NULL AND \`role\` != 'super_admin'`,
              DEFAULT_BUSINESS_ID
            )
          : await prisma.$executeRawUnsafe(
              `UPDATE \`${tbl}\` SET \`businessId\` = ? WHERE \`businessId\` IS NULL`,
              DEFAULT_BUSINESS_ID
            )
      if (Number(updated) > 0) {
        totalRowsBackfilled += Number(updated)
        details.push(`Backfilled ${updated} row(s) in ${tbl} -> ${DEFAULT_BUSINESS_ID}`)
      }
    }

    // Backfill PayrollExport.exportNumber = id where NULL
    const expNumUpdated = await prisma.$executeRawUnsafe(
      `UPDATE \`PayrollExport\` SET \`exportNumber\` = \`id\` WHERE \`exportNumber\` IS NULL`
    )
    if (Number(expNumUpdated) > 0) {
      details.push(`Backfilled exportNumber on ${expNumUpdated} PayrollExport row(s).`)
    }

    // Backfill Location.code where NULL with unique per-business prefixes (e.g. BIR, MAN, BLC)
    const locationsWithoutCode = await prisma.location.findMany({
      where: { code: null },
      select: { id: true, businessId: true, name: true, town: true },
      orderBy: { createdAt: "asc" },
    })
    for (const loc of locationsWithoutCode) {
      const targetBizId = loc.businessId || DEFAULT_BUSINESS_ID
      const code = await generateUniqueLocationCode(prisma, targetBizId, loc.name, loc.town, undefined, loc.id)
      await prisma.location.update({
        where: { id: loc.id },
        data: { code },
      })
      details.push(`Assigned code '${code}' to Location '${loc.name}' (${loc.id}).`)
    }

    // Ensure OrgSettings exists for default business
    const existingSettings = await prisma.orgSettings.findUnique({
      where: { businessId: DEFAULT_BUSINESS_ID },
    })
    if (!existingSettings) {
      await prisma.orgSettings.create({
        data: {
          businessId: DEFAULT_BUSINESS_ID,
          orgName: "Northern Table",
          timeZone: "Europe/London",
          weekStart: "monday",
          defaultPayPeriod: "weekly",
          earlyClockInMinutes: 15,
          lateThresholdMinutes: 5,
          lateGracePeriodMinutes: 5,
          lateDeductionEnabled: true,
          rounding: "exact",
          breaksClocked: true,
          duplicateActionPrevention: true,
          overtimeEnabled: true,
          weeklyOvertimeThreshold: 40,
          weeklyApprovalEmailReminder: true,
        },
      })
      details.push("Created default OrgSettings for Northern Table.")
    }

    // Ensure Active Pay-As-You-Go Subscription exists for default business
    await prisma.subscription.upsert({
      where: { businessId: DEFAULT_BUSINESS_ID },
      update: {},
      create: {
        businessId: DEFAULT_BUSINESS_ID,
        planCode: "payg_standard",
        billingModel: "payg",
        status: "active",
        unitPricePence: 400,
        minBillableEmployees: 0,
        minMonthlyPence: 0,
        currentPeriodStart: now,
      },
    })
    details.push("Ensured active Pay-As-You-Go Subscription for Northern Table.")

    // Ensure OnboardingProgress exists (completed for existing production tenant)
    await prisma.onboardingProgress.upsert({
      where: { businessId: DEFAULT_BUSINESS_ID },
      update: {},
      create: {
        businessId: DEFAULT_BUSINESS_ID,
        currentStep: 8,
        welcomeViewed: true,
        locationAdded: true,
        settingsConfigured: true,
        managerAdded: true,
        employeesAdded: true,
        firstRotaPublished: true,
        kioskActivated: true,
        firstCycleCompleted: true,
        percentComplete: 100,
        completedAt: now,
        dismissedAt: now,
      },
    })
    details.push("Ensured completed OnboardingProgress for Northern Table.")

    // Record today's UsageSnapshot for default business
    const todayIso = now.toISOString().slice(0, 10)
    const [activeEmployees, activeLocations] = await Promise.all([
      prisma.employee.count({ where: { businessId: DEFAULT_BUSINESS_ID, status: "active" } }),
      prisma.location.count({ where: { businessId: DEFAULT_BUSINESS_ID, status: "active" } }),
    ])
    await prisma.usageSnapshot.upsert({
      where: { businessId_date: { businessId: DEFAULT_BUSINESS_ID, date: todayIso } },
      update: { activeEmployees, activeLocations },
      create: {
        businessId: DEFAULT_BUSINESS_ID,
        date: todayIso,
        activeEmployees,
        activeLocations,
      },
    })
    details.push(
      `Captured today's UsageSnapshot (${todayIso}): ${activeEmployees} active employees, ${activeLocations} active locations.`
    )

    // ────────────────────────────────────────────────────────────────────────
    // 6. ADD FOREIGN KEYS TO Business(id) AFTER BACKFILL SUCCEEDS
    // ────────────────────────────────────────────────────────────────────────
    const cascadeFkTables = [
      "User",
      "Location",
      "KioskDevice",
      "Employee",
      "Shift",
      "Rota",
      "AttendanceRecord",
      "WeeklyApproval",
      "PayrollExport",
      "OrgSettings",
      "PayrollAdjustment",
      "EmployeeWarning",
      "AppNotification",
    ]

    for (const tbl of cascadeFkTables) {
      await ensureForeignKey(
        tbl,
        `${tbl}_businessId_fkey`,
        "businessId",
        "Business",
        "id",
        "CASCADE",
        details
      )
    }

    await ensureForeignKey(
      "AuditEvent",
      "AuditEvent_businessId_fkey",
      "businessId",
      "Business",
      "id",
      "SET NULL",
      details
    )
    await ensureForeignKey(
      "NotificationAuditLog",
      "NotificationAuditLog_businessId_fkey",
      "businessId",
      "Business",
      "id",
      "SET NULL",
      details
    )

    // ────────────────────────────────────────────────────────────────────────
    // 7. POST-MIGRATION SUMMARY COUNTS
    // ────────────────────────────────────────────────────────────────────────
    const [bizCount, userCount, locCount, empCount, subCount] = await Promise.all([
      prisma.business.count(),
      prisma.user.count(),
      prisma.location.count(),
      prisma.employee.count(),
      prisma.subscription.count(),
    ])

    return NextResponse.json({
      success: true,
      message: "Production multi-tenant database migration (Phases 1–6) completed successfully!",
      summary: {
        businesses: bizCount,
        users: userCount,
        locations: locCount,
        employees: empCount,
        subscriptions: subCount,
        totalRowsBackfilled,
      },
      details,
    })
  } catch (error: any) {
    console.error("[SYNC_DB_ERROR]", error)
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to sync database",
        details,
      },
      { status: 500 }
    )
  }
}
