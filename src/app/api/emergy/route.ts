import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { userDay } from "@/lib/user-timezone"
import { localTimeStr, zonedDayRange } from "@/lib/local-date"
import { NextResponse } from "next/server"
import { computeXp, getLevel } from "@/lib/xp"
import { sumHydration, HYDRATING_TYPES } from "@/lib/hydration"
import { DAY_TURNS_AT_HOUR } from "@/lib/checkin-mode"

export type EmergyState = "thriving" | "happy" | "okay" | "tired" | "wilting" | "screaming"

// Emergy's short status lines: calm, friendly, sentence case, no emoji.
const SCREAM_WATER = [
  "No water logged yet today. A glass now would help.",
  "Nothing to drink logged yet today. Want to add a glass?",
  "It's been a while with no water logged. A glass now would help.",
]
const SCREAM_HABITS = [
  "Some of today's habits are still open, whenever you have a moment.",
  "A few habits are still open today. There's still time for them.",
  "Today's habits aren't finished yet. One now would be a nice start.",
]
const HAPPY_MSG = [
  "You're doing well today.",
  "Things look good today, for both of us.",
  "Your streaks are going nicely.",
  "Good sleep last night.",
  "Your water intake looks great today.",
]
const TIRED_MSG = [
  "Maybe go to bed a little earlier tonight?",
  "Your sleep looked a bit rough. An easier evening might help.",
  "We could both use some rest.",
]
const OKAY_MSG = [
  "Hey, how are you doing today?",
  "Don't forget to drink some water.",
  "Your habits are waiting for you.",
  "I believe in you today.",
  "Small steps still count.",
]

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const { timezone, dateColumn, start } = await userDay(userId)

  // The wall-clock hour drives two things below: the screaming thresholds,
  // and — new — which day is being judged at all.
  const hourNow = Number(localTimeStr(timezone).slice(0, 2))

  // Before five in the morning, the day being lived is still yesterday.
  //
  // At 23:58 the avatar was thriving on a full day of water, habits and a
  // 5/5 mood; at 00:05, seven minutes later, it was grey — because midnight
  // reset every counter to zero and the empty ledger averaged out as
  // "tired". Nobody's evening ends at midnight, and a companion that slumps
  // the moment the date changes reads as sulking at exactly the wrong
  // moment. Until 05:00 local — before anyone's day has honestly started —
  // the scores are yesterday's, the day that is still being lived. The
  // screaming thresholds are wall-clock-gated at 16:00 and 21:00, so they
  // cannot fire in that window either way.
  let today = dateColumn
  let dayStart = start
  if (hourNow < DAY_TURNS_AT_HOUR) {
    const y = new Date(dateColumn.getTime() - 24 * 60 * 60 * 1000)
    const yStr = y.toISOString().slice(0, 10)
    today = new Date(yStr + "T00:00:00Z")
    dayStart = zonedDayRange(timezone, yStr).start
  }

  const [[todayHealth, todayWater, todayHabitsDone, totalHabits], xpBreakdown] = await Promise.all([
    Promise.all([
      prisma.healthLog.findFirst({
        where: { userId, date: { gte: today } },
        // Ascending, and not as a nicety: pre-dawn the window spans two days,
        // and the one with a whole night's scores in it is the earlier one —
        // findFirst without an order would pick whichever the planner felt
        // like, which is the same avatar flickering between moods on refresh.
        orderBy: { date: "asc" },
        select: { sleepScore: true, readinessScore: true },
      }).catch(() => null),
      prisma.intakeLog.findMany({
        where: { userId, type: { in: HYDRATING_TYPES }, loggedAt: { gte: dayStart } },
        select: { amountMl: true, type: true },
      }).catch(() => [] as { amountMl: number; type: string }[]),
      prisma.habitCompletion.count({ where: { userId, date: { gte: today } } }).catch(() => 0),
      prisma.habit.count({ where: { userId, isArchived: false } }).catch(() => 0),
    ]),
    computeXp(userId),
  ])

  const xp = xpBreakdown.total
  const levelInfo = getLevel(xp)

  const waterMl    = sumHydration(todayWater)
  const sleepScore = todayHealth?.sleepScore ?? null
  const readiness  = todayHealth?.readinessScore ?? null
  const habitsPct  = totalHabits > 0 ? (todayHabitsDone / totalHabits) * 100 : null
  // The screaming thresholds are wall-clock hours — the user's wall clock.
  const hour       = hourNow

  // ── Determine state ────────────────────────────────────────────────────
  let state: EmergyState
  let message: string

  const screamWater  = hour >= 16 && waterMl < 300
  const screamHabits = hour >= 21 && habitsPct !== null && habitsPct < 50

  if (screamWater) {
    state = "screaming"; message = pick(SCREAM_WATER)
  } else if (screamHabits) {
    state = "screaming"; message = pick(SCREAM_HABITS)
  } else {
    const scores = [
      sleepScore ?? 64,
      readiness  ?? 64,
      waterMl >= 1500 ? 88 : waterMl >= 800 ? 72 : waterMl >= 300 ? 56 : 38,
      habitsPct ?? 60,
    ]
    const avg = scores.reduce((a, b) => a + b) / scores.length

    if      (avg >= 78) { state = "thriving"; message = pick(HAPPY_MSG) }
    else if (avg >= 65) { state = "happy";    message = pick(HAPPY_MSG)  }
    else if (avg >= 52) { state = "okay";     message = pick(OKAY_MSG)   }
    else if (avg >= 40) { state = "tired";    message = pick(TIRED_MSG)  }
    else                { state = "wilting";  message = pick(TIRED_MSG)  }
  }

  return NextResponse.json({
    state,
    message,
    waterMl,
    sleepScore,
    readinessScore: readiness,
    habitsDone: todayHabitsDone,
    totalHabits,
    habitsPct,
    xp,
    level: levelInfo.level,
    levelName: levelInfo.levelName,
    levelEmoji: levelInfo.levelEmoji,
    minXp: levelInfo.minXp,
    nextXp: levelInfo.nextXp,
    progress: levelInfo.progress,
    xpToNext: levelInfo.xpToNext,
    xpBreakdown,
  })
}
