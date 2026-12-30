import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser, enforceSiteAccess, enforceBusinessActive } from "@/lib/auth-guard"
import { enforceActiveSubscription } from "@/lib/subscription-guard"
import { sendRotaPublishedEmails } from "@/lib/rota-email"

// GET /api/rota?siteId=...&weekStart=...
export async function GET(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const { searchParams } = new URL(request.url)
    const rawSiteId = searchParams.get("siteId")
    const weekStart = searchParams.get("weekStart")

    if (!rawSiteId || !weekStart) {
      return NextResponse.json(
        { success: false, message: "siteId and weekStart are required." },
        { status: 400 }
      )
    }

    let siteId = rawSiteId
    try {
      siteId = enforceSiteAccess(user, rawSiteId) || rawSiteId
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const tenantSite = await prisma.location.findFirst({
      where: { id: siteId, businessId: user.businessId },
      select: { id: true },
    })
    if (!tenantSite) {
      return NextResponse.json({ success: false, message: "Location not found." }, { status: 404 })
    }

    let rota = await prisma.rota.findUnique({
      where: {
        siteId_weekStart: { siteId, weekStart },
      },
    })

    if (!rota) {
      // Default auto-creation as draft
      rota = await prisma.rota.create({
        data: {
          businessId: user.businessId,
          siteId,
          weekStart,
          status: "draft",
        },
      })
    }

    return NextResponse.json({ success: true, rota })
  } catch (error: any) {
    console.error("GET /api/rota error:", error)
    return NextResponse.json(
      { success: false, message: "Failed to fetch rota details." },
      { status: 500 }
    )
  }
}

// POST /api/rota — Update Rota status (draft, published, locked)
export async function POST(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    try {
      await enforceBusinessActive(user)
      await enforceActiveSubscription(user)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const body = await request.json()
    const { siteId, weekStart, status, createdBy } = body

    if (!siteId || !weekStart || !status) {
      return NextResponse.json(
        { success: false, message: "siteId, weekStart, and status are required." },
        { status: 400 }
      )
    }

    try {
      enforceSiteAccess(user, siteId)
    } catch (err: any) {
      if (err instanceof Response || (err && err.status)) return err
    }

    const tenantSite = await prisma.location.findFirst({
      where: { id: siteId, businessId: user.businessId },
      select: { id: true },
    })
    if (!tenantSite) {
      return NextResponse.json({ success: false, message: "Location not found." }, { status: 404 })
    }

    // Require billing card on file before publishing a rota during the 7-day free trial
    // (No charge is taken today — Stripe only charges automatically after the trial ends.)
    if (status === "published" && user.role !== "super_admin") {
      const sub = await prisma.subscription.findUnique({
        where: { businessId: user.businessId },
        select: {
          status: true,
          trialEndsAt: true,
          paymentMethodAttached: true,
          stripeSubscriptionId: true,
          unitPricePence: true,
        },
      })

      const hasCard = Boolean(sub?.paymentMethodAttached || sub?.stripeSubscriptionId)
      if (sub && sub.status === "trial" && !hasCard) {
        const activeEmployees = await prisma.employee.count({
          where: { businessId: user.businessId, status: "active" },
        })
        const unitPricePence = sub.unitPricePence || 400
        return NextResponse.json(
          {
            success: false,
            code: "PAYMENT_METHOD_REQUIRED",
            billingUrl: "/billing",
            trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
            activeEmployees,
            unitPricePence,
            estimatedMonthlyPence: activeEmployees * unitPricePence,
            message:
              "Please add your payment card before publishing your rota. £0.00 is charged today — billing only starts after your 7-day free trial ends.",
          },
          { status: 402 }
        )
      }
    }

    const updateData: any = { status, businessId: user.businessId }
    if (status === "published") {
      updateData.publishedAt = new Date()
    } else if (status === "locked") {
      updateData.lockedAt = new Date()
    }

    const rota = await prisma.rota.upsert({
      where: {
        siteId_weekStart: { siteId, weekStart },
      },
      update: updateData,
      create: {
        businessId: user.businessId,
        siteId,
        weekStart,
        status,
        createdBy: createdBy || user.userName,
        ...(status === "published" ? { publishedAt: new Date() } : {}),
        ...(status === "locked" ? { lockedAt: new Date() } : {}),
      },
    })

    // If rota is published, mark onboarding step 6 and send schedule emails
    if (status === "published") {
      await prisma.onboardingProgress
        .updateMany({
          where: { businessId: user.businessId },
          data: { firstRotaPublished: true },
        })
        .catch(() => {})
      try {
        await sendRotaPublishedEmails(siteId, weekStart)
      } catch (emailErr) {
        console.error("Non-blocking error dispatching rota publish emails:", emailErr)
      }
    }

    return NextResponse.json({ success: true, rota })
  } catch (error: any) {
    console.error("POST /api/rota error:", error)
    return NextResponse.json(
      { success: false, message: error.message || "Failed to update rota status." },
      { status: 500 }
    )
  }
}
