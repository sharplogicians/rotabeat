/**
 * Pure client- and server-safe helpers for per-location employee ID prefixes
 * (e.g. Birmingham Branch -> "BIR" -> "BIR-001", "BIR-002", ...).
 */

const GENERIC_WORDS = new Set([
  "branch",
  "location",
  "site",
  "store",
  "shop",
  "cafe",
  "coffee",
  "restaurant",
  "kitchen",
  "bakery",
  "bar",
  "office",
  "hq",
  "outlet",
  "unit",
  "the",
  "and",
  "of",
  "at",
])

export function normalizeLocationCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6)
}

export function isValidLocationCode(code: string): boolean {
  return /^[A-Z0-9]{2,6}$/.test(code)
}

export function suggestLocationCode(name: string, town?: string): string {
  const words = name
    .trim()
    .split(/[\s\-_/]+/)
    .map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean)

  if (words.length >= 3) {
    // e.g. "Bride Leeds Cafe" -> "BLC"
    return normalizeLocationCode(
      words
        .slice(0, 3)
        .map((w) => w[0])
        .join("")
    )
  }

  if (words.length === 2) {
    const secondLower = words[1].toLowerCase()
    if (GENERIC_WORDS.has(secondLower) && words[0].length >= 3) {
      // e.g. "Birmingham Branch" -> "BIR", "Manchester Location" -> "MAN"
      return normalizeLocationCode(words[0].slice(0, 3))
    }
    // e.g. "Leeds North" -> "LEN"
    if (words[0].length >= 2) {
      return normalizeLocationCode(words[0].slice(0, 2) + words[1][0])
    }
    return normalizeLocationCode(words[0] + words[1].slice(0, 2))
  }

  if (words.length === 1 && words[0].length >= 2) {
    return normalizeLocationCode(words[0].slice(0, 3))
  }

  if (town) {
    const townClean = town.toUpperCase().replace(/[^A-Z0-9]/g, "")
    if (townClean.length >= 2) return townClean.slice(0, 3)
  }

  return "LOC"
}

export function formatEmployeeNumber(locationCode: string, seq: number): string {
  const cleanCode = normalizeLocationCode(locationCode) || "LOC"
  const safeSeq = Math.max(1, Math.floor(seq))
  return `${cleanCode}-${String(safeSeq).padStart(3, "0")}`
}
