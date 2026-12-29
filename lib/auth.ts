 import { apiUrl } from '@/lib/api';
import bcrypt from "bcryptjs"


// ─── Password Hashing (12 rounds) ───────────────────────────────────────────

const PASSWORD_SALT_ROUNDS = 12
const PIN_SALT_ROUNDS = 10

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, PASSWORD_SALT_ROUNDS)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  // Handle legacy plaintext passwords during migration period
  if (!hash.startsWith("$2a$") && !hash.startsWith("$2b$")) {
    return plain === hash
  }
  return bcrypt.compare(plain, hash)
}

// ─── PIN Hashing (10 rounds) ────────────────────────────────────────────────

export async function hashPin(plain: string): Promise<string> {
  return bcrypt.hash(plain, PIN_SALT_ROUNDS)
}

export async function verifyPin(plain: string, hash: string): Promise<boolean> {
  // Handle legacy plaintext PINs during migration period
  if (!hash.startsWith("$2a$") && !hash.startsWith("$2b$")) {
    return plain === hash
  }
  return bcrypt.compare(plain, hash)
}

// ─── JWT-like Session Token (HMAC-SHA256, no extra deps) ────────────────────

import { createHmac, randomBytes, timingSafeEqual } from "crypto"

const DEV_FALLBACK_SECRET = "rotabeat-dev-only-secret-set-SESSION_SECRET-in-prod"
const SESSION_DURATION_MS = 12 * 60 * 60 * 1000 // 12 hours

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET
  if (secret && secret.trim().length >= 16) {
    return secret.trim()
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET environment variable must be set (min 16 chars) in production.")
  }
  return DEV_FALLBACK_SECRET
}

export interface SessionPayload {
  userId: string
  role: string
  businessId?: string | null
  locationId: string | null
  userName: string
  sessionVersion?: number
  exp: number
}

function base64UrlEncode(data: string): string {
  return Buffer.from(data).toString("base64url")
}

function base64UrlDecode(data: string): string {
  return Buffer.from(data, "base64url").toString("utf8")
}

export function createSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const secret = getSessionSecret()
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      businessId: payload.businessId ?? null,
      sessionVersion: payload.sessionVersion ?? 0,
      exp: Date.now() + SESSION_DURATION_MS,
    })
  )
  const signature = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url")
  return `${header}.${body}.${signature}`
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const parts = token.split(".")
    if (parts.length !== 3) return null

    const [header, body, signature] = parts
    const secret = getSessionSecret()

    const expectedSig = createHmac("sha256", secret)
      .update(`${header}.${body}`)
      .digest("base64url")

    const sigBuf = Buffer.from(signature, "utf8")
    const expBuf = Buffer.from(expectedSig, "utf8")
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return null
    }

    // Decode and check expiry
    const payload: SessionPayload = JSON.parse(base64UrlDecode(body))
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null

    return payload
  } catch {
    return null
  }
}

// ─── Cookie helpers ─────────────────────────────────────────────────────────

export const SESSION_COOKIE_NAME = "rotabeat_session"

function getCookieDomainDirective(): string {
  const isHttps = process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")
  if (process.env.NODE_ENV !== "production" || !isHttps) return ""
  if (process.env.COOKIE_DOMAIN !== undefined) {
    return process.env.COOKIE_DOMAIN.trim() ? `; Domain=${process.env.COOKIE_DOMAIN.trim()}` : ""
  }
  return "; Domain=.rotabeat.com"
}

export function getSessionCookieHeader(token: string): string {
  const maxAge = SESSION_DURATION_MS / 1000
  const isHttps = process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")
  const secure = process.env.NODE_ENV === "production" && isHttps ? "; Secure" : ""
  const domain = getCookieDomainDirective()
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}${domain}`
}

export function getClearSessionCookieHeader(): string {
  const isHttps = process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")
  const secure = process.env.NODE_ENV === "production" && isHttps ? "; Secure" : ""
  const domain = getCookieDomainDirective()
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}${domain}`
}

// ─── Request Session Extraction ─────────────────────────────────────────────

import { NextRequest } from "next/server"

export function getSessionFromRequest(request: NextRequest): SessionPayload | null {
  const cookie = request.cookies.get(SESSION_COOKIE_NAME)
  if (!cookie?.value) return null
  return verifySessionToken(cookie.value)
}

// ─── Generate Secure Random Token ───────────────────────────────────────────

export function generateResetToken(): string {
  return randomBytes(32).toString("hex")
}
