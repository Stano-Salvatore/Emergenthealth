import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"

// Gentle warning: the phone's own location has not arrived for more than
// about 6 hours, while the phone was clearly in use (screen turned on).
// Only points uploaded by the Android app are counted.

export const dynamic = "force-dynamic"

const GAP_MS = 6 * 3600_000

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id
  const now = new Date()
  const since = new Date(now.getTime() - GAP_MS)

  const last = await prisma.locationPoint.findFirst({
    where: { userId, source: "app" },
    orderBy: { trackedAt: "desc" },
    select: { trackedAt: true },
  })
  if (!last) return NextResponse.json({ warn: false })

  const ageMs = now.getTime() - last.trackedAt.getTime()
  if (ageMs <= GAP_MS) return NextResponse.json({ warn: false, lastPointAt: last.trackedAt.toISOString() })

  const active = await prisma.phoneEvent.count({
    where: { userId, kind: "screen_on", at: { gte: since } },
  }).catch(() => 0)

  return NextResponse.json({
    warn: active > 0,
    lastPointAt: last.trackedAt.toISOString(),
    hours: Math.round(ageMs / 3600_000),
  })
}
