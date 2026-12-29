import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getApiUser } from "@/lib/auth-guard"

// POST /api/notifications/read — Mark tenant-scoped notifications as read in DB
export async function POST(request: Request) {
  try {
    const user = getApiUser(request)
    if (!user || !user.businessId) {
      return NextResponse.json(
        { success: false, message: "Authentication with business context required." },
        { status: 401 }
      )
    }

    const body = await request.json()
    const { notificationId, markAll } = body

    const baseWhere: any = { businessId: user.businessId }
    if (user.role === "manager" && user.locationId) {
      baseWhere.siteId = user.locationId
    } else if (user.role === "employee") {
      baseWhere.OR = [{ recipientUserId: user.id }, { employeeId: user.id }]
    }

    if (markAll) {
      await prisma.appNotification.updateMany({
        where: baseWhere,
        data: { read: true },
      })
    } else if (notificationId) {
      await prisma.appNotification.updateMany({
        where: { ...baseWhere, id: notificationId },
        data: { read: true },
      })
    }

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error("POST /api/notifications/read error:", error)
    return NextResponse.json({ success: false, message: error.message }, { status: 500 })
  }
}
