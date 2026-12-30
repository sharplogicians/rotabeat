import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceBusinessActive } from "@/lib/auth-guard"
import { logAuditEvent } from "@/lib/audit"
import { logger } from "@/lib/logger"

const ALLOWED_ROUNDS = new Set(["exact", "5", "15"])

/**
 * GET /api/settings
 * Fetch tenant-scoped OrgSettings for the authenticated user's business.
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

    let settings = await prisma.orgSettings.findUnique({
      where: { businessId: user.businessId },
    })

    if (!settings) {
      const business = await prisma.business.findUnique({
        where: { id: user.businessId },
        select: { name: true, timeZone: true },
      })
      settings = await prisma.orgSettings.create({
        data: {
          businessId: user.businessId,
          orgName: business?.name || "My Business",
          timeZone: business?.timeZone || "Europe/London",
        },
      })
    }

    return NextResponse.json({
      success: true,
      settings: {
        orgName: settings.orgName || "My Business",
        timeZone: settings.timeZone,
        weekStart: settings.weekStart,
        defaultPayPeriod: settings.defaultPayPeriod,
        earlyClockInMinutes: settings.earlyClockInMinutes,
        lateThresholdMinutes: settings.lateThresholdMinutes,
        lateGracePeriodMinutes: settings.lateGracePeriodMinutes,
        lateDeductionEnabled: settings.lateDeductionEnabled,
        rounding: settings.rounding,
        breaksClocked: settings.breaksClocked,
        duplicateActionPrevention: settings.duplicateActionPrevention,
        overtimeEnabled: settings.overtimeEnabled,
        weeklyOvertimeThreshold: settings.weeklyOvertimeThreshold,
        weeklyApprovalEmailReminder: settings.weeklyApprovalEmailReminder,
      },
    })
  } catch (error: any) {
    logger.error("GET /api/settings", error)
    return NextResponse.json(
      { success: false, message: "Failed to load organisation settings." },
      { status: 500 }
    )
  }
}

/**
 * PUT /api/settings
 * Update tenant-scoped OrgSettings. Restricted to Business Owner, Head Office, or Super Admin.
 */
export async function PUT(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    if (
      user.role !== "business_owner" &&
      user.role !== "head_office" &&
      user.role !== "super_admin"
    ) {
      return NextResponse.json(
        { success: false, message: "Only Business Owners or Head Office can update organisation settings." },
        { status: 403 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, message: "Invalid settings payload." }, { status: 400 })
    }

    const existing = await prisma.orgSettings.findUnique({
      where: { businessId: user.businessId },
    })

    const earlyClockInMinutes = Math.max(
      0,
      Math.min(180, Number(body.earlyClockInMinutes ?? existing?.earlyClockInMinutes ?? 15))
    )
    const lateThresholdMinutes = Math.max(
      0,
      Math.min(120, Number(body.lateThresholdMinutes ?? existing?.lateThresholdMinutes ?? 5))
    )
    const weeklyOvertimeThreshold = Math.max(
      0,
      Math.min(168, Number(body.weeklyOvertimeThreshold ?? existing?.weeklyOvertimeThreshold ?? 40))
    )
    const rounding = ALLOWED_ROUNDS.has(String(body.rounding))
      ? String(body.rounding)
      : existing?.rounding || "exact"

    const orgName =
      typeof body.orgName === "string" && body.orgName.trim()
        ? body.orgName.trim().slice(0, 120)
        : existing?.orgName || "My Business"

    const updated = await prisma.orgSettings.upsert({
      where: { businessId: user.businessId },
      update: {
        orgName,
        earlyClockInMinutes,
        lateThresholdMinutes,
        lateGracePeriodMinutes: lateThresholdMinutes,
        rounding,
        breaksClocked:
          typeof body.breaksClocked === "boolean"
            ? body.breaksClocked
            : existing?.breaksClocked ?? true,
        duplicateActionPrevention:
          typeof body.duplicateActionPrevention === "boolean"
            ? body.duplicateActionPrevention
            : existing?.duplicateActionPrevention ?? true,
        overtimeEnabled:
          typeof body.overtimeEnabled === "boolean"
            ? body.overtimeEnabled
            : existing?.overtimeEnabled ?? true,
        weeklyOvertimeThreshold,
        weeklyApprovalEmailReminder:
          typeof body.weeklyApprovalEmailReminder === "boolean"
            ? body.weeklyApprovalEmailReminder
            : existing?.weeklyApprovalEmailReminder ?? true,
      },
      create: {
        businessId: user.businessId,
        orgName,
        earlyClockInMinutes,
        lateThresholdMinutes,
        lateGracePeriodMinutes: lateThresholdMinutes,
        rounding,
        breaksClocked: typeof body.breaksClocked === "boolean" ? body.breaksClocked : true,
        duplicateActionPrevention:
          typeof body.duplicateActionPrevention === "boolean"
            ? body.duplicateActionPrevention
            : true,
        overtimeEnabled: typeof body.overtimeEnabled === "boolean" ? body.overtimeEnabled : true,
        weeklyOvertimeThreshold,
        weeklyApprovalEmailReminder:
          typeof body.weeklyApprovalEmailReminder === "boolean"
            ? body.weeklyApprovalEmailReminder
            : true,
      },
    })

    // Mark Onboarding Step 3 (settingsConfigured) as done
    await prisma.onboardingProgress
      .updateMany({
        where: { businessId: user.businessId },
        data: { settingsConfigured: true },
      })
      .catch(() => {})

    await logAuditEvent({
      businessId: user.businessId,
      userName: user.userName,
      role: user.role,
      entity: "org_settings",
      action: "SETTINGS_UPDATED",
      previousValue: existing ? { lateThresholdMinutes: existing.lateThresholdMinutes, rounding: existing.rounding } : null,
      newValue: {
        orgName: updated.orgName,
        earlyClockInMinutes: updated.earlyClockInMinutes,
        lateThresholdMinutes: updated.lateThresholdMinutes,
        rounding: updated.rounding,
        weeklyOvertimeThreshold: updated.weeklyOvertimeThreshold,
      },
      source: "web_admin",
    })

    return NextResponse.json({
      success: true,
      message: "Organisation settings saved.",
      settings: {
        orgName: updated.orgName || "My Business",
        timeZone: updated.timeZone,
        weekStart: updated.weekStart,
        defaultPayPeriod: updated.defaultPayPeriod,
        earlyClockInMinutes: updated.earlyClockInMinutes,
        lateThresholdMinutes: updated.lateThresholdMinutes,
        lateGracePeriodMinutes: updated.lateGracePeriodMinutes,
        lateDeductionEnabled: updated.lateDeductionEnabled,
        rounding: updated.rounding,
        breaksClocked: updated.breaksClocked,
        duplicateActionPrevention: updated.duplicateActionPrevention,
        overtimeEnabled: updated.overtimeEnabled,
        weeklyOvertimeThreshold: updated.weeklyOvertimeThreshold,
        weeklyApprovalEmailReminder: updated.weeklyApprovalEmailReminder,
      },
    })
  } catch (error: any) {
    logger.error("PUT /api/settings", error)
    return NextResponse.json(
      { success: false, message: "Failed to save organisation settings." },
      { status: 500 }
    )
  }
}
