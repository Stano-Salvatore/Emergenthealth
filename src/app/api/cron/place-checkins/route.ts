import { NextRequest, NextResponse } from "next/server"
import { requireCronSecret } from "@/lib/cron-auth"
import { prisma } from "@/lib/prisma"
import { recordPlaceVisits, DETECTION_LOOKBACK_MIN } from "@/lib/place-visits"
import { checkPlaceOrderPrompts } from "@/lib/place-order-prompts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

// Records visits to saved places from stored GPS points, so being somewhere is
// enough to log it — no app open, no tap.
//
// Runs on the Actions tick with the reminder jobs rather than vercel.json:
// Hobby allows one cron a day, and a daily pass would notice yesterday's
// coffee. The look-back is much longer than the tick so a missed run costs
// nothing, and re-detection can't duplicate — recordPlaceVisits skips a visit
// that already has a check-in near it.

/**
 * Who to look at — anyone whose phone has reported a position recently. Short
 * on purpose: this is only a filter to keep the tick cheap.
 */
const ACTIVE_HOURS = 12

export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req)
  if (denied) return denied

  const now = new Date()
  const active = new Date(now.getTime() - ACTIVE_HOURS * 3600_000)
  // Detection has to reach the START of a stay still in progress, which is a
  // different and much longer window than "who has been moving" — using one
  // value for both truncated long stays and wrote the duplicate check-in that
  // DETECTION_LOOKBACK_MIN exists to prevent.
  const since = new Date(now.getTime() - DETECTION_LOOKBACK_MIN * 60_000)

  // Only users with points in the window — everyone else costs a query for
  // nothing on every tick.
  const rows = await prisma.$queryRaw<{ userId: string }[]>`
    SELECT DISTINCT "userId" FROM "LocationPoint" WHERE "trackedAt" >= ${active}
  `.catch(() => [] as { userId: string }[])

  let created = 0
  let detected = 0
  for (const { userId } of rows) {
    const res = await recordPlaceVisits(userId, since, now).catch(() => ({ created: 0, detected: 0 }))
    created += res.created
    detected += res.detected
    // A stay at a place with saved orders gets one "log it?" question.
    await checkPlaceOrderPrompts(userId).catch(() => 0)
  }

  return NextResponse.json({ ok: true, users: rows.length, detected, created })
}
