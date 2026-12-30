import crypto from "crypto"
import { prisma } from "@/lib/prisma"
import { hashPassword } from "@/lib/auth"
import { suggestLocationCode } from "@/lib/location-code"

export const DEFAULT_TRIAL_DAYS = 7
export const DEFAULT_UNIT_PRICE_PENCE = 400 // £4.00 per active employee/month
export const DEFAULT_MIN_BILLABLE_EMPLOYEES = 0 // No minimum employee floor
export const DEFAULT_MIN_MONTHLY_PENCE = 0 // No minimum monthly charge
export const CURRENT_POLICY_VERSION = "2026-12"

export interface ProvisionLocationInput {
  name: string
  address: string
  town: string
  postalCode?: string | null
  phone?: string | null
}

export interface ProvisionBusinessInput {
  businessName: string
  ownerFirstName: string
  ownerLastName: string
  ownerEmail: string
  phone?: string | null
  password?: string | null // Provided for Option A (self-service signup); null for Option B (Super Admin invite)
  country?: string
  timeZone?: string
  trialDays?: number
  termsAcceptedAt?: Date | null
  dpaAcceptedAt?: Date | null
  policyVersion?: string
  firstLocation?: ProvisionLocationInput | null
  source: "signup" | "super_admin"
  createdByActor?: string
}

export interface ProvisionBusinessResult {
  business: {
    id: string
    name: string
    slug: string
    status: string
    country: string
    timeZone: string
  }
  owner: {
    id: string
    businessId: string
    name: string
    firstName: string | null
    lastName: string | null
    email: string
    role: string
    emailVerifiedAt: Date | null
  }
  firstLocation: {
    id: string
    name: string
    town: string
    address: string
  } | null
  subscription: {
    id: string
    planCode: string
    status: string
    trialEndsAt: Date | null
    unitPricePence: number
    minBillableEmployees: number
    minMonthlyPence: number
  }
  onboarding: {
    id: string
    currentStep: number
    percentComplete: number
  }
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return base || "business"
}

export async function generateUniqueBusinessSlug(businessName: string): Promise<string> {
  const base = slugify(businessName)
  const existing = await prisma.business.findUnique({ where: { slug: base }, select: { id: true } })
  if (!existing) return base

  for (let i = 0; i < 8; i++) {
    const suffix = crypto.randomBytes(3).toString("hex")
    const candidate = `${base}-${suffix}`
    const taken = await prisma.business.findUnique({ where: { slug: candidate }, select: { id: true } })
    if (!taken) return candidate
  }

  return `${base}-${Date.now().toString(36)}`
}

export function hashVerificationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex")
}

/**
 * Generates a 256-bit CSPRNG verification token, stores ONLY its SHA-256 hash in MySQL,
 * invalidates any prior unused tokens for this user + purpose, and returns the raw token
 * for emailing.
 */
export async function createEmailVerificationToken(
  userId: string,
  purpose: "verify_email" | "owner_invite" = "verify_email"
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString("hex")
  const tokenHash = hashVerificationToken(rawToken)
  const ttlHours = purpose === "owner_invite" ? 72 : 24
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000)

  await prisma.$transaction([
    prisma.emailVerificationToken.deleteMany({
      where: { userId, purpose, usedAt: null },
    }),
    prisma.emailVerificationToken.create({
      data: {
        userId,
        tokenHash,
        purpose,
        expiresAt,
      },
    }),
  ])

  return { rawToken, expiresAt }
}

/**
 * Shared atomic provisioning service called by BOTH:
 * - Option A: Self-Service Signup (POST /api/auth/signup)
 * - Option B: Internal Super Admin (POST /api/admin/businesses)
 *
 * All 6 tenant bootstrap records are created inside a single `prisma.$transaction()`
 * so a partial failure rolls back cleanly with zero orphaned rows.
 */
export async function provisionNewBusiness(
  input: ProvisionBusinessInput
): Promise<ProvisionBusinessResult> {
  const cleanBusinessName = input.businessName.trim()
  const cleanFirst = input.ownerFirstName.trim()
  const cleanLast = input.ownerLastName.trim()
  const cleanEmail = input.ownerEmail.trim().toLowerCase()
  const fullName = `${cleanFirst} ${cleanLast}`.trim()
  const initials = `${cleanFirst[0] ?? ""}${cleanLast[0] ?? ""}`.toUpperCase() || "BO"

  const passwordHash = input.password ? await hashPassword(input.password) : null
  const slug = await generateUniqueBusinessSlug(cleanBusinessName)

  const trialDays = input.trialDays ?? DEFAULT_TRIAL_DAYS
  const now = new Date()
  const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000)

  const country = (input.country || "UK").trim()
  const timeZone = (input.timeZone || "Europe/London").trim()
  const policyVersion = input.policyVersion || CURRENT_POLICY_VERSION

  const result = await prisma.$transaction(async (tx) => {
    // 1. Root Business tenant record
    const business = await tx.business.create({
      data: {
        name: cleanBusinessName,
        slug,
        country,
        timeZone,
        weekStart: "monday",
        status: "pending_verification",
        termsAcceptedAt: input.termsAcceptedAt ?? null,
        dpaAcceptedAt: input.dpaAcceptedAt ?? null,
        policyVersion,
      },
    })

    // 2. Primary Business Owner user
    const owner = await tx.user.create({
      data: {
        businessId: business.id,
        firstName: cleanFirst,
        lastName: cleanLast,
        name: fullName,
        email: cleanEmail,
        username: null,
        passwordHash,
        role: "business_owner",
        status: "active",
        avatarInitials: initials,
        emailVerifiedAt: null,
        sessionVersion: 0,
      },
    })

    // 3. Per-business OrgSettings (isolated defaults)
    await tx.orgSettings.create({
      data: {
        businessId: business.id,
        orgName: cleanBusinessName,
        timeZone,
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

    // 4. Trial Pay-As-You-Go Subscription (7-day trial, £4/active employee, £40 floor)
    const subscription = await tx.subscription.create({
      data: {
        businessId: business.id,
        planCode: "payg_standard",
        billingModel: "payg",
        status: "trial",
        unitPricePence: DEFAULT_UNIT_PRICE_PENCE,
        minBillableEmployees: DEFAULT_MIN_BILLABLE_EMPLOYEES,
        minMonthlyPence: DEFAULT_MIN_MONTHLY_PENCE,
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
      },
    })

    // 4b. Optional first location created atomically with the business
    let createdLocation: { id: string; name: string; town: string; address: string } | null = null
    if (input.firstLocation?.name && input.firstLocation?.address && input.firstLocation?.town) {
      const locCode = suggestLocationCode(input.firstLocation.name, input.firstLocation.town)
      const loc = await tx.location.create({
        data: {
          businessId: business.id,
          businessOwnerId: owner.id,
          name: input.firstLocation.name.trim(),
          code: locCode,
          nextEmployeeSeq: 1,
          town: input.firstLocation.town.trim(),
          address: input.firstLocation.address.trim(),
          city: input.firstLocation.town.trim(),
          postalCode: input.firstLocation.postalCode?.trim() || null,
          country,
          phone: input.firstLocation.phone?.trim() || null,
          timeZone,
          weekStart: "monday",
          status: "active",
        },
        select: { id: true, name: true, code: true, town: true, address: true },
      })
      createdLocation = loc
    }

    // 5. Server-side OnboardingProgress tracker
    const onboarding = await tx.onboardingProgress.create({
      data: {
        businessId: business.id,
        currentStep: createdLocation ? 3 : 1,
        locationAdded: Boolean(createdLocation),
        percentComplete: createdLocation ? 14 : 0, // 1 of 7 required steps complete
      },
    })

    // 6. Immutable AuditEvent proving tenant provisioning
    await tx.auditEvent.create({
      data: {
        businessId: business.id,
        timestamp: now.toISOString(),
        userName: input.createdByActor || fullName,
        role: input.source === "super_admin" ? "super_admin" : "business_owner",
        siteId: createdLocation?.id ?? null,
        entity: "Business",
        action: "BUSINESS_CREATED",
        previousValue: null,
        newValue: JSON.stringify({
          businessId: business.id,
          businessName: business.name,
          ownerId: owner.id,
          ownerEmail: owner.email,
          firstLocationId: createdLocation?.id ?? null,
          firstLocationName: createdLocation?.name ?? null,
          planCode: subscription.planCode,
          trialDays,
          policyVersion,
          phone: input.phone?.trim() || null,
        }),
        reason: input.source === "super_admin" ? "Provisioned by Super Admin" : "Self-service signup",
        source: input.source,
      },
    })

    return {
      business: {
        id: business.id,
        name: business.name,
        slug: business.slug,
        status: business.status,
        country: business.country,
        timeZone: business.timeZone,
      },
      owner: {
        id: owner.id,
        businessId: business.id,
        name: owner.name,
        firstName: owner.firstName,
        lastName: owner.lastName,
        email: owner.email,
        role: owner.role,
        emailVerifiedAt: owner.emailVerifiedAt,
      },
      firstLocation: createdLocation,
      subscription: {
        id: subscription.id,
        planCode: subscription.planCode,
        status: subscription.status,
        trialEndsAt: subscription.trialEndsAt,
        unitPricePence: subscription.unitPricePence,
        minBillableEmployees: subscription.minBillableEmployees,
        minMonthlyPence: subscription.minMonthlyPence,
      },
      onboarding: {
        id: onboarding.id,
        currentStep: onboarding.currentStep,
        percentComplete: onboarding.percentComplete,
      },
    }
  })

  return result
}
