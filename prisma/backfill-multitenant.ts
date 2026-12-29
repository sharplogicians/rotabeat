import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

const DEFAULT_BUSINESS_ID = "biz-northern-table"
const DEFAULT_BUSINESS_NAME = "Northern Table"
const DEFAULT_BUSINESS_SLUG = "northern-table"

async function main() {
  console.log("Starting idempotent multi-tenant backfill...")

  const now = new Date()

  // 1. Ensure default Business exists for existing data
  const business = await prisma.business.upsert({
    where: { slug: DEFAULT_BUSINESS_SLUG },
    update: {},
    create: {
      id: DEFAULT_BUSINESS_ID,
      name: DEFAULT_BUSINESS_NAME,
      slug: DEFAULT_BUSINESS_SLUG,
      country: "UK",
      timeZone: "Europe/London",
      weekStart: "monday",
      status: "active",
      termsAcceptedAt: now,
      dpaAcceptedAt: now,
      policyVersion: "2026-12",
    },
  })

  const bid = business.id
  console.log(`Using default business: ${business.name} (${bid})`)

  // 2. Backfill businessId & emailVerifiedAt on existing Users
  const usersUpdated = await prisma.user.updateMany({
    where: { businessId: null },
    data: { businessId: bid },
  })
  const usersVerified = await prisma.user.updateMany({
    where: { emailVerifiedAt: null },
    data: { emailVerifiedAt: now },
  })
  console.log(`Users backfilled: ${usersUpdated.count} businessId, ${usersVerified.count} emailVerifiedAt`)

  // 3. Backfill all tenant-owned tables where businessId is null
  const results = await Promise.all([
    prisma.location.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.kioskDevice.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.employee.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.shift.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.rota.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.attendanceRecord.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.attendanceAudit.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.clockEvent.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.weeklyApproval.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.payrollExport.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.auditEvent.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.payrollAdjustment.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.employeeWarning.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.appNotification.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
    prisma.notificationAuditLog.updateMany({ where: { businessId: null }, data: { businessId: bid } }),
  ])

  const labels = [
    "location",
    "kioskDevice",
    "employee",
    "shift",
    "rota",
    "attendanceRecord",
    "attendanceAudit",
    "clockEvent",
    "weeklyApproval",
    "payrollExport",
    "auditEvent",
    "payrollAdjustment",
    "employeeWarning",
    "appNotification",
    "notificationAuditLog",
  ]
  labels.forEach((lbl, i) => {
    if (results[i].count > 0) {
      console.log(`  Backfilled ${lbl}: ${results[i].count} row(s)`)
    }
  })

  // 4. Backfill exportNumber on existing PayrollExport rows
  const exportsWithoutNumber = await prisma.payrollExport.findMany({
    where: { businessId: bid, exportNumber: null },
    orderBy: { generatedAt: "asc" },
  })
  let seq = 1
  for (const exp of exportsWithoutNumber) {
    const candidate = /^EXP-\d+$/i.test(exp.id) ? exp.id : `EXP-${String(seq).padStart(3, "0")}`
    seq++
    await prisma.payrollExport.update({
      where: { id: exp.id },
      data: { exportNumber: candidate },
    }).catch(async () => {
      await prisma.payrollExport.update({
        where: { id: exp.id },
        data: { exportNumber: `EXP-${exp.id.slice(-6).toUpperCase()}` },
      })
    })
  }
  if (exportsWithoutNumber.length > 0) {
    console.log(`  Backfilled exportNumber on ${exportsWithoutNumber.length} payroll export(s)`)
  }

  // 5. Link existing OrgSettings ("default") to this Business, or create one
  const existingSettings = await prisma.orgSettings.findFirst({
    where: { OR: [{ businessId: bid }, { id: "default" }] },
  })
  if (existingSettings) {
    await prisma.orgSettings.update({
      where: { id: existingSettings.id },
      data: {
        businessId: bid,
        orgName: existingSettings.orgName || business.name,
      },
    })
    console.log(`Linked existing OrgSettings (${existingSettings.id}) to business ${bid}`)
  } else {
    await prisma.orgSettings.create({
      data: {
        businessId: bid,
        orgName: business.name,
        timeZone: "Europe/London",
        weekStart: "monday",
      },
    })
    console.log(`Created OrgSettings for business ${bid}`)
  }

  // 6. Ensure Subscription exists for existing business
  await prisma.subscription.upsert({
    where: { businessId: bid },
    update: {},
    create: {
      businessId: bid,
      planCode: "payg_standard",
      billingModel: "payg",
      status: "active",
      unitPricePence: 400,
      minBillableEmployees: 10,
      minMonthlyPence: 4000,
      currentPeriodStart: now,
    },
  })

  // 7. Auto-detect OnboardingProgress for existing business
  const [locCount, mgrCount, empCount, pubRotaCount, clockCount, kioskCount, exportCount] = await Promise.all([
    prisma.location.count({ where: { businessId: bid } }),
    prisma.user.count({ where: { businessId: bid, role: "manager" } }),
    prisma.employee.count({ where: { businessId: bid, status: "active" } }),
    prisma.rota.count({ where: { businessId: bid, status: { in: ["published", "locked"] } } }),
    prisma.clockEvent.count({ where: { businessId: bid } }),
    prisma.kioskDevice.count({ where: { businessId: bid, status: "active" } }),
    prisma.payrollExport.count({ where: { businessId: bid } }),
  ])

  const locationAdded = locCount > 0
  const settingsConfigured = true
  const managerAdded = mgrCount > 0
  const employeesAdded = empCount > 0
  const firstRotaPublished = pubRotaCount > 0
  const kioskActivated = clockCount > 0 || kioskCount > 0
  const firstCycleCompleted = exportCount > 0
  const requiredFlags = [
    true, // welcomeViewed
    locationAdded,
    settingsConfigured,
    employeesAdded,
    firstRotaPublished,
    kioskActivated,
    firstCycleCompleted,
  ]
  const doneCount = requiredFlags.filter(Boolean).length
  const percentComplete = Math.round((doneCount / requiredFlags.length) * 100)
  const completedAt = doneCount === requiredFlags.length ? now : null

  await prisma.onboardingProgress.upsert({
    where: { businessId: bid },
    update: {},
    create: {
      businessId: bid,
      currentStep: completedAt ? 8 : Math.min(8, doneCount + 1),
      welcomeViewed: true,
      locationAdded,
      settingsConfigured,
      managerAdded,
      employeesAdded,
      firstRotaPublished,
      kioskActivated,
      firstCycleCompleted,
      percentComplete,
      completedAt,
    },
  })

  console.log(`Backfill complete! Onboarding progress for ${business.name}: ${percentComplete}%`)
}

main()
  .catch((err) => {
    console.error("Backfill error:", err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
