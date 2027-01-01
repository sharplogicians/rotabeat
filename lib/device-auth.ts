import { createHmac, timingSafeEqual } from "crypto"
import { prisma } from "@/lib/prisma"

export const DEVICE_TOKEN_HEADER = "x-device-token"

export interface DeviceTokenPayload {
  typ: "rotabeat_device"
  deviceId: string
  businessId: string
  locationId: string
  iat: number
}

export interface VerifiedDeviceContext {
  deviceId: string
  deviceName: string
  businessId: string
  businessName: string
  locationId: string
  locationName: string
  locationCode: string | null
}

function getDeviceTokenSecret(): string {
  const secret = (process.env.DEVICE_TOKEN_SECRET || process.env.SESSION_SECRET || "").trim()
  if (secret) return secret
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL: SESSION_SECRET (or DEVICE_TOKEN_SECRET) must be set in production.")
  }
  return "rotabeat-dev-only-device-secret-do-not-use-in-prod"
}

function b64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url")
}

function b64UrlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8")
}

/**
 * Signs a tamper-proof HMAC-SHA256 deviceToken bound to a single KioskDevice,
 * Business, and Location.
 */
export function createDeviceToken(params: {
  deviceId: string
  businessId: string
  locationId: string
}): string {
  const header = b64UrlEncode(JSON.stringify({ alg: "HS256", typ: "RBDV" }))
  const body = b64UrlEncode(
    JSON.stringify({
      typ: "rotabeat_device",
      deviceId: params.deviceId,
      businessId: params.businessId,
      locationId: params.locationId,
      iat: Date.now(),
    } satisfies DeviceTokenPayload)
  )
  const sig = createHmac("sha256", getDeviceTokenSecret())
    .update(`${header}.${body}`)
    .digest("base64url")
  return `${header}.${body}.${sig}`
}

/**
 * Cryptographically verifies a deviceToken signature and decodes its payload.
 * Returns null if malformed or tampered.
 */
export function verifyDeviceToken(token: string): DeviceTokenPayload | null {
  try {
    const trimmed = token.trim()
    const parts = trimmed.split(".")
    if (parts.length !== 3) return null

    const [header, body, signature] = parts
    const expected = createHmac("sha256", getDeviceTokenSecret())
      .update(`${header}.${body}`)
      .digest("base64url")

    const sigBuf = Buffer.from(signature, "utf8")
    const expBuf = Buffer.from(expected, "utf8")
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return null
    }

    const payload = JSON.parse(b64UrlDecode(body)) as DeviceTokenPayload
    if (
      payload.typ !== "rotabeat_device" ||
      !payload.deviceId ||
      !payload.businessId ||
      !payload.locationId
    ) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

/**
 * Extracts `x-device-token` from headers (or optional fallback string), verifies its
 * HMAC signature, and confirms in MySQL that the KioskDevice, Location, and Business
 * are all still active. Updates `lastActiveAt` asynchronously.
 */
export async function verifyActiveDeviceFromRequest(
  request: Request,
  fallbackToken?: string | null
): Promise<
  | { ok: true; device: VerifiedDeviceContext }
  | { ok: false; status: number; code: string; message: string }
> {
  const rawToken = (request.headers.get(DEVICE_TOKEN_HEADER) || fallbackToken || "").trim()
  if (!rawToken) {
    return {
      ok: false,
      status: 401,
      code: "DEVICE_NOT_PAIRED",
      message: "This device is not paired to a location. Please ask your Site Manager to set up this device.",
    }
  }

  const payload = verifyDeviceToken(rawToken)
  if (!payload) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_DEVICE_TOKEN",
      message: "This device token is invalid or tampered. Please contact your Site Manager.",
    }
  }

  const record = await prisma.kioskDevice.findUnique({
    where: { id: payload.deviceId },
    include: {
      location: {
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          businessId: true,
        },
      },
      business: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
    },
  })

  if (
    !record ||
    record.status !== "active" ||
    record.locationId !== payload.locationId ||
    record.businessId !== payload.businessId
  ) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_DEVICE_TOKEN",
      message: "This device is no longer active or has been revoked. Please contact your Site Manager.",
    }
  }

  if (!record.business || record.business.status === "suspended" || record.business.status === "cancelled") {
    return {
      ok: false,
      status: 403,
      code: "BUSINESS_INACTIVE",
      message: "This business account is currently inactive. Please contact RotaBeat support.",
    }
  }

  if (!record.location || record.location.status !== "active") {
    return {
      ok: false,
      status: 403,
      code: "LOCATION_INACTIVE",
      message: "This location is currently inactive. Please contact your manager.",
    }
  }

  // Non-blocking heartbeat update
  prisma.kioskDevice
    .update({
      where: { id: record.id },
      data: { lastActiveAt: new Date() },
    })
    .catch(() => {})

  return {
    ok: true,
    device: {
      deviceId: record.id,
      deviceName: record.name,
      businessId: record.business.id,
      businessName: record.business.name,
      locationId: record.location.id,
      locationName: record.location.name,
      locationCode: record.location.code ?? null,
    },
  }
}
