import { NextResponse } from "next/server"
import {
  getStripeClient,
  handleStripeWebhookEvent,
  isStripeConfigured,
  isStripeWebhookConfigured,
} from "@/lib/stripe"
import { logger } from "@/lib/logger"

/**
 * POST /api/billing/webhook
 * Official Stripe Webhook receiver. Verifies `stripe-signature` against raw body
 * and updates Subscription & Business status atomically.
 */
export async function POST(request: Request) {
  try {
    if (!isStripeConfigured() || !isStripeWebhookConfigured()) {
      return NextResponse.json(
        {
          success: false,
          message: "Stripe webhook secret or API key is not configured.",
        },
        { status: 503 }
      )
    }

    const signature = request.headers.get("stripe-signature")
    if (!signature) {
      return NextResponse.json(
        { success: false, message: "Missing stripe-signature header." },
        { status: 400 }
      )
    }

    const rawBody = await request.text()
    const stripe = getStripeClient()

    let event
    try {
      event = stripe.webhooks.constructEvent(
        rawBody,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET!.trim()
      )
    } catch (err: any) {
      logger.warn("STRIPE_WEBHOOK", `Signature verification failed: ${err?.message}`)
      return NextResponse.json(
        { success: false, message: "Invalid Stripe webhook signature." },
        { status: 400 }
      )
    }

    const result = await handleStripeWebhookEvent(event as any)

    return NextResponse.json({
      received: true,
      eventType: event.type,
      ...result,
    })
  } catch (error: any) {
    logger.error("POST /api/billing/webhook", error)
    return NextResponse.json(
      { success: false, message: "Webhook processing error." },
      { status: 500 }
    )
  }
}
