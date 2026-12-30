import { NextResponse } from "next/server"
import crypto from "crypto"
import bcrypt from "bcryptjs"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

function isAuthorized(request: Request): boolean {
  const expected = (
    process.env.SUPER_ADMIN_SETUP_KEY ||
    process.env.CRON_SECRET ||
    ""
  ).trim()
  if (!expected) return false

  const { searchParams } = new URL(request.url)
  const keyParam = searchParams.get("key")?.trim() || ""
  const headerKey = request.headers.get("x-setup-key")?.trim() || ""
  const candidate = keyParam || headerKey
  if (!candidate) return false

  const a = Buffer.from(candidate)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

function generateStrongPassword(length = 24): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
  const lower = "abcdefghijkmnopqrstuvwxyz"
  const digits = "23456789"
  const symbols = "!@#$%^&*-_=+?"
  const all = upper + lower + digits + symbols

  const pick = (charset: string) => charset[crypto.randomInt(0, charset.length)]
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)]

  while (chars.length < length) {
    chars.push(pick(all))
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join("")
}

/**
 * GET /api/admin/setup-super-admin?key=<CRON_SECRET>&email=superadmin@rotabeat.com
 *
 * One-time bootstrap endpoint to create the FIRST Super Admin account on
 * environments without shell access (e.g., GoDaddy Node.js App Hosting).
 *
 * Security controls:
 * - Requires SUPER_ADMIN_SETUP_KEY or CRON_SECRET env var (no hardcoded key).
 * - Refuses (409) if ANY super_admin user already exists in the database.
 * - Generates a CSPRNG 24-character password (bcrypt 12 rounds) and returns it once.
 * - Sets Cache-Control: no-store to prevent caching credentials.
 * - Delete this route file after initial production setup is complete.
 */
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store, no-cache, must-revalidate" }

  if (!isAuthorized(request)) {
    return NextResponse.json(
      {
        success: false,
        message: "Unauthorized. Provide ?key=<your CRON_SECRET or SUPER_ADMIN_SETUP_KEY>.",
      },
      { status: 401, headers }
    )
  }

  try {
    // One-time lock: refuse if a super_admin already exists
    const existingSuperAdmin = await prisma.user.findFirst({
      where: { role: "super_admin" },
      select: { id: true, email: true, status: true },
    })

    if (existingSuperAdmin) {
      return NextResponse.json(
        {
          success: false,
          code: "ALREADY_EXISTS",
          message:
            "A Super Admin account already exists. For security, this one-time setup endpoint is locked.",
          email: existingSuperAdmin.email,
        },
        { status: 409, headers }
      )
    }

    const { searchParams } = new URL(request.url)
    const email = (searchParams.get("email") || "superadmin@rotabeat.com")
      .trim()
      .toLowerCase()
    const name = (searchParams.get("name") || "RotaBeat Super Admin").trim()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, message: "Invalid email address." },
        { status: 400, headers }
      )
    }

    const existingEmail = await prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    })

    if (existingEmail) {
      return NextResponse.json(
        {
          success: false,
          code: "EMAIL_IN_USE",
          message: `The email ${email} is already registered to another account (${existingEmail.role}). Pass a different ?email=... parameter.`,
        },
        { status: 409, headers }
      )
    }

    const [firstName, ...rest] = name.split(/\s+/)
    const lastName = rest.join(" ") || "Admin"
    const rawPassword = generateStrongPassword(24)
    const passwordHash = await bcrypt.hash(rawPassword, 12)
    const now = new Date()

    const user = await prisma.user.create({
      data: {
        businessId: null,
        name,
        firstName,
        lastName,
        email,
        username: null,
        passwordHash,
        role: "super_admin",
        status: "active",
        avatarInitials: "SA",
        emailVerifiedAt: now,
        sessionVersion: 0,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
      },
    })

    await prisma.auditEvent.create({
      data: {
        businessId: null,
        timestamp: now.toISOString(),
        userName: "One-Time Setup Endpoint",
        role: "super_admin",
        siteId: null,
        entity: "User",
        action: "SUPER_ADMIN_PROVISIONED",
        previousValue: null,
        newValue: JSON.stringify({ userId: user.id, email: user.email }),
        reason: "Initial production Super Admin created via /api/admin/setup-super-admin",
        source: "api",
      },
    })

    return NextResponse.json(
      {
        success: true,
        message:
          "Super Admin created! Save these credentials now (this password is only shown once). Sign in at /login under Owner / Manager.",
        credentials: {
          loginUrl: "/login",
          email: user.email,
          password: rawPassword,
          role: user.role,
        },
        nextStep:
          "For security, remove app/api/admin/setup-super-admin/route.ts and app/api/admin/sync-db/route.ts in your next deploy.",
      },
      { status: 201, headers }
    )
  } catch (error: any) {
    console.error("[SETUP_SUPER_ADMIN_ERROR]", error)
    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to create Super Admin account.",
      },
      { status: 500, headers }
    )
  }
}
