import type { Metadata } from "next"
import { scoreText } from "@/lib/score-color"
export const metadata: Metadata = { title: "This Week" }

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { format } from "date-fns"
import { addDaysISO, localDateStr, zonedDayRange } from "@/lib/local-date"
import { getUserTimezone } from "@/lib/user-timezone"
import { WeekReviewAI } from "@/components/dashboard/WeekReviewAI"
import { MoodPatterns, MoodFace } from "@/components/dashboard/MoodPatterns"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import {
  Moon, Footprints, Activity, Shield, CheckSquare, Droplets, Timer, TrendingUp, TrendingDown, Minus,
} from "lucide-react"
import { getGoals } from "@/lib/goals"
import { hydrationMl } from "@/lib/hydration"
import { loadMoodSeries } from "@/lib/mood-series"
import { weekTally } from "@/lib/habit-schedule"
import { getVacationWindow, makeIsFrozen } from "@/lib/streak"
import { sleepDebtHours, weeklySleepDebt } from "@/lib/sleep-rhythm"
import { wearableNights } from "@/lib/week-nights"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { Sunrise } from "lucide-react"

// The goals a user actually set, not three numbers chosen here. At 47 kg a
// fixed 2 L target is not the same ask as it is at 90 kg, and the app already
// knows the difference — it was only this page that didn't.

function avg(arr: (number | null)[]) {
  const v = arr.filter((x): x is number => x != null)
  return v.length ? v.reduce((a,b) => a+b, 0) / v.length : null
}

function TrendArrow({ current, prev, higherIsBetter = true }: {
  current: number | null; prev: number | null; higherIsBetter?: boolean
}) {
  if (!current || !prev) return <Minus className="h-3 w-3 text-muted-foreground" />
  const pct = ((current - prev) / prev) * 100
  const up = pct > 1
  const down = pct < -1
  const good = higherIsBetter ? up : down
  if (!up && !down) return <Minus className="h-3 w-3 text-muted-foreground" />
  if (up) return <TrendingUp className={`h-3 w-3 ${good ? "text-green-400 log-good" : "text-red-400 log-off"}`} />
  return <TrendingDown className={`h-3 w-3 ${good ? "text-green-400 log-good" : "text-red-400 log-off"}`} />
}

export default async function WeekPage() {
  const session = await auth()
  if (!session?.user?.id) return null
  const userId = session.user.id

  // The user's week, not the server's. `startOfWeek(new Date())` on Vercel
  // is UTC: for two hours after every Bratislava midnight "today" was still
  // yesterday, and on a Monday the page showed LAST week as this one until
  // 02:00. The date columns take UTC-midnight dates; the timestamp columns
  // take the instant the user's Monday actually began.
  const timezone = await getUserTimezone(userId)
  const todayStr = localDateStr(timezone)
  const dowFromMonday = (new Date(todayStr + "T12:00:00Z").getUTCDay() + 6) % 7
  const weekStartStr = addDaysISO(todayStr, -dowFromMonday)
  const dateCol = (day: string) => new Date(day + "T00:00:00Z")
  const today = dateCol(todayStr)
  const weekStart = dateCol(weekStartStr)
  const prevWeekStart = dateCol(addDaysISO(weekStartStr, -7))
  const prevWeekEnd = dateCol(addDaysISO(weekStartStr, -1))
  const weekStartAt = zonedDayRange(timezone, weekStartStr).start
  const now = new Date()

  const goals = await getGoals(userId)
  const SLEEP_GOAL_H = goals.sleepH
  const STEP_GOAL = goals.steps
  const WATER_GOAL = goals.waterMl

  const [thisWeekLogs, prevWeekLogs, thisWeekHabits, thisWeekIntake, thisWeekFocus, moodSeries, checkinRows, vacation] = await Promise.all([
    prisma.healthLog.findMany({
      where: { userId, date: { gte: weekStart, lte: today } },
      orderBy: { date: "asc" },
      select: {
        date: true, sleepDuration: true, steps: true, restingHR: true,
        readinessScore: true, hrv: true, spo2: true, activityScore: true,
        activeMinutes: true, weight: true,
      },
    }),
    prisma.healthLog.findMany({
      where: { userId, date: { gte: prevWeekStart, lte: prevWeekEnd } },
      orderBy: { date: "asc" },
      select: {
        date: true, sleepDuration: true, steps: true, readinessScore: true,
        hrv: true, activityScore: true,
      },
    }),
    prisma.habit.findMany({
      where: { userId, isArchived: false },
      include: {
        completions: { where: { date: { gte: weekStart, lte: today } }, select: { date: true } },
        skips: { where: { date: { gte: weekStart, lte: today } }, select: { date: true } },
      },
    }),
    // Every drink, not just the ones typed "water". lib/hydration exists
    // because filtering on that one type scored a litre of coffee as zero;
    // this page was still doing it, so a week that ran on coffee and mate
    // reported a fraction of what was actually drunk.
    prisma.intakeLog.findMany({
      where: { userId, loggedAt: { gte: weekStartAt, lte: now } },
      select: { amountMl: true, loggedAt: true, type: true },
    }).catch(() => [] as { amountMl: number; loggedAt: Date; type: string }[]),
    prisma.focusSession.findMany({
      where: { userId, type: "focus", endedAt: { gte: weekStartAt, lte: now } },
      select: { durationMin: true },
    }).catch(() => [] as { durationMin: number }[]),
    // Both tables, the check-in winning — see lib/mood-series. MoodLog alone
    // left a week of check-in moods blank here.
    loadMoodSeries(userId, weekStartStr, todayStr).catch(() => [] as { day: string; mood: number }[]),
    prisma.$queryRaw<{ date: string; energy: number; mood: number }[]>`
      SELECT "date", "energy", "mood" FROM "MorningCheckIn"
      WHERE "userId" = ${userId} AND "date" >= ${weekStartStr} AND "date" <= ${todayStr}
      ORDER BY "date" ASC
    `.catch(() => [] as { date: string; energy: number; mood: number }[]),
    getVacationWindow(userId),
  ])

  // Aggregate. A weigh-in writes a HealthLog row with only `weight`, so
  // counting rows as nights made the header claim a full week over a review
  // that had seen one wearable night. Nights are days with sleep or another
  // wearable reading — the same set the daily breakdown lists.
  const recordedNights = wearableNights(thisWeekLogs)
  const daysInWeek = recordedNights.length

  // This used to sum `max(0, goal - night)` per night, which is a different
  // number from the one the Health screen shows for the same nights: clamped
  // per night, a twelve-hour Saturday pays back nothing and the week can never
  // come out ahead. One definition now, in sleep-rhythm.ts, and it is the
  // signed one — "debt" is a word that implies repayment.
  // Last week's rows reach back far enough to fill the seven-night window.
  const debt = weeklySleepDebt([...prevWeekLogs, ...thisWeekLogs], todayStr, SLEEP_GOAL_H)
  const sleepDebtMin = debt?.shortfallMin ?? 0
  const sleepDebtH = (sleepDebtHours(debt) ?? 0).toFixed(1)

  // Today's activity is still adding up, so averages use finished days only.
  const fullDays = thisWeekLogs.filter(l => l.date < today)

  const thisWeekAvg = {
    sleep: avg(thisWeekLogs.map(l => l.sleepDuration != null ? l.sleepDuration/60 : null)),
    steps: avg(fullDays.map(l => l.steps)),
    readiness: avg(thisWeekLogs.map(l => l.readinessScore)),
    hrv: avg(thisWeekLogs.map(l => l.hrv)),
    activityScore: avg(fullDays.map(l => l.activityScore)),
    restingHR: avg(thisWeekLogs.map(l => l.restingHR)),
    spo2: avg(thisWeekLogs.map(l => l.spo2)),
  }
  const prevWeekAvg = {
    sleep: avg(prevWeekLogs.map(l => l.sleepDuration != null ? l.sleepDuration/60 : null)),
    steps: avg(prevWeekLogs.map(l => l.steps)),
    readiness: avg(prevWeekLogs.map(l => l.readinessScore)),
    hrv: avg(prevWeekLogs.map(l => l.hrv)),
    activityScore: avg(prevWeekLogs.map(l => l.activityScore)),
  }

  // Days of the week so far, Monday to today. Not the ring rows: before the
  // morning sync there are fewer of those than days lived, and every
  // per-day figure divided by them went over 100%.
  const elapsedDays = dowFromMonday + 1

  // Habits, against what each one's schedule asked this week.
  const isFrozen = makeIsFrozen(vacation)
  const habitsStats = thisWeekHabits.map(h => {
    // Date-only columns come back at UTC midnight, so the slice is the day.
    const done = new Set(h.completions.map(c => c.date.toISOString().slice(0, 10)))
    const skipped = new Set(h.skips.map(s => s.date.toISOString().slice(0, 10)))
    const tally = weekTally(
      { scheduleDays: h.scheduleDays, timesPerWeek: h.timesPerWeek },
      done, skipped, weekStartStr, todayStr, localDateStr(timezone, h.createdAt), isFrozen,
    )
    return {
      name: h.name, color: h.color, target: h.timesPerWeek, ...tally,
      pct: tally.due > 0 ? Math.round((tally.done / tally.due) * 100) : null,
    }
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))
  const asked = habitsStats.filter((h): h is typeof h & { pct: number } => h.pct != null)
  const habitsCompletionRate = asked.length > 0
    ? Math.round(asked.reduce((s, h) => s + h.pct, 0) / asked.length)
    : null

  // Intake
  const waterByDay: Record<string, number> = {}
  for (const w of thisWeekIntake) {
    const d = localDateStr(timezone, w.loggedAt)
    waterByDay[d] = (waterByDay[d] ?? 0) + hydrationMl(w.type, w.amountMl)
  }
  const waterGoalDays = Object.values(waterByDay).filter(v => v >= WATER_GOAL).length
  const totalWaterMl = Object.values(waterByDay).reduce((a,b) => a+b, 0)

  // Focus
  const totalFocusMin = thisWeekFocus.reduce((a, s) => a + s.durationMin, 0)

  // Check-ins
  const weekCheckins = checkinRows as { date: string; energy: number; mood: number }[]
  const checkinCount = weekCheckins.length
  const avgCheckinEnergy = checkinCount > 0 ? weekCheckins.reduce((s, c) => s + c.energy, 0) / checkinCount : null
  const avgCheckinMood = checkinCount > 0 ? weekCheckins.reduce((s, c) => s + c.mood, 0) / checkinCount : null

  // Mood
  const moodByDay = new Map(moodSeries.map(m => [m.day, m.mood]))
  const moodAvg = moodSeries.length ? moodSeries.reduce((s, m) => s + m.mood, 0) / moodSeries.length : null
  const moodFace = (m: number | null) => {
    if (!m) return "—"
    return <MoodFace avg={m} className="h-7 w-7 mx-auto" />
  }

  // Labelled from noon UTC of each date so the local `format` cannot slide a day.
  const weekLabel = `${format(new Date(weekStartStr + "T12:00:00Z"), "MMM d")} – ${format(new Date(todayStr + "T12:00:00Z"), "MMM d, yyyy")}`
  // No ring night, no drink, no focus block, no check-in: the KPI row and the
  // day table have nothing to say, and a row of "—" says it worse than a line.
  const weekEmpty = thisWeekLogs.length === 0 && thisWeekIntake.length === 0 && thisWeekFocus.length === 0 && checkinCount === 0

  return (
    <div className="space-y-6 max-w-3xl">
      <CraftedHeader />
      <div>
        <h1 className="text-2xl font-bold original-only">Weekly Review</h1>
        <h1 className="text-[21px] font-semibold tracking-[-0.025em] crafted-only">Weekly review</h1>
        {/* What this counts is wearable nights inside the calendar week, and it
            said "0 days of data" directly above a mood chart reporting 2 logged
            days and a seven-day average. The two are both right and measure
            different things — this one is the recorded nights, over Mon–today; the card
            below rolls back seven days whatever the weekday — so each now says
            which it is rather than appearing to disagree. */}
        <p className="text-muted-foreground text-sm mt-0.5">
          {weekLabel} · {daysInWeek === 0
            ? "no nights recorded yet this week"
            : `${daysInWeek} ${daysInWeek === 1 ? "night" : "nights"} recorded`}
        </p>
      </div>

      {/* mood patterns */}
      <MoodPatterns />

      {weekEmpty ? (
        <div className="rounded-2xl border border-dashed border-border/50 px-6 py-10 text-center">
          <p className="text-sm font-semibold">Nothing logged this week yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Recorded nights, drinks, focus blocks and check-ins fill this page in as they happen.
          </p>
        </div>
      ) : (<>
      {/* top KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard
          icon={<Moon className="h-4 w-4 text-primary" />} label="Avg sleep"
          value={thisWeekAvg.sleep != null ? `${thisWeekAvg.sleep.toFixed(1)}h` : "—"}
          ok={thisWeekAvg.sleep != null && thisWeekAvg.sleep >= SLEEP_GOAL_H}
          target={`goal ${SLEEP_GOAL_H}h`}
          trend={<TrendArrow current={thisWeekAvg.sleep} prev={prevWeekAvg.sleep} />}
        />
        <KpiCard
          icon={<Footprints className="h-4 w-4 text-green-400" />} label="Avg steps"
          value={thisWeekAvg.steps != null ? Math.round(thisWeekAvg.steps).toLocaleString() : "—"}
          ok={thisWeekAvg.steps != null && thisWeekAvg.steps >= STEP_GOAL}
          target={thisWeekAvg.steps == null && dowFromMonday === 0 ? "after the first full day" : `goal ${STEP_GOAL.toLocaleString()}`}
          trend={<TrendArrow current={thisWeekAvg.steps} prev={prevWeekAvg.steps} />}
        />
        <KpiCard
          icon={<Shield className="h-4 w-4 text-emerald-400" />} label="Avg readiness"
          value={thisWeekAvg.readiness != null ? Math.round(thisWeekAvg.readiness).toString() : "—"}
          ok={thisWeekAvg.readiness != null && thisWeekAvg.readiness >= 70}
          trend={<TrendArrow current={thisWeekAvg.readiness} prev={prevWeekAvg.readiness} />}
        />
        <KpiCard
          icon={<Activity className="h-4 w-4 text-primary" />} label="Avg HRV"
          value={thisWeekAvg.hrv != null ? `${Math.round(thisWeekAvg.hrv)}ms` : "—"}
          trend={<TrendArrow current={thisWeekAvg.hrv} prev={prevWeekAvg.hrv} />}
        />
      </div>

      {/* daily breakdown grid */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Daily breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          {/* The wrapper has always said overflow-x-auto, but `w-full` on the
              table meant it could never overflow: at phone width the columns
              squeezed until the numbers touched — "8158bpm" where an activity
              score of 81 met a resting HR of 58. A minimum width lets it
              actually scroll, inside the card, with the page still fixed. */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-xs [&_th]:px-2 [&_td]:px-2 [&_th:first-child]:pl-0 [&_td:first-child]:pl-0 [&_th:last-child]:pr-0 [&_td:last-child]:pr-0">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="text-left pb-2 font-medium">Day</th>
                  <th className="text-right pb-2 font-medium">Sleep</th>
                  <th className="text-right pb-2 font-medium">Steps</th>
                  <th className="text-right pb-2 font-medium">Readiness</th>
                  <th className="text-right pb-2 font-medium">Activity</th>
                  <th className="text-right pb-2 font-medium whitespace-nowrap">Resting HR</th>
                  <th className="text-right pb-2 font-medium">Mood</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {recordedNights.map(l => {
                  const dateStr = format(l.date, "yyyy-MM-dd")
                  const mood = moodByDay.get(dateStr) ?? null
                  return (
                    <tr key={dateStr} className="hover:bg-secondary/30">
                      <td className="py-2 font-medium whitespace-nowrap">{format(l.date, "EEE d")}</td>
                      <td className={`text-right py-2 tabular-nums log-ink ${l.sleepDuration != null && l.sleepDuration/60 >= SLEEP_GOAL_H ? "text-green-400" : "text-muted-foreground"}`}>
                        {l.sleepDuration != null ? `${(l.sleepDuration/60).toFixed(1)}h` : "—"}
                      </td>
                      <td className={`text-right py-2 tabular-nums log-ink ${l.steps != null && l.steps >= STEP_GOAL ? "text-green-400" : "text-muted-foreground"}`}>
                        {l.steps != null ? l.steps.toLocaleString() : "—"}
                      </td>
                      <td className={`text-right py-2 tabular-nums log-ink ${scoreText(l.readinessScore, "text-muted-foreground")}`}>
                        {l.readinessScore ?? "—"}
                      </td>
                      <td className={`text-right py-2 tabular-nums log-ink ${scoreText(l.activityScore, "text-muted-foreground")}`}>
                        {l.activityScore ?? "—"}
                      </td>
                      <td className="text-right py-2 text-muted-foreground tabular-nums log-ink whitespace-nowrap">
                        {l.restingHR != null ? `${l.restingHR}` : "—"}
                      </td>
                      <td className="text-right py-2">{mood ? moodFace(mood) : "—"}</td>
                    </tr>
                  )
                })}
                {recordedNights.length === 0 && (
                  <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">No data for this week yet</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      </>)}

      {/* AI weekly review */}
      <WeekReviewAI />

      {/* sleep debt */}
      {sleepDebtMin > 0 && (
        <div className={`rounded-xl border px-4 py-3 flex items-center gap-3 ${sleepDebtMin > 120 ? "border-red-500/30 bg-red-500/5" : "border-amber-500/30 bg-amber-500/5"}`}>
          <Moon className={`h-5 w-5 shrink-0 ${sleepDebtMin > 120 ? "text-red-400" : "text-amber-400"}`} />
          <div>
            <p className={`text-sm font-semibold ${sleepDebtMin > 120 ? "text-red-400" : "text-amber-400"}`}>
              Sleep debt over the last 7 days: {sleepDebtH}h
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Across the {debt?.nights} {debt?.nights === 1 ? "night" : "nights"} with data, against your {SLEEP_GOAL_H}h goal · {sleepDebtMin > 120 ? "try to prioritise sleep" : "getting there"}
            </p>
          </div>
        </div>
      )}

      {/* lifestyle row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* habits */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-1.5">
              <CheckSquare className="h-4 w-4 text-amber-400" /> Habits
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {habitsStats.length === 0 ? (
              <p className="text-xs text-muted-foreground">No habits tracked</p>
            ) : (
              <>
                {habitsCompletionRate != null && (
                  <div className="mb-3">
                    <div className="flex justify-between text-xs text-muted-foreground mb-1">
                      <span>Avg completion</span>
                      <span className={`tabular-nums log-ink insight-ink ${habitsCompletionRate >= 80 ? "text-green-400 font-semibold" : ""}`}>{habitsCompletionRate}%</span>
                    </div>
                    <Progress value={habitsCompletionRate} className="h-1.5" />
                  </div>
                )}
                {habitsStats.map(h => (
                  <div key={h.name} className="flex items-center gap-2">
                    <div className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: h.color }} />
                    <span className="text-xs flex-1 truncate">{h.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">{h.due > 0 ? `${h.done}/${h.due}` : h.target != null ? `${h.done}/${h.target} so far` : "not due yet"}</span>
                    {h.pct != null && (
                      <span className={`text-[10px] shrink-0 font-medium tabular-nums log-ink insight-ink ${h.pct >= 80 ? "text-green-400" : h.pct >= 50 ? "text-amber-400" : "text-red-400"}`}>
                        {h.pct}%
                      </span>
                    )}
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        {/* water */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-1.5">
              <Droplets className="h-4 w-4 text-blue-400" /> Hydration
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-center">
              <p className="text-2xl font-semibold tabular-nums log-ink text-blue-400">
                {totalWaterMl >= 1000 ? `${(totalWaterMl/1000).toFixed(1)}L` : `${totalWaterMl}ml`}
              </p>
              <p className="text-xs text-muted-foreground">total this week</p>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1 text-muted-foreground">
                <span>Goal days ({(WATER_GOAL / 1000).toFixed(1)}L+)</span>
                <span>{waterGoalDays}/{elapsedDays}</span>
              </div>
              <Progress value={(waterGoalDays / elapsedDays) * 100} className="h-1.5" />
            </div>
            {totalWaterMl === 0 && (
              <p className="text-xs text-muted-foreground">Log water on the Intake page to track here</p>
            )}
          </CardContent>
        </Card>

        {/* focus */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-1.5">
              <Timer className="h-4 w-4 text-primary" /> Focus
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-center">
              <p className="text-2xl font-semibold tabular-nums log-ink text-primary">
                {totalFocusMin >= 60 ? `${(totalFocusMin/60).toFixed(1)}h` : `${totalFocusMin}m`}
              </p>
              <p className="text-xs text-muted-foreground">deep work this week</p>
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1 text-muted-foreground">
                <span>Daily avg</span>
                <span>{Math.round(totalFocusMin / elapsedDays)}min/day</span>
              </div>
              <Progress value={Math.min(100, (totalFocusMin / (elapsedDays * 90)) * 100)} className="h-1.5" />
            </div>
            {totalFocusMin === 0 && (
              <p className="text-xs text-muted-foreground">Use the Focus timer to log sessions</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* mood for the week */}
      {moodSeries.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Mood this week</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="text-center">
                <p className="flex justify-center leading-none">{moodFace(moodAvg)}</p>
                <p className="text-sm font-semibold tabular-nums log-ink">{moodAvg?.toFixed(1)}<span className="text-xs text-muted-foreground">/5</span></p>
                <p className="text-[10px] text-muted-foreground">avg mood</p>
              </div>
              <div className="flex-1 flex items-end gap-2">
                {moodSeries.map(m => {
                  const MOOD_COLORS = ["","bg-red-500 mood-bar-1","bg-orange-500 mood-bar-2","bg-yellow-500 mood-bar-3","bg-green-500 mood-bar-4","bg-emerald-500 mood-bar-5"]
                  return (
                    <div key={m.day} className="flex-1 flex flex-col items-center gap-1">
                      <div className={`w-full rounded-sm ${MOOD_COLORS[m.mood]}`}
                        style={{ height: `${m.mood * 12}px` }} />
                      <span className="text-[9px] text-muted-foreground">{format(new Date(m.day + "T12:00:00Z"), "EEE")}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* morning check-in summary */}
      {checkinCount > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-1.5">
              <CraftedGlyph icon={Sunrise} emoji="🌅" className="h-4 w-4" /> Morning check-ins
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-6 flex-wrap">
              <div className="text-center">
                  <p className="text-2xl font-semibold tabular-nums log-ink text-primary">{checkinCount}<span className="text-xs font-normal text-muted-foreground">/7</span></p>
                <p className="text-[10px] text-muted-foreground">check-ins</p>
              </div>
              {avgCheckinEnergy != null && (
                <div className="text-center">
                  <p className="text-2xl font-semibold tabular-nums log-ink">{avgCheckinEnergy.toFixed(1)}<span className="text-xs font-normal text-muted-foreground">/5</span></p>
                  <p className="text-[10px] text-muted-foreground">avg energy</p>
                </div>
              )}
              {avgCheckinMood != null && (
                <div className="text-center">
                  <p className="text-2xl font-semibold tabular-nums log-ink">{avgCheckinMood.toFixed(1)}<span className="text-xs font-normal text-muted-foreground">/5</span></p>
                  <p className="text-[10px] text-muted-foreground">avg mood</p>
                </div>
              )}
              <div className="flex-1 flex items-end gap-2">
                {weekCheckins.map(c => {
                  const ENERGY_COLORS = ["","bg-red-500 mood-bar-1","bg-orange-500 mood-bar-2","bg-yellow-500 mood-bar-3","bg-green-500 mood-bar-4","bg-emerald-500 mood-bar-5"]
                  return (
                    <div key={c.date} className="flex-1 flex flex-col items-center gap-1">
                      <div className={`w-full rounded-sm ${ENERGY_COLORS[c.energy] ?? "bg-primary"}`}
                        style={{ height: `${c.energy * 10}px` }} />
                      <span className="text-[9px] text-muted-foreground">
                        {format(new Date(c.date + "T12:00:00"), "EEE")}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function KpiCard({ icon, label, value, ok, target, trend }: {
  icon: React.ReactNode; label: string; value: string; ok?: boolean; target?: string; trend?: React.ReactNode
}) {
  return (
    <Card className={ok ? "border-green-500/20" : ""}>
      <CardContent className="pt-4 pb-3">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{label}</div>
          {trend}
        </div>
        <p className={`text-xl font-semibold tabular-nums log-ink ${ok ? "text-green-400" : ""}`}>{value}</p>
        {target && <p className="text-[10px] text-muted-foreground mt-0.5">{target}</p>}
      </CardContent>
    </Card>
  )
}
