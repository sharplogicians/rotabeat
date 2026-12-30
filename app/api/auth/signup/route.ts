import { NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { logger } from "@/lib/logger"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import {
  provisionNewBusiness,
  createEmailVerificationToken,
  DEFAULT_TRIAL_DAYS,
  CURRENT_POLICY_VERSION,
} from "@/lib/provisioning"
import { sendVerificationEmail } from "@/lib/email-service"

// Strip control characters and trim whitespace
const cleanText = (val: string) => val.replace(/[\u0000-\u001F\u007F]/g, "").trim()

const firstLocationSchema = z
  .object({
    name: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(2, "Location name must be at least 2 characters.").max(120, "Location name is too long.")),
    address: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(2, "Street address is required.").max(200, "Street address is too long.")),
    town: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(2, "City / Town is required.").max(100, "City / Town is too long.")),
    postalCode: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v ? cleanText(v) : null))
      .refine((v) => !v || v.length <= 20, { message: "Postal code is too long." }),
    phone: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v ? cleanText(v) : null))
      .refine((v) => !v || /^[+\d\s()-]{6,20}$/.test(v), {
        message: "Location phone number must be 6–20 valid characters.",
      }),
  })
  .strict()

const signupSchema = z
  .object({
    businessName: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(2, "Business name must be at least 2 characters.").max(120, "Business name is too long.")),
    location: firstLocationSchema.optional().nullable(),
    ownerFirstName: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(1, "First name is required.").max(60, "First name is too long.")),
    ownerLastName: z
      .string()
      .transform(cleanText)
      .pipe(z.string().min(1, "Last name is required.").max(60, "Last name is too long.")),
    ownerEmail: z
      .string()
      .transform((v) => cleanText(v).toLowerCase())
      .pipe(z.string().email("Please enter a valid work email address.").max(160)),
    phone: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v ? cleanText(v) : null))
      .refine((v) => !v || (/^[+\d\s()-]{6,20}$/.test(v)), {
        message: "Phone number must be 6–20 valid characters.",
      }),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long.")
      .max(128, "Password is too long.")
      .refine((v) => /[A-Z]/.test(v), "Password must contain at least one uppercase letter.")
      .refine((v) => /[a-z]/.test(v), "Password must contain at least one lowercase letter.")
      .refine(
        (v) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(v),
        "Password must contain at least one special character."
      ),
    confirmPassword: z.string(),
    timeZone: z
      .string()
      .optional()
      .default("Europe/London")
      .transform(cleanText)
      .pipe(z.string().min(2).max(64)),
    country: z
      .string()
      .optional()
      .default("UK")
      .transform(cleanText)
      .pipe(z.string().min(2).max(64)),
    termsAccepted: z.literal(true, {
      error: "You must accept the Terms of Service and Privacy Policy.",
    }),
    dpaAccepted: z.literal(true, {
      error: "You must accept the Data Processing Agreement (DPA).",
    }),
  })
  .strict() // Reject unexpected fields such as role, businessId, planCode, status
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })

/**
 * POST /api/auth/signup
 * Option A — Self-Service Business Signup & Atomic Tenant Provisioning
 */
export async function POST(request: Request) {
  try {
    // 1. IP-level rate limit (10 attempts per 15 minutes)
    const ip = getClientIp(request)
    const ipLimit = checkRateLimit(`signup:ip:${ip}`, 10, 15 * 60 * 1000)
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "RATE_LIMITED",
          message: "Too many signup attempts. Please try again shortly.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
        }
      )
    }

    // 2. Parse & strictly validate payload
    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid JSON payload." },
        { status: 400 }
      )
    }

    const parsed = signupSchema.safeParse(rawBody)
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_form"
        if (!fieldErrors[key]) {
          fieldErrors[key] = issue.message
        }
      }
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: Object.values(fieldErrors)[0] || "Please check the form fields and try again.",
          fieldErrors,
        },
        { status: 400 }
      )
    }

    const data = parsed.data

    // 3. Per-email rate limit (5 attempts per 15 minutes)
    const emailLimit = checkRateLimit(`signup:email:${data.ownerEmail}`, 5, 15 * 60 * 1000)
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "RATE_LIMITED",
          message: "Too many attempts for this email address. Please wait before trying again.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(emailLimit.retryAfterSeconds) },
        }
      )
    }

    // 4. Duplicate email check (safe non-leaky message)
    const existingUser = await prisma.user.findUnique({
      where: { email: data.ownerEmail },
      select: { id: true },
    })
    if (existingUser) {
      return NextResponse.json(
        {
          success: false,
          code: "EMAIL_ALREADY_REGISTERED",
          message: "An account with this email address already exists. Please sign in or reset your password.",
          fieldErrors: {
            ownerEmail: "This email address is already registered.",
          },
        },
        { status: 409 }
      )
    }

    // 5. Atomic database provisioning (Business + Owner + OrgSettings + Trial Subscription + OnboardingProgress + AuditEvent)
    const now = new Date()
    const provisioned = await provisionNewBusiness({
      businessName: data.businessName,
      ownerFirstName: data.ownerFirstName,
      ownerLastName: data.ownerLastName,
      ownerEmail: data.ownerEmail,
      phone: data.phone,
      password: data.password,
      country: data.country,
      timeZone: data.timeZone,
      trialDays: DEFAULT_TRIAL_DAYS,
      termsAcceptedAt: now,
      dpaAcceptedAt: now,
      policyVersion: CURRENT_POLICY_VERSION,
      firstLocation: data.location ?? null,
      source: "signup",
    })

    // 6. Post-commit: Generate 24h SHA-256 verification token & dispatch branded email
    let verificationEmailSent = false
    let emailWarning: string | undefined
    let devVerifyUrl: string | undefined

    try {
      const { rawToken } = await createEmailVerificationToken(provisioned.owner.id, "verify_email")
      const emailResult = await sendVerificationEmail({
        toEmail: provisioned.owner.email,
        ownerName: provisioned.owner.name,
        businessName: provisioned.business.name,
        rawToken,
        trialDays: DEFAULT_TRIAL_DAYS,
        businessId: provisioned.business.id,
      })
      verificationEmailSent = emailResult.sent
      if (process.env.NODE_ENV !== "production" && emailResult.simulated) {
        devVerifyUrl = `/verify-email?token=${encodeURIComponent(rawToken)}`
      }
      if (!emailResult.sent) {
        emailWarning = emailResult.reason || "Verification email could not be delivered right now. Please use Resend Email."
      }
    } catch (emailErr: any) {
      logger.error("POST /api/auth/signup email dispatch error", emailErr)
      emailWarning = "Your account was created, but we could not send the verification email. Please click Resend Email."
    }

    logger.info("AUTH_SIGNUP", `Provisioned new business: ${provisioned.business.name}`, {
      businessId: provisioned.business.id,
      ownerId: provisioned.owner.id,
    })

    return NextResponse.json(
      {
        success: true,
        message: verificationEmailSent
          ? "Account created! Please check your email to verify your address and start your 7-day free trial."
          : "Account created! Please click 'Resend Verification Email' to verify your email address.",
        verificationEmailSent,
        ...(devVerifyUrl ? { devVerifyUrl } : {}),
        ...(emailWarning ? { warning: emailWarning } : {}),
        business: provisioned.business,
        firstLocation: provisioned.firstLocation,
        owner: {
          id: provisioned.owner.id,
          name: provisioned.owner.name,
          email: provisioned.owner.email,
          role: provisioned.owner.role,
        },
        subscription: {
          planCode: provisioned.subscription.planCode,
          status: provisioned.subscription.status,
          trialDays: DEFAULT_TRIAL_DAYS,
          trialEndsAt: provisioned.subscription.trialEndsAt,
        },
      },
      { status: 201 }
    )
  } catch (error: any) {
    // Handle race-condition unique constraint on User.email cleanly
    if (error?.code === "P2002") {
      return NextResponse.json(
        {
          success: false,
          code: "EMAIL_ALREADY_REGISTERED",
          message: "An account with this email address already exists. Please sign in or reset your password.",
        },
        { status: 409 }
      )
    }

    logger.error("POST /api/auth/signup", error)
    return NextResponse.json(
      {
        success: false,
        message: "Unable to complete registration right now. Please try again.",
      },
      { status: 500 }
    )
  }
}
