/**
 * Safe CLI script to create or rotate a RotaBeat Super Admin account.
 * NEVER hardcode Super Admin credentials inside application source code.
 *
 * Usage:
 *   $env:SUPER_ADMIN_EMAIL="superadmin@rotabeat.com"
 *   $env:SUPER_ADMIN_NAME="RotaBeat Super Admin"
 *   $env:SUPER_ADMIN_PASSWORD="..."   # optional — auto-generates strong 24-char password if omitted
 *   npx tsx scripts/create-super-admin.ts
 */
import crypto from "crypto"
import bcrypt from "bcryptjs"
import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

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

  // Fisher-Yates shuffle using CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join("")
}

async function main() {
  const email = (process.env.SUPER_ADMIN_EMAIL || "superadmin@rotabeat.com").trim().toLowerCase()
  const name = (process.env.SUPER_ADMIN_NAME || "RotaBeat Super Admin").trim()
  const [firstName, ...rest] = name.split(" ")
  const lastName = rest.join(" ") || "Admin"

  const rawPassword = process.env.SUPER_ADMIN_PASSWORD?.trim() || generateStrongPassword(24)
  if (rawPassword.length < 14) {
    throw new Error("SUPER_ADMIN_PASSWORD must be at least 14 characters long.")
  }

  const passwordHash = await bcrypt.hash(rawPassword, 12)
  const now = new Date()

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      businessId: null,
      name,
      firstName,
      lastName,
      role: "super_admin",
      status: "active",
      passwordHash,
      emailVerifiedAt: now,
      sessionVersion: { increment: 1 },
    },
    create: {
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
      emailVerifiedAt: true,
    },
  })

  await prisma.auditEvent.create({
    data: {
      businessId: null,
      timestamp: now.toISOString(),
      userName: "CLI Provisioner",
      role: "super_admin",
      siteId: null,
      entity: "User",
      action: "SUPER_ADMIN_PROVISIONED",
      previousValue: null,
      newValue: JSON.stringify({ userId: user.id, email: user.email }),
      reason: "Created/rotated via scripts/create-super-admin.ts",
      source: "cli",
    },
  })

  console.log("SUPER_ADMIN_READY")
  console.log(
    JSON.stringify(
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        password: rawPassword,
      },
      null,
      2
    )
  )
}

main()
  .catch((err) => {
    console.error("Failed to create Super Admin:", err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
