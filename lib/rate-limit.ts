/**
 * Lightweight in-memory sliding-window rate limiter for public auth endpoints
 * (signup, resend-verification, verify-email).
 *
 * Keyed by IP address and/or normalized email. Automatically prunes expired buckets
 * so memory stays bounded.
 */

interface Bucket {
  timestamps: number[]
}

const buckets = new Map<string, Bucket>()
let lastPrune = Date.now()
const PRUNE_INTERVAL_MS = 5 * 60 * 1000

function pruneExpired(now: number, maxWindowMs: number) {
  if (now - lastPrune < PRUNE_INTERVAL_MS) return
  lastPrune = now
  for (const [key, bucket] of buckets.entries()) {
    const active = bucket.timestamps.filter((ts) => now - ts < maxWindowMs)
    if (active.length === 0) {
      buckets.delete(key)
    } else {
      bucket.timestamps = active
    }
  }
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now()
  pruneExpired(now, Math.max(windowMs, 60 * 60 * 1000))

  const existing = buckets.get(key)
  const active = existing
    ? existing.timestamps.filter((ts) => now - ts < windowMs)
    : []

  if (active.length >= limit) {
    const oldest = active[0]
    const retryAfterMs = Math.max(1000, windowMs - (now - oldest))
    buckets.set(key, { timestamps: active })
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    }
  }

  active.push(now)
  buckets.set(key, { timestamps: active })

  return {
    allowed: true,
    remaining: Math.max(0, limit - active.length),
    retryAfterSeconds: 0,
  }
}

/**
 * Extracts best-effort client IP from request headers (Cloudflare / Nginx / Apache / local).
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")
  if (cfIp) return cfIp.trim()
  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) return forwarded.split(",")[0].trim()
  const realIp = request.headers.get("x-real-ip")
  if (realIp) return realIp.trim()
  return "unknown"
}
