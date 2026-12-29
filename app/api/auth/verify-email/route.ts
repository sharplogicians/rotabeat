import { NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { logger } from "@/lib/logger"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { hashVerificationToken } from "@/lib/provisioning"

const verifySchema = z
  .object({
    token: z.string().trim().min(16, "Invalid verification token.").max(256),
  })
  .strict()

/**
 * POST /api/auth/verify-email
 * Scanner-safe email verification endpoint.
 * Hashes the submitted raw token (SHA-256), verifies it is unused and unexpired,
 * and atomically marks User.emailVerifiedAt, Business.status = "trial", and token.usedAt.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)
    const limit = checkRateLimit(`verify-email:ip:${ip}`, 20, 15 * 60 * 1000)
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, code: "RATE_LIMITED", message: "Too many verification attempts. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      )
    }

    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json({ success: false, message: "Invalid JSON payload." }, { status: 400 })
    }

    const parsed = verifySchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "INVALID_TOKEN", message: "Verification link is invalid." },
        { status: 400 }
      )
    }

    const tokenHash = hashVerificationToken(parsed.data.token)
    const now = new Date()

    const tokenRecord = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            businessId: true,
            emailVerifiedAt: true,
          },
        },
      },
    })

    if (!tokenRecord || tokenRecord.purpose !== "verify_email") {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_TOKEN",
          message: "This verification link is invalid or has already been replaced. Please request a new email.",
        },
        { status: 400 }
      )
    }

    if (tokenRecord.usedAt) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_ALREADY_USED",
          message: "This verification link has already been used. You can sign in to your account.",
        },
        { status: 400 }
      )
    }

    if (tokenRecord.expiresAt <= now) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_EXPIRED",
          message: "This verification link has expired. Please request a new verification email.",
        },
        { status: 400 }
      )
    }

    // Atomic conditional claim + user/business activation
    const claimed = await prisma.$transaction(async (tx) => {
      const updated = await tx.emailVerificationToken.updateMany({
        where: {
          id: tokenRecord.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      })

      if (updated.count === 0) {
        return false
      }

      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { emailVerifiedAt: now },
      })

      if (tokenRecord.user.businessId) {
        await tx.business.updateMany({
          where: {
            id: tokenRecord.user.businessId,
            status: "pending_verification",
          },
          data: { status: "trial" },
        })
      }

      await tx.auditEvent.create({
        data: {
          businessId: tokenRecord.user.businessId,
          timestamp: now.toISOString(),
          userName: tokenRecord.user.name,
          role: tokenRecord.user.role,
          siteId: null,
          entity: "User",
          action: "EMAIL_VERIFIED",
          previousValue: null,
          newValue: JSON.stringify({
            userId: tokenRecord.user.id,
            email: tokenRecord.user.email,
          }),
          reason: "Owner verified email via token link",
          source: "web",
        },
      })

      return true
    })

    if (!claimed) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_ALREADY_USED",
          message: "This verification link has already been used or expired.",
        },
        { status: 400 }
      )
    }

    logger.info("AUTH_EMAIL_VERIFIED", `Email verified for ${tokenRecord.user.email}`, {
      userId: tokenRecord.user.id,
      businessId: tokenRecord.user.businessId,
    })

    return NextResponse.json({
      success: true,
      message: "Your email has been verified! You can now sign in to start your 7-day free trial.",
      email: tokenRecord.user.email,
    })
  } catch (error: any) {
    logger.error("POST /api/auth/verify-email", error)
    return NextResponse.json(
      { success: false, message: "Unable to verify email right now. Please try again." },
      { status: 500 }
    )
  }
}
