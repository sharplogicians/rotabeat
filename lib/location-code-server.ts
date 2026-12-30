import type { Prisma, PrismaClient } from "@prisma/client"
import { normalizeLocationCode, suggestLocationCode } from "@/lib/location-code"

type DbClient = PrismaClient | Prisma.TransactionClient

/**
 * Generates a unique uppercase location code within a single business.
 * Example: "BIR", or "BIR2", "BIR3" if "BIR" is already taken in the same business.
 */
export async function generateUniqueLocationCode(
  db: DbClient,
  businessId: string,
  name: string,
  town?: string,
  preferredCode?: string | null,
  excludeLocationId?: string
): Promise<string> {
  const baseRaw = preferredCode
    ? normalizeLocationCode(preferredCode)
    : suggestLocationCode(name, town)
  const base = baseRaw.length >= 2 ? baseRaw : "LOC"

  const existing = await db.location.findMany({
    where: {
      businessId,
      code: { not: null },
      ...(excludeLocationId ? { NOT: { id: excludeLocationId } } : {}),
    },
    select: { code: true },
  })
  const taken = new Set(existing.map((l) => (l.code || "").toUpperCase()))

  if (!taken.has(base)) return base

  for (let i = 2; i < 999; i++) {
    const suffix = String(i)
    const candidate = `${base.slice(0, Math.max(2, 6 - suffix.length))}${suffix}`
    if (!taken.has(candidate)) return candidate
  }

  return `${base.slice(0, 2)}${Date.now().toString(36).toUpperCase().slice(-4)}`
}
