import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { userToday } from "@/lib/user-timezone"
import { INTENTION_OUTCOMES } from "@/lib/checkin-mode"
import { closeIntention, parseOutcome } from "@/lib/intention"
import { markHealthDataChanged } from "@/lib/insights-invalidate"

async function getStreak(userId: string, todayStr: string): Promise<number> {
  // Fetch last 60 dates with check-ins, walk backwards from today
  const rows = await prisma.$queryRaw<{ date: string }[]>`
    SELECT "date" FROM "MorningCheckIn"
    WHERE "userId" = ${userId} AND "date" <= ${todayStr}
    ORDER BY "date" DESC
    LIMIT 60
  `
  const dates = new Set(rows.map(r => r.date))
  let streak = 0
  const cursor = new Date(todayStr)
  while (true) {
    const d = cursor.toISOString().slice(0, 10)
    if (!dates.has(d)) break
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const clientDate = new URL(req.url).searchParams.get("date")
  const today = clientDate && /^\d{4}-\d{2}-\d{2}$/.test(clientDate)
    ? clientDate
    : await userToday(session.user.id)


  const rows = await prisma.$queryRaw<{
    id: string
    userId: string
    date: string
    energy: number
    mood: number
    intention: string | null
    waterGoalMl: number
    createdAt: Date
  }[]>`
    SELECT * FROM "MorningCheckIn"
    WHERE "userId" = ${session.user.id} AND "date" = ${today}
    LIMIT 1
  `

  const streak = await getStreak(session.user.id, today)

  return NextResponse.json({ checkin: rows[0] ?? null, streak })
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { energy, mood, intention, waterGoalMl, date } = await req.json()
  const today = date ?? await userToday(session.user.id)
  const id = `mci_${session.user.id}_${today}`


  await prisma.$executeRaw`
    INSERT INTO "MorningCheckIn" ("id", "userId", "date", "energy", "mood", "intention", "waterGoalMl")
    VALUES (${id}, ${session.user.id}, ${today}, ${energy}, ${mood}, ${intention ?? null}, ${waterGoalMl ?? 2000})
    ON CONFLICT ("userId", "date") DO UPDATE SET
      "energy"      = EXCLUDED."energy",
      "mood"        = EXCLUDED."mood",
      "intention"   = EXCLUDED."intention",
      "waterGoalMl" = EXCLUDED."waterGoalMl"
  `

  const rows = await prisma.$queryRaw<{
    id: string
    userId: string
    date: string
    energy: number
    mood: number
    intention: string | null
    waterGoalMl: number
    createdAt: Date
  }[]>`
    SELECT * FROM "MorningCheckIn" WHERE "id" = ${id}
  `

  const streak = await getStreak(session.user.id, today)

  void markHealthDataChanged(session.user.id)

  return NextResponse.json({ ok: true, checkin: rows[0], streak })
}

// The evening's answer to the morning's intention. Its own verb rather than a
// field on POST: POST replaces the whole check-in, and an evening tap must
// never be able to overwrite the morning's energy and mood with defaults.
export async function PATCH(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({})) as { outcome?: unknown; note?: unknown; date?: unknown }
  const outcome = parseOutcome(body.outcome)
  if (!outcome) {
    return NextResponse.json({ error: `outcome must be one of ${INTENTION_OUTCOMES.join(", ")}` }, { status: 400 })
  }
  const note = typeof body.note === "string" ? body.note : null
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
    ? body.date
    : await userToday(session.user.id)

  if (!(await closeIntention(session.user.id, date, outcome, note))) {
    return NextResponse.json({ error: "No intention was set that morning" }, { status: 404 })
  }
  void markHealthDataChanged(session.user.id)
  return NextResponse.json({ ok: true, date, outcome })
}
