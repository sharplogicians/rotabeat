import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceBusinessActive } from "@/lib/auth-guard"
import { logger } from "@/lib/logger"

function computePercentComplete(flags: {
  welcomeViewed: boolean
  locationAdded: boolean
  settingsConfigured: boolean
  employeesAdded: boolean
  firstRotaPublished: boolean
  kioskActivated: boolean
  firstCycleCompleted: boolean
}) {
  // 7 required steps (Step 4: Site Manager is optional)
  const required = [
    flags.welcomeViewed,
    flags.locationAdded,
    flags.settingsConfigured,
    flags.employeesAdded,
    flags.firstRotaPublished,
    flags.kioskActivated,
    flags.firstCycleCompleted,
  ]
  const doneCount = required.filter(Boolean).length
  return Math.round((doneCount / required.length) * 100)
}

function buildStepsPayload(progress: {
  welcomeViewed: boolean
  locationAdded: boolean
  settingsConfigured: boolean
  managerAdded: boolean
  employeesAdded: boolean
  firstRotaPublished: boolean
  kioskActivated: boolean
  firstCycleCompleted: boolean
}) {
  return [
    {
      step: 1,
      key: "welcomeViewed",
      title: "Welcome to RotaBeat",
      description: "Review your workspace and 7-day free trial details.",
      href: "/dashboard",
      optional: false,
      completed: progress.welcomeViewed,
    },
    {
      step: 2,
      key: "locationAdded",
      title: "Add your first location",
      description: "Create a branch or site with address and contact details.",
      href: "/sites",
      optional: false,
      completed: progress.locationAdded,
    },
    {
      step: 3,
      key: "settingsConfigured",
      title: "Configure business settings",
      description: "Set late grace periods, rounding, break rules, and overtime thresholds.",
      href: "/settings",
      optional: false,
      completed: progress.settingsConfigured,
    },
    {
      step: 4,
      key: "managerAdded",
      title: "Add a Site Manager",
      description: "Optional — assign a manager to oversee daily rotas and attendance.",
      href: "/employees",
      optional: true,
      completed: progress.managerAdded,
    },
    {
      step: 5,
      key: "employeesAdded",
      title: "Add your staff",
      description: "Create employee profiles with pay rates, PINs, and face verification photos.",
      href: "/employees",
      optional: false,
      completed: progress.employeesAdded,
    },
    {
      step: 6,
      key: "firstRotaPublished",
      title: "Publish your first weekly rota",
      description: "Schedule shifts for your team and publish the weekly rota.",
      href: "/rota",
      optional: false,
      completed: progress.firstRotaPublished,
    },
    {
      step: 7,
      key: "kioskActivated",
      title: "Record first employee clock-in",
      description: "Have an employee sign in on the RotaBeat app with email and PIN to record their first clock-in.",
      href: "/attendance",
      optional: false,
      completed: progress.kioskActivated,
    },
    {
      step: 8,
      key: "firstCycleCompleted",
      title: "Approve first week & export payroll",
      description: "Review attendance, approve the week, and generate a payroll CSV export.",
      href: "/approval",
      optional: false,
      completed: progress.firstCycleCompleted,
    },
  ]
}

/**
 * GET /api/onboarding
 * Reconciles OnboardingProgress flags against real tenant DB records so
 * progress automatically reflects work completed anywhere in the app.
 */
export async function GET(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const businessId = user.businessId

    const [
      business,
      subscription,
      existingProgress,
      locationCount,
      managerCount,
      employeeCount,
      publishedRotaCount,
      kioskCount,
      clockEventCount,
      approvedWeekCount,
      payrollExportCount,
    ] = await Promise.all([
      prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true, slug: true, status: true, timeZone: true, country: true },
      }),
      prisma.subscription.findUnique({
        where: { businessId },
        select: {
          planCode: true,
          billingModel: true,
          status: true,
          unitPricePence: true,
          minBillableEmployees: true,
          minMonthlyPence: true,
          trialEndsAt: true,
        },
      }),
      prisma.onboardingProgress.findUnique({ where: { businessId } }),
      prisma.location.count({ where: { businessId } }),
      prisma.user.count({ where: { businessId, role: "manager" } }),
      prisma.employee.count({ where: { businessId, status: "active" } }),
      prisma.rota.count({ where: { businessId, status: { in: ["published", "locked"] } } }),
      prisma.kioskDevice.count({ where: { businessId, status: "active" } }),
      prisma.clockEvent.count({ where: { businessId } }),
      prisma.weeklyApproval.count({ where: { businessId, status: { in: ["approved", "exported"] } } }),
      prisma.payrollExport.count({ where: { businessId } }),
    ])

    if (!business) {
      return NextResponse.json({ success: false, message: "Business not found." }, { status: 404 })
    }

    const base = existingProgress || (await prisma.onboardingProgress.create({ data: { businessId } }))

    const reconciled = {
      welcomeViewed: base.welcomeViewed,
      locationAdded: base.locationAdded || locationCount > 0,
      settingsConfigured: base.settingsConfigured,
      managerAdded: base.managerAdded || managerCount > 0,
      employeesAdded: base.employeesAdded || employeeCount > 0,
      firstRotaPublished: base.firstRotaPublished || publishedRotaCount > 0,
      kioskActivated: base.kioskActivated || kioskCount > 0 || clockEventCount > 0,
      firstCycleCompleted: base.firstCycleCompleted || approvedWeekCount > 0 || payrollExportCount > 0,
    }

    const percentComplete = computePercentComplete(reconciled)
    const allRequiredDone = percentComplete === 100
    const completedAt = base.completedAt || (allRequiredDone ? new Date() : null)

    const needsUpdate =
      reconciled.locationAdded !== base.locationAdded ||
      reconciled.managerAdded !== base.managerAdded ||
      reconciled.employeesAdded !== base.employeesAdded ||
      reconciled.firstRotaPublished !== base.firstRotaPublished ||
      reconciled.kioskActivated !== base.kioskActivated ||
      reconciled.firstCycleCompleted !== base.firstCycleCompleted ||
      percentComplete !== base.percentComplete ||
      Boolean(completedAt) !== Boolean(base.completedAt)

    const progress = needsUpdate
      ? await prisma.onboardingProgress.update({
          where: { businessId },
          data: {
            ...reconciled,
            percentComplete,
            completedAt,
          },
        })
      : base

    const nowMs = Date.now()
    const trialEndsMs = subscription?.trialEndsAt ? new Date(subscription.trialEndsAt).getTime() : null
    const trialDaysRemaining =
      trialEndsMs !== null ? Math.max(0, Math.ceil((trialEndsMs - nowMs) / (1000 * 60 * 60 * 24))) : null

    return NextResponse.json({
      success: true,
      business,
      subscription,
      trialDaysRemaining,
      progress,
      percentComplete: progress.percentComplete,
      steps: buildStepsPayload(progress),
    })
  } catch (error: any) {
    logger.error("GET /api/onboarding", error)
    return NextResponse.json(
      { success: false, message: "Failed to load onboarding progress." },
      { status: 500 }
    )
  }
}

/**
 * PATCH /api/onboarding
 * Update onboarding wizard state (welcomeViewed, currentStep, dismissed, completed).
 */
export async function PATCH(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const body = await request.json().catch(() => ({}))
    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const businessId = user.businessId

    const existing =
      (await prisma.onboardingProgress.findUnique({ where: { businessId } })) ||
      (await prisma.onboardingProgress.create({ data: { businessId } }))

    const nextFlags = {
      welcomeViewed:
        typeof body.welcomeViewed === "boolean" ? body.welcomeViewed : existing.welcomeViewed,
      locationAdded: existing.locationAdded,
      settingsConfigured:
        typeof body.settingsConfigured === "boolean"
          ? body.settingsConfigured
          : existing.settingsConfigured,
      managerAdded: existing.managerAdded,
      employeesAdded: existing.employeesAdded,
      firstRotaPublished: existing.firstRotaPublished,
      kioskActivated:
        typeof body.kioskActivated === "boolean" ? body.kioskActivated : existing.kioskActivated,
      firstCycleCompleted: existing.firstCycleCompleted,
    }

    const percentComplete = computePercentComplete(nextFlags)
    const updateData: Record<string, any> = {
      ...nextFlags,
      percentComplete,
    }

    if (typeof body.currentStep === "number" && body.currentStep >= 1 && body.currentStep <= 8) {
      updateData.currentStep = Math.floor(body.currentStep)
    }

    if (body.dismiss === true) {
      updateData.dismissedAt = new Date()
    } else if (body.dismiss === false) {
      updateData.dismissedAt = null
    }

    if (body.markCompleted === true || percentComplete === 100) {
      updateData.completedAt = existing.completedAt || new Date()
    }

    const progress = await prisma.onboardingProgress.update({
      where: { businessId },
      data: updateData,
    })

    return NextResponse.json({
      success: true,
      progress,
      percentComplete: progress.percentComplete,
      steps: buildStepsPayload(progress),
    })
  } catch (error: any) {
    logger.error("PATCH /api/onboarding", error)
    return NextResponse.json(
      { success: false, message: "Failed to update onboarding progress." },
      { status: 500 }
    )
  }
}
