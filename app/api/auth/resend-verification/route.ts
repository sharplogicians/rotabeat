import { NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { logger } from "@/lib/logger"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { createEmailVerificationToken, DEFAULT_TRIAL_DAYS } from "@/lib/provisioning"
import { sendVerificationEmail } from "@/lib/email-service"

const resendSchema = z
  .object({
    email: z
      .string()
      .transform((v) => v.trim().toLowerCase())
      .pipe(z.string().email("Please enter a valid email address.").max(160)),
  })
  .strict()

/**
 * POST /api/auth/resend-verification
 * Issues a fresh 24-hour verification token (invalidating any prior unused token)
 * and resends the branded verification email. Rate-limited per IP and per email.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)
    const ipLimit = checkRateLimit(`resend-verify:ip:${ip}`, 10, 60 * 60 * 1000)
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "RATE_LIMITED",
          message: "Too many resend requests. Please try again later.",
        },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
      )
    }

    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json({ success: false, message: "Invalid JSON payload." }, { status: 400 })
    }

    const parsed = resendSchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Valid email is required." },
        { status: 400 }
      )
    }

    const email = parsed.data.email

    // Max 3 resend requests per email per hour
    const emailLimit = checkRateLimit(`resend-verify:email:${email}`, 3, 60 * 60 * 1000)
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "RATE_LIMITED",
          message: "You have requested too many verification emails recently. Please wait before trying again.",
        },
        { status: 429, headers: { "Retry-After": String(emailLimit.retryAfterSeconds) } }
      )
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        business: {
          select: { id: true, name: true },
        },
      },
    })

    // Non-enumerating safe response if account does not exist or is already verified
    if (!user || !user.businessId || !user.business) {
      return NextResponse.json({
        success: true,
        message: "If an unverified account exists for this email, a new verification link has been sent.",
      })
    }

    if (user.emailVerifiedAt) {
      return NextResponse.json({
        success: true,
        alreadyVerified: true,
        message: "This email address is already verified. You can sign in directly.",
      })
    }

    const { rawToken } = await createEmailVerificationToken(user.id, "verify_email")
    const emailRes = await sendVerificationEmail({
      toEmail: user.email,
      ownerName: user.name,
      businessName: user.business.name,
      rawToken,
      trialDays: DEFAULT_TRIAL_DAYS,
      businessId: user.business.id,
    })

    if (!emailRes.sent) {
      return NextResponse.json(
        {
          success: false,
          message: emailRes.reason || "Unable to send verification email right now. Please try again later.",
        },
        { status: 503 }
      )
    }

    const devVerifyUrl =
      process.env.NODE_ENV !== "production" && emailRes.simulated
        ? `/verify-email?token=${encodeURIComponent(rawToken)}`
        : undefined

    return NextResponse.json({
      success: true,
      message: "A new verification email has been sent. Please check your inbox.",
      ...(devVerifyUrl ? { devVerifyUrl } : {}),
    })
  } catch (error: any) {
    logger.error("POST /api/auth/resend-verification", error)
    return NextResponse.json(
      { success: false, message: "Unable to resend verification email right now." },
      { status: 500 }
    )
  }
}
