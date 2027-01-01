import { agoLabel } from "@/lib/sync-status"
import { Suspense } from "react"
import { auth } from "@/auth"
import { scoreHex, scoreText } from "@/lib/score-color"
import { loadDailyScore } from "@/lib/daily-score-load"
import { scoreGrade as gradeDaily, dailyPillars } from "@/lib/daily-score"
import type { FocusSession, IntakeLog } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { habitStreak, isDueOn } from "@/lib/habit-schedule"
import { getVacationWindow, makeIsFrozen } from "@/lib/streak"
import { resolveWaterGoal, sumHydration } from "@/lib/hydration"
import { addDaysISO, localDateStr, localTimeStr, zonedDayRange } from "@/lib/local-date"
import { getUserTimezone } from "@/lib/user-timezone"
import { isAlcohol } from "@/lib/body-load"
import { getUpcomingEventsWithStatusCached, type CalendarEvent } from "@/lib/google-calendar"
import { loadEventOccurrences } from "@/lib/app-events"
import { mergeDayEvents } from "@/lib/day-events"
import { getGmailSummary } from "@/lib/gmail"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"
import {
  Activity, Bell, CalendarDays, CheckSquare, Mail, Moon,
  Footprints, ChevronRight, Heart, Clock,
  Shield,
  Wind, Droplets, Timer,
} from "lucide-react"
import { format, parseISO } from "date-fns"
import { LiveClock } from "@/components/dashboard/LiveClock"
import { WeatherWidget } from "@/components/dashboard/WeatherWidget"
import { AcCard } from "@/components/dashboard/AcCard"
import { QuickLog } from "@/components/dashboard/QuickLog"
import { LocationCard } from "@/components/dashboard/LocationCard"

import { ReconnectGoogleButton } from "@/components/ui/ReconnectGoogleButton"
import { DashboardGrid } from "@/components/dashboard/DashboardGrid"
import { QuickHabits } from "@/components/dashboard/QuickHabits"
import { PlaceDetector } from "@/components/dashboard/PlaceDetector"
import { PlaceOrderPromptCard } from "@/components/dashboard/PlaceOrderPromptCard"
import { LocationGapWarning } from "@/components/dashboard/LocationGapWarning"
import { InsightsPanel } from "@/components/dashboard/InsightsPanel"
import { TodayStrip } from "@/components/dashboard/TodayStrip"
import { QuickStart } from "@/components/dashboard/QuickStart"
import { DailyQuests } from "@/components/dashboard/DailyQuests"
import { DailyBriefing } from "@/components/dashboard/DailyBriefing"
import { VitalsCard } from "@/components/dashboard/VitalsCard"
import { DayNightVitals } from "@/components/vitals/DayNightVitals"
import { CycleCard } from "@/components/dashboard/CycleCard"
import { NotesWidget } from "@/components/dashboard/NotesWidget"
import { ScreenTimeCard } from "@/components/dashboard/ScreenTimeCard"
import { isFeatureEnabled } from "@/lib/features"
import { isHomeOwner } from "@/lib/home-owner"
import { getGoals } from "@/lib/goals"
import { sleepDebtHours, weeklySleepDebt } from "@/lib/sleep-rhythm"
import { loadHeartPoints } from "@/lib/health-connect-import"
import { MobileToday } from "@/components/dashboard/MobileToday"
import { CraftedToday } from "@/components/crafted/CraftedToday"
import { CraftedGettingStarted } from "@/components/crafted/CraftedGettingStarted"
import { classifyOuraTag } from "@/lib/oura-tag-classify"
import { latestWeighIn } from "@/lib/weight-series"

const DEFAULT_STEP_GOAL = 8_000
const DEFAULT_SLEEP_GOAL_H = 7.5

// The hour on the user's wall clock, never the server's: this page renders on
// Vercel, where getHours() is UTC and "Good morning" ran until two in the
// afternoon in Bratislava.
function getTimeGreeting(timezone: string) {
  const h = Number(localTimeStr(timezone).slice(0, 2))
  if (h < 12) return "morning"
  if (h < 18) return "afternoon"
  return "evening"
}

// Accepts a hex like "#RRGGBB" (or 6 hex chars) — returns null if malformed,
// so callers can safely fall back to the default palette dot.
function widgetHex(c: string | null | undefined): string | null {
  if (!c) return null
  const s = c.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s}`
  return null
}

function MiniMonthCalendar({
  year, month, todayDate, eventsByDay,
}: {
  year: number; month: number; todayDate: number
  // Per-day colour list — one entry per event (up to a few shown as dots).
  eventsByDay: Map<string, (string | null)[]>
}) {
  const firstDay = new Date(year, month, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  let startDow = firstDay.getDay() - 1
  if (startDow < 0) startDow = 6
  const cells: (number | null)[] = [
    ...Array(startDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const rows: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  const mm = String(month + 1).padStart(2, "0")
  return (
    <div className="flex-shrink-0 select-none">
      <div className="grid grid-cols-7">
        {["M","T","W","T","F","S","S"].map((d,i) => (
          <div key={i} className={`w-7 text-center text-[9px] font-semibold pb-1 ${i===6?"text-red-400/70":"text-muted-foreground"}`}>{d}</div>
        ))}
      </div>
      {rows.map((row,ri) => (
        <div key={ri} className="grid grid-cols-7">
          {row.map((day,di) => {
            if (!day) return <div key={di} className="w-7 h-7" />
            const isCurrentDay = day===todayDate
            const isSunday = di===6
            const dd = String(day).padStart(2,"0")
            const colors = (eventsByDay.get(`${year}-${mm}-${dd}`) ?? []).slice(0, 3)
            return (
              <div key={di} className="w-7 h-7 flex flex-col items-center justify-center relative">
                <span className={["text-[11px] leading-none flex items-center justify-center",isCurrentDay?"bg-foreground text-background rounded-full h-5 w-5 font-bold":isSunday?"text-red-400":"text-foreground/80"].join(" ")}>{day}</span>
                {colors.length > 0 && (
                  <div className="absolute bottom-0 flex gap-[2px]">
                    {colors.map((c, i) => {
                      const hex = widgetHex(c)
                      return (
                        <div
                          key={i}
                          className={`h-[3px] w-[3px] rounded-full ${hex ? "" : isCurrentDay ? "bg-background" : "bg-primary"}`}
                          style={hex ? { backgroundColor: hex } : undefined}
                        />
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// ── Wellness Score ─────────────────────────────────────────────────────────────
function computeWellnessScore({
  sleepMin, steps, readiness, habitsRatio, sleepGoalH = DEFAULT_SLEEP_GOAL_H, stepGoal = DEFAULT_STEP_GOAL,
}: {
  sleepMin: number | null
  steps: number | null
  readiness: number | null
  habitsRatio: number
  sleepGoalH?: number
  stepGoal?: number
}): { score: number; components: { label: string; pts: number; max: number }[] } {
  const sleepPts = sleepMin != null ? Math.min(25, Math.round((sleepMin / (sleepGoalH * 60)) * 25)) : 0
  const stepsPts = steps != null ? Math.min(25, Math.round((steps / stepGoal) * 25)) : 0
  const readinessPts = readiness != null ? Math.min(25, Math.round((readiness / 100) * 25)) : 0
  const habitsPts = Math.round(habitsRatio * 25)
  return {
    score: sleepPts + stepsPts + readinessPts + habitsPts,
    components: [
      { label: "Sleep", pts: sleepPts, max: 25 },
      { label: "Steps", pts: stepsPts, max: 25 },
      { label: "Readiness", pts: readinessPts, max: 25 },
      { label: "Habits", pts: habitsPts, max: 25 },
    ],
  }
}

function scoreGrade(s: number) {
  if (s >= 85) return { label: "Excellent", color: "text-emerald-400", emoji: "🌟" }
  if (s >= 70) return { label: "Good", color: "text-green-400", emoji: "✨" }
  if (s >= 50) return { label: "Fair", color: "text-amber-400", emoji: "🌤️" }
  return { label: "Low", color: "text-red-400", emoji: "⚠️" }
}

// ─────────────────────────────────────────────────────────────────────────────

type OuraTagRow = { tagName: string | null; text: string | null }

// Calendar starts are stored as UTC ISO strings; date-fns `format` on the
// server would render them in the server's zone. A 14:00 meeting showed as
// 12:00 PM.
function eventTime(start: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, hour: "numeric", minute: "2-digit", hour12: true,
  }).format(parseISO(start))
}

export default async function DashboardPage() {
  const session = await auth()
  if (!session?.user?.id) return null
  const userId = session.user.id


  // This page renders on the server, where midnight and toISOString() are the
  // server's — UTC on Vercel. Every night between local midnight and 02:00 the
  // dashboard was therefore still showing yesterday: "today's" intake, habits
  // and check-in all resolved to the previous date. The day belongs to the
  // person living it, so it is derived from their timezone.
  const timezone = await getUserTimezone(userId)
  const todayStr = localDateStr(timezone)
  const { start: todayStart, end: todayEnd } = zonedDayRange(timezone)

  const today = new Date(todayStr + "T00:00:00")
  // A streak is walked over its whole history, not the last week of it: with
  // eight days loaded, a daily habit forty days running showed 🔥8 here and 40
  // on the Habits page. 366 matches computeStreak's own one-year cap.
  const habitHistoryFrom = new Date(addDaysISO(todayStr, -366) + "T00:00:00Z")

  // Single parallel batch — goals, check-in, and all dashboard data in one
  // round-trip group instead of three sequential awaits.
  const [
    userGoals,
    todayCheckin,
    checkinStreakRows,
    healthLogs, habits, reminders, calendar, appEvents, gmailData, todayIntake, todayFocus, todayOuraTags,
    latestWeightKg, daily, reminderCountAll,
    vacationWindow,
    accountRow,
    ouraToken,
    skippedRow,
  ] = await Promise.all([
    getGoals(userId),
    prisma.$queryRaw<{id: string; waterGoalMl: number | null}[]>`
      SELECT "id", "waterGoalMl" FROM "MorningCheckIn" WHERE "userId" = ${userId}
      AND "date" = ${todayStr} LIMIT 1
    `.catch(() => [] as {id: string; waterGoalMl: number | null}[]),
    prisma.$queryRaw<{date: string}[]>`
      SELECT "date" FROM "MorningCheckIn" WHERE "userId" = ${userId}
      AND "date" <= ${todayStr}
      ORDER BY "date" DESC LIMIT 60
    `.catch(() => [] as {date: string}[]),
    prisma.healthLog.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 7,
      select: {
        id: true, date: true,
        sleepDuration: true, deepSleep: true, remSleep: true,
        steps: true, restingHR: true, weight: true,
        readinessScore: true, hrv: true, spo2: true,
        activeMinutes: true, caloriesBurned: true, activityScore: true,
        sleepScore: true, syncedAt: true,
      },
    }),
    prisma.habit.findMany({
      where: { userId, isArchived: false },
      include: {
        completions: { where: { date: { gte: habitHistoryFrom } }, select: { date: true } },
        skips: { where: { date: { gte: habitHistoryFrom } }, select: { date: true } },
      },
    }),
    prisma.reminder.findMany({
      where: { userId, isCompleted: false },
      orderBy: [{ dueDate: "asc" }],
      take: 10,
    }),
    // The cached variant: a live Google round trip here is startup time on
    // the phone (see lib/google-calendar).
    getUpcomingEventsWithStatusCached(userId, 14),
    // The app's own events (AppEvent — what the calendar composer writes).
    // Same 14-day window as the Google + phone merge above.
    loadEventOccurrences(userId, new Date(), new Date(Date.now() + 14 * 86_400_000), timezone).catch(() => []),
    // Gmail is feature-flagged off in V3 — skip the external API round-trip
    isFeatureEnabled("gmail")
      ? getGmailSummary(userId)
      : Promise.resolve({ unreadCount: 0, messages: [] } as Awaited<ReturnType<typeof getGmailSummary>>),
    prisma.intakeLog.findMany({
      where: { userId, loggedAt: { gte: todayStart, lte: todayEnd } },
    }).catch(() => [] as IntakeLog[]),
    prisma.focusSession.findMany({
      where: { userId, endedAt: { gte: todayStart, lte: todayEnd }, type: "focus" },
    }).catch(() => [] as FocusSession[]),
    prisma.$queryRaw<OuraTagRow[]>`
      SELECT "tagName", "text" FROM "OuraTag"
      WHERE "userId" = ${userId} AND "day" = ${todayStr}
    `.catch(() => [] as OuraTagRow[]),
    // These three ran as sequential awaits AFTER this batch — three extra
    // database round trips on the page's critical path, which on the phone
    // is startup time.
    latestWeighIn(userId).then(w => w?.kg ?? null).catch(() => null),
    loadDailyScore(userId).catch(() => null),
    prisma.reminder.count({ where: { userId } }).catch(() => 0),
    getVacationWindow(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }).catch(() => null),
    prisma.ouraToken.findUnique({ where: { userId }, select: { id: true } }).catch(() => null),
    prisma.userPreference.findUnique({
      where: { userId_key: { userId, key: "onboarding_skipped" } },
      select: { value: true },
    }).catch(() => null),
  ])
  // Getting started is a new account's card, timed from the account itself.
  const accountAgeDays = accountRow ? Math.floor((Date.now() - accountRow.createdAt.getTime()) / 86_400_000) : null

  // ── goals + check-in (parsed from the batch above)
  const STEP_GOAL = userGoals.steps
  const SLEEP_GOAL_H = userGoals.sleepH
  const WATER_GOAL_ML = resolveWaterGoal(todayCheckin[0]?.waterGoalMl, userGoals.waterMl)
  const FOCUS_GOAL_MIN = userGoals.focusMin
  const hasCheckedInToday = todayCheckin.length > 0
  // Compute consecutive check-in streak
  const checkinDates = new Set((checkinStreakRows as {date: string}[]).map(r => r.date))
  let checkinStreak = 0
  {
    // Walked in date-string space rather than with a Date: converting a Date
    // back to a day depends on which zone does the converting, and this only
    // came out right because Vercel happens to run in UTC.
    let d = todayStr
    while (true) {
      if (!checkinDates.has(d)) break
      checkinStreak++
      d = addDaysISO(d, -1)
    }
  }

  // ── intake — IntakeLog is the single source: the Oura sync mirrors drink
  // tags (water/coffee/alcohol) into it, so no tag-derived amounts are added
  // here (that would double-count).
  const sumIntake = (type: string) =>
    todayIntake.filter(l => l.type === type).reduce((a, l) => a + l.amountMl, 0)
  // Every drink at its hydration factor, the rule the Log tab's trend, the
  // Overview tab and the brief all use. Water alone left Home 750 ml behind
  // them on a day with coffee in it.
  const waterMl = sumHydration(todayIntake)
  const coffeeMl = sumIntake("coffee")
  // Beer, wine and spirits are alcohol; "alcohol" is the generic button
  // nobody taps when a specific one is on the same screen.
  const alcoholMl = todayIntake.filter(l => isAlcohol(l.type)).reduce((a, l) => a + l.amountMl, 0)
  const focusMinToday = todayFocus.reduce((a, s) => a + s.durationMin, 0)

  // Non-drink Oura tags = supplements/meds taken today (de-duped)
  const todayMedTags: string[] = []
  const seenMedNames = new Set<string>()
  for (const t of todayOuraTags) {
    const label = [t.tagName, t.text].filter(Boolean).join(" ").trim()
    if (!label) continue
    if (classifyOuraTag(label).kind !== "med") continue
    const name = (t.tagName ?? t.text ?? "").trim()
    if (name && !seenMedNames.has(name.toLowerCase())) {
      seenMedNames.add(name.toLowerCase())
      todayMedTags.push(name)
    }
  }

  // ── health
  const latestHealth = healthLogs[0] ?? null
  // From either weight table: the newest health row's weight column is
  // usually null, so the quick-log box opened blank under a week of weigh-ins.
  const sleepLogs = healthLogs.filter(l => l.sleepDuration != null)
  const sleepAvg = sleepLogs.length ? sleepLogs.reduce((s,l) => s+l.sleepDuration!,0)/sleepLogs.length : null
  const stepsLogs = healthLogs.filter(l => l.steps != null)
  const stepsAvg = stepsLogs.length ? stepsLogs.reduce((s,l) => s+l.steps!,0)/stepsLogs.length : null

  // ── habits
  // Only what today asks for: an off-day habit is neither done nor missing
  // and a skipped one is settled, so neither drags the ratio down.
  const isFrozen = makeIsFrozen(vacationWindow)
  const habitsWithStreaks = habits.flatMap(h => {
    // c.date is a date-only column, so Prisma hands it back at UTC midnight and
    // slicing the ISO string is exact. The walk stays in string space for the
    // same reason as the check-in streak above.
    const dates = new Set(h.completions.map(c => c.date.toISOString().split("T")[0]))
    const skipDates = new Set(h.skips.map(s => s.date.toISOString().split("T")[0]))
    const schedule = { scheduleDays: h.scheduleDays, timesPerWeek: h.timesPerWeek }
    if (!isDueOn(schedule, todayStr, dates) && !dates.has(todayStr)) return []
    const { streak } = habitStreak(schedule, dates, skipDates, todayStr, isFrozen)
    return [{ ...h, streak, completedToday: dates.has(todayStr) || skipDates.has(todayStr) }]
  })
  const doneToday = habitsWithStreaks.filter(h => h.completedToday).length

  // ── reminders
  // A due date is stored as UTC midnight of its calendar day, and a reminder
  // is due until the END of that day — the Reminders page and the widget both
  // say so. `isBefore(dueDate, now)` here made every reminder due today
  // overdue from the moment the day began, so the card wore a red "overdue"
  // badge all day and listed the same reminder twice.
  const overdueReminders = reminders.filter(r => r.dueDate && r.dueDate < todayStart)
  const dueToday = reminders.filter(r => r.dueDate && r.dueDate >= todayStart && r.dueDate <= todayEnd)
  const upcomingR = reminders.filter(r => !r.dueDate || r.dueDate > todayEnd)

  // ── calendar
  function parseEDay(e: { start: string|null; isAllDay: boolean }) {
    if (!e.start) return null
    try { return e.isAllDay ? new Date(e.start+"T00:00:00") : parseISO(e.start) } catch { return null }
  }
  // Three sources, one list. The calendar page has always shown the app's
  // own events (AppEvent); this card only ever saw Google and the phone, so
  // an event created with the app's composer was missing from "Up next".
  // Dedupe at minute granularity against a phone-calendar mirror of the same
  // event, the same rule the Google/device merge already applies.
  const calendarEvents: CalendarEvent[] = mergeDayEvents(
    calendar.events,
    appEvents.map((o): CalendarEvent => ({
      id: o.id, title: o.title, description: o.description, location: o.location,
      start: o.start, end: o.end, isAllDay: o.isAllDay, url: null, color: o.color, source: "app",
    })),
  )
  // A linked Google account that did not answer is not an empty day. The card
  // used to say "Enjoy your day!" over a lapsed grant.
  const calendarFailed = calendar.google === "failed"
  // The user's day for an instant, not date-fns' isToday, which reads the
  // server's clock: an event at 00:30 tomorrow was "today" and, after a
  // Bratislava midnight, today's events sat under "Up next" until 02:00.
  const dayOf = (d: Date) => localDateStr(timezone, d)
  const tomorrowStr = addDaysISO(todayStr, 1)
  const todayEvents = calendarEvents.filter(e => { const d=parseEDay(e); return d && dayOf(d) === todayStr })
  const nextEvents = calendarEvents.filter(e => { const d=parseEDay(e); return d && dayOf(d) !== todayStr }).slice(0,4)
  // Per-day colour list for the mini calendar dots — each event contributes its
  // own colour (or null → default), so the widget matches the calendar page.
  const eventsByDay = new Map<string, (string | null)[]>()
  for (const e of calendarEvents) {
    const d = parseEDay(e)
    if (!d) continue
    const key = dayOf(d)
    const arr = eventsByDay.get(key) ?? []
    arr.push(e.color ?? null)
    eventsByDay.set(key, arr)
  }

  // ── mood

  // ── wellness score
  const { score: absoluteScore, components: scorePillars } = computeWellnessScore({
    sleepMin: latestHealth?.sleepDuration ?? null,
    steps: latestHealth?.steps ?? null,
    readiness: latestHealth?.readinessScore ?? null,
    habitsRatio: habitsWithStreaks.length > 0 ? doneToday / habitsWithStreaks.length : 0,
    sleepGoalH: SLEEP_GOAL_H,
    stepGoal: STEP_GOAL,
  })
  // One number everywhere. The Patterns page scores the day against this
  // person's own 45-day baselines (50 = a typical day for them); the gauge
  // here used an absolute scale and disagreed with it every morning. The
  // absolute score remains only as the fallback for the first ten days.
  const wellnessScore = daily?.score ?? absoluteScore
  const { label: scoreLabel, color: scoreColor, emoji: scoreEmoji } =
    daily?.score != null ? gradeDaily(daily.score) : scoreGrade(absoluteScore)
  // The gauge stroke follows the same scale as the words beside it: the
  // personal one while the daily score exists, the goal one for the fallback.
  const gaugeHex = daily?.score != null ? gradeDaily(daily.score).hex : scoreHex(absoluteScore)
  // And so do the bars beside it: the daily score's own components, not the
  // goal pillars, which sat nearly full beside a half gauge.
  const usualPillars = daily?.score != null ? dailyPillars(daily.components) : null
  // "All clear" is only true of a list someone has used. A user who has never
  // written a reminder was shown a green tick for an empty table.
  const reminderTotal = reminders.length > 0 ? reminders.length : reminderCountAll
  const scoreDriver = daily?.driver
    ? `${daily.driver.emoji} ${daily.driver.label} ${daily.driver.direction === "up" ? "carried it" : "pulled it down"}`
    : null

  const header = (
    <>
      {/* ── header ── */}
      <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-primary/15 via-primary/5 to-background border border-primary/20 p-5">
        <div className="absolute -top-12 -right-12 w-56 h-56 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 left-1/3 w-40 h-40 bg-primary/10 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute top-2 right-1/3 w-24 h-24 bg-primary/8 rounded-full blur-2xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 relative min-w-0">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">
              Good {getTimeGreeting(timezone)}, {session!.user.name?.split(" ")[0] ?? "there"}
            </h1>
            <p className="text-muted-foreground text-sm mt-0.5">{format(today,"EEEE, MMMM d, yyyy")}</p>
            <div className="mt-1"><LiveClock /></div>
          </div>
          <div className="min-w-0"><WeatherWidget /></div>
        </div>
        {/* The wrapper is desktop-only too, not just its contents. Its only
            child is the score chip, which is `hidden md:flex` — so on a phone
            this rendered nothing and still spent its `mt-4`, leaving a band of
            empty gradient under the clock on the first screen of the app. */}
        <div className="mt-4 hidden md:flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Score chip — desktop only; the mobile Today view has the gauge */}
          <div className="hidden md:flex items-center gap-2.5 bg-background/50 backdrop-blur rounded-xl px-4 py-2 border border-border/50 self-start sm:self-auto">
            <p className={`text-3xl font-black leading-none ${scoreColor}`}>{wellnessScore}</p>
            <div>
              {/* A bare red number reads as an alarming mystery — say what it is. */}
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Day score{daily?.score != null ? " · vs your usual" : ""}</p>
              <p className={`text-[11px] font-semibold uppercase tracking-wider ${scoreColor}`}>{scoreEmoji} {scoreLabel}</p>
              {scoreDriver && <p className="text-[10px] text-muted-foreground mt-0.5">{scoreDriver}</p>}
            </div>
          </div>
        </div>

        {/* AI briefing line + condensed today summary — merged in from the
            former standalone "Daily Briefing" and "Today" widgets so the top of
            the dashboard reads as one card instead of three overlapping ones. */}
        <div className="mt-4 space-y-3 relative">
          {/* Renders only on period days, the two days before and the pill
              break — and only for someone who turned cycle tracking on. */}
          <Suspense fallback={null}>
            <CycleCard userId={userId} />
          </Suspense>
          <DailyBriefing />
          {/* Streams in after first paint: the anomaly scan is the page's
              heaviest read, and one card's homework must not hold the whole
              dashboard's HTML — on the phone that wait IS app startup. */}
          <Suspense fallback={
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Last night&apos;s vitals</CardTitle></CardHeader>
              <CardContent className="pt-0"><p className="text-sm text-muted-foreground">Checking against your baselines…</p></CardContent>
            </Card>
          }>
            <VitalsCard userId={userId} />
            <DayNightVitals userId={userId} />
          </Suspense>
          {/* TodayStrip — desktop only; the mobile gauge + timeline cover it */}
          <div className="hidden md:block"><TodayStrip /></div>
        </div>
      </div>

      {/* Desktop only — the mobile timeline has its own check-in row/CTA */}
      {!hasCheckedInToday && (
        <Link href="/dashboard/checkin" className="hidden md:block">
          <Card className="border-primary/30 bg-primary/5 hover:bg-primary/10 transition-colors cursor-pointer">
            <CardContent className="pt-4 pb-3 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Morning check-in</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {checkinStreak > 0
                    ? `${checkinStreak}-day streak — keep it going!`
                    : "Log your energy, mood, and focus — takes 10 seconds"}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </CardContent>
          </Card>
        </Link>
      )}

      <PlaceDetector />
      <PlaceOrderPromptCard />
      <LocationGapWarning />

      {/* Vora-style mobile Today view — pillar rings + day timeline. Replaces
          the schedule strip on phones; desktop keeps the strip + card grid. */}
      <MobileToday
        score={wellnessScore}
        scoreHex={gaugeHex}
        calendarFailed={calendarFailed}
        healthDate={latestHealth ? latestHealth.date.toISOString().slice(0, 10) : null}
        today={todayStr}
        calYear={today.getFullYear()}
        calMonth={today.getMonth()}
        calToday={today.getDate()}
        monthDots={Object.fromEntries(eventsByDay)}
        nextEvents={nextEvents.map(e => ({
          id: e.id, title: e.title, start: e.start, isAllDay: e.isAllDay,
          color: e.color ?? null, location: e.location ?? null,
        }))}
        pillars={usualPillars ?? scorePillars}
        pillarValues={usualPillars ? usualPillars.map(p => p.value) : [
          latestHealth?.sleepDuration != null ? `${(latestHealth.sleepDuration / 60).toFixed(1)}h` : "–",
          latestHealth?.steps != null ? `${(latestHealth.steps / 1000).toFixed(1)}k` : "–",
          latestHealth?.readinessScore != null ? `${latestHealth.readinessScore}` : "–",
          `${doneToday}/${habitsWithStreaks.length}`,
        ]}
        scale={usualPillars ? "usual" : "goals"}
        driver={scoreDriver}
        week={[...healthLogs].reverse().map(l => ({
          date: l.date.toISOString().slice(0, 10),
          sleepMin: l.sleepDuration,
          hrv: l.hrv,
          restingHR: l.restingHR,
          steps: l.steps,
        }))}
        sleepMin={latestHealth?.sleepDuration ?? null}
        sleepScore={latestHealth?.sleepScore ?? null}
        hasCheckedInToday={hasCheckedInToday}
        checkinStreak={checkinStreak}
        events={todayEvents.map(e => ({
          id: e.id, title: e.title, start: e.start, isAllDay: e.isAllDay,
          color: e.color ?? null, location: e.location ?? null,
        }))}
        habitsDone={doneToday}
        habitsTotal={habitsWithStreaks.length}
        habitsRemaining={habitsWithStreaks.filter(h => !h.completedToday).map(h => h.name)}
        waterMl={waterMl}
        coffeeMl={coffeeMl}
        alcoholMl={alcoholMl}
        medTags={todayMedTags}
        focusMin={focusMinToday}
        remindersOverdue={overdueReminders.length}
        remindersDueToday={dueToday.length}
      />

      {/* ── today's schedule strip (desktop — the mobile timeline replaces it) ── */}
      {todayEvents.length > 0 && (
        <div className="hidden md:block rounded-xl border bg-primary/5 border-primary/20 px-4 py-3">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold text-primary">Today&apos;s Schedule</span>
            <Badge variant="secondary" className="text-xs">{todayEvents.length}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {todayEvents.map(e => (
              <div key={e.id} className="flex items-center gap-2 bg-background/60 rounded-lg px-3 py-1.5 border">
                <div className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                <span className="text-sm font-medium">{e.title}</span>
                {e.start && !e.isAllDay && (
                  <span className="text-xs text-muted-foreground">{eventTime(e.start, timezone)}</span>
                )}
                {e.isAllDay && <span className="text-xs text-muted-foreground">all day</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )

  const blocks = {
    health: (
      <Link href="/dashboard/health" className="block h-full">
        <Card className="card-health hover:border-primary/40 transition-all cursor-pointer h-full group hover:shadow-lg hover:shadow-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5">❤️ Health</span>
              <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {latestHealth ? (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">Latest · {format(latestHealth.date,"EEE MMM d")}</p>
                  {latestHealth.syncedAt && (
                    <p className="text-[10px] text-muted-foreground/50">
                      Last synced {agoLabel(new Date(latestHealth.syncedAt).toISOString())}
                    </p>
                  )}
                </div>
                {latestHealth.sleepScore != null && (
                  <div className="flex items-center gap-2 rounded-lg bg-primary/8 border border-primary/15 px-3 py-1.5">
                    <Moon className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="text-xs text-muted-foreground">Sleep Score</span>
                    <span className={`ml-auto text-sm font-bold tabular-nums ${scoreText(latestHealth.sleepScore)}`}>
                      {latestHealth.sleepScore}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                  {latestHealth.sleepDuration != null && (
                    <MetricBox icon={<Moon className="h-3.5 w-3.5 text-primary"/>} label="Sleep"
                      value={`${(latestHealth.sleepDuration/60).toFixed(1)}h`}
                      sub={latestHealth.deepSleep!=null?`Deep ${latestHealth.deepSleep}m · REM ${latestHealth.remSleep??'?'}m`:undefined}
                      ok={(latestHealth.sleepDuration/60)>=SLEEP_GOAL_H} />
                  )}
                  {latestHealth.steps != null && (
                    <MetricBox icon={<Footprints className="h-3.5 w-3.5 text-green-400"/>} label="Steps"
                      value={latestHealth.steps.toLocaleString()} sub={`goal ${STEP_GOAL.toLocaleString()}`}
                      ok={latestHealth.steps>=STEP_GOAL} />
                  )}
                  {latestHealth.restingHR != null && (
                    <MetricBox icon={<Heart className="h-3.5 w-3.5 text-red-400"/>} label="Resting HR"
                      value={`${latestHealth.restingHR} bpm`} />
                  )}
                  {latestHealth.readinessScore != null && (
                    <MetricBox icon={<Shield className="h-3.5 w-3.5 text-emerald-400"/>} label="Readiness"
                      value={String(latestHealth.readinessScore)} ok={latestHealth.readinessScore>=70} />
                  )}
                  {latestHealth.hrv != null && (
                    <MetricBox icon={<Activity className="h-3.5 w-3.5 text-primary"/>} label="HRV"
                      value={`${Math.round(latestHealth.hrv)} ms`} />
                  )}
                  {latestHealth.spo2 != null && (
                    <MetricBox icon={<Wind className="h-3.5 w-3.5 text-cyan-400"/>} label="SpO₂"
                      value={`${(latestHealth.spo2 as number).toFixed(1)}%`} ok={(latestHealth.spo2 as number)>=95} />
                  )}
                </div>
                {sleepLogs.length > 1 && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Sleep · 7 days</p>
                    <div className="flex items-end gap-0.5 h-8">
                      {[...healthLogs].reverse().map(l => {
                        const hrs = l.sleepDuration!=null ? l.sleepDuration/60 : 0
                        return (
                          <div key={l.id}
                            className={`flex-1 rounded-sm ${hrs>=7?"bg-primary":"bg-primary/35"}`}
                            style={{height:`${Math.max(10,Math.min(100,(hrs/10)*100))}%`}}
                            title={`${format(l.date,"MMM d")}: ${hrs.toFixed(1)}h`}
                          />
                        )
                      })}
                    </div>
                  </div>
                )}
                {sleepAvg!=null && (
                  <p className="text-xs text-muted-foreground">
                    7-day avg: {(sleepAvg/60).toFixed(1)}h sleep{stepsAvg!=null?` · ${Math.round(stepsAvg).toLocaleString()} steps`:""}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No health data yet</p>
            )}
          </CardContent>
        </Card>
      </Link>
    ),

    calendar: (
      <Link href="/dashboard/calendar" className="block h-full">
        <Card className="card-calendar hover:border-blue-500/40 transition-all cursor-pointer h-full group hover:shadow-lg hover:shadow-blue-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" aria-hidden /> {format(today,"MMMM yyyy")}</span>
              <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex gap-4">
              <MiniMonthCalendar year={today.getFullYear()} month={today.getMonth()} todayDate={today.getDate()} eventsByDay={eventsByDay} />
              <div className="flex-1 min-w-0 border-l pl-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2">{format(today,"MMM d").toUpperCase()}</p>
                {todayEvents.length===0 ? (
                  calendarFailed
                    ? <div><p className="text-sm font-medium text-amber-400">Calendar didn&apos;t answer</p><p className="text-xs text-muted-foreground mt-0.5">Google Calendar failed to load — this may not be a free day.</p></div>
                    : <div><p className="text-sm font-medium">No events</p><p className="text-xs text-muted-foreground mt-0.5">Enjoy your day!</p></div>
                ) : (
                  <div className="space-y-2">
                    {todayEvents.map(e => {
                      const hex = widgetHex(e.color)
                      return (
                        <div key={e.id} className="flex gap-1.5">
                          <div
                            className={`h-1.5 w-1.5 rounded-full mt-1.5 shrink-0 ${hex ? "" : "bg-blue-400"}`}
                            style={hex ? { backgroundColor: hex } : undefined}
                          />
                          <div>
                            <p className="text-xs font-medium leading-tight">{e.title}</p>
                            {e.start&&!e.isAllDay && <p className="text-[10px] text-muted-foreground">{eventTime(e.start, timezone)}</p>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
                {nextEvents.length>0 && (
                  <div className="mt-2 pt-2 border-t space-y-1.5">
                    {nextEvents.slice(0,3).map(e => {
                      const d=parseEDay(e)
                      const hex = widgetHex(e.color)
                      return (
                        <div key={e.id} className="flex gap-1.5">
                          <div
                            className={`h-1.5 w-1.5 rounded-full mt-1.5 shrink-0 ${hex ? "" : "bg-muted-foreground/40"}`}
                            style={hex ? { backgroundColor: hex, opacity: 0.85 } : undefined}
                          />
                          <div>
                            <p className="text-xs text-muted-foreground leading-tight truncate">{e.title}</p>
                            {/* The mobile card already prints the hour; this one said only the day. */}
                            <p className="text-[10px] text-muted-foreground/60">{d?(dayOf(d) === tomorrowStr?"Tomorrow":format(d,"EEE MMM d")):""}{e.start && !e.isAllDay ? ` · ${eventTime(e.start, timezone)}` : ""}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </Link>
    ),

    habits: (
      <QuickHabits habits={habitsWithStreaks.map(h => ({ id: h.id, name: h.name, color: h.color, completedToday: h.completedToday, streak: h.streak }))} />
    ),

    reminders: (
      <Link href="/dashboard/reminders" className="block h-full">
        <Card className={`card-reminders hover:border-primary/40 transition-all cursor-pointer h-full group hover:shadow-lg hover:shadow-primary/5 ${overdueReminders.length>0?"border-red-500/30":""}`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5"><Bell className="h-3.5 w-3.5" aria-hidden /> Reminders</span>
              <div className="flex items-center gap-1">
                {overdueReminders.length>0 && <Badge variant="destructive" className="text-xs py-0 px-1.5">{overdueReminders.length} overdue</Badge>}
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {reminders.length===0 ? (
              reminderTotal === 0
                ? <p className="text-sm text-muted-foreground">No reminders yet — add one.</p>
                : <div className="flex items-center gap-2 text-green-400"><span className="text-lg">✓</span><p className="text-sm font-medium">All clear!</p></div>
            ) : (
              <div className="space-y-1.5">
                {overdueReminders.slice(0,2).map(r => (
                  <div key={r.id} className="flex items-center gap-2">
                    <div className="h-1.5 w-1.5 rounded-full bg-red-400 shrink-0" />
                    <span className="text-sm text-red-300 truncate flex-1">{r.title}</span>
                    <span className="text-xs text-red-400/70 shrink-0">overdue</span>
                  </div>
                ))}
                {dueToday.slice(0,2).map(r => (
                  <div key={r.id} className="flex items-center gap-2">
                    <div className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="text-sm truncate flex-1">{r.title}</span>
                  </div>
                ))}
                {upcomingR.slice(0,3).map(r => (
                  <div key={r.id} className="flex items-center gap-2">
                    <div className="h-1.5 w-1.5 rounded-full bg-muted-foreground shrink-0" />
                    <span className="text-sm truncate flex-1 text-muted-foreground">{r.title}</span>
                    {r.dueDate&&<span className="text-xs text-muted-foreground shrink-0">{format(r.dueDate,"MMM d")}</span>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </Link>
    ),

    gmail: !isFeatureEnabled("gmail") ? null : (
      <Link href="/dashboard/gmail" className="block h-full">
        <Card className="card-gmail hover:border-rose-500/40 transition-all cursor-pointer h-full group hover:shadow-lg hover:shadow-rose-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" aria-hidden /> Gmail</span>
              <div className="flex items-center gap-1">
                {gmailData.unreadCount > 0 && <Badge className="text-xs bg-rose-500 hover:bg-rose-500">{gmailData.unreadCount} unread</Badge>}
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {gmailData.error ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Gmail access needs to be re-granted.</p>
                <ReconnectGoogleButton label="Reconnect Google" className="text-xs h-7 gap-1.5" />
              </div>
            ) : gmailData.messages.length === 0 ? (
              <p className="text-sm text-muted-foreground">Inbox empty</p>
            ) : (
              <div className="space-y-2">
                {gmailData.messages.slice(0, 5).map(m => (
                  <div key={m.id} className="flex items-start gap-2 min-w-0">
                    <div className={`h-1.5 w-1.5 rounded-full shrink-0 mt-1.5 ${m.isUnread ? "bg-rose-400" : "bg-muted-foreground/40"}`} />
                    <div className="min-w-0">
                      <p className={`text-xs leading-tight truncate ${m.isUnread ? "font-semibold" : "text-muted-foreground"}`}>{m.subject}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{m.fromName}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </Link>
    ),

    quicklog: (
      <QuickLog todayWaterMl={waterMl} latestWeight={latestWeightKg} waterGoalMl={WATER_GOAL_ML} />
    ),

    stats: (
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 h-full content-start">
        <Link href="/dashboard/intake">
          <StatTile label="Water today" value={waterMl >= 1000 ? `${(waterMl/1000).toFixed(1)}L` : `${waterMl}ml`}
            sub={waterMl >= WATER_GOAL_ML ? "Goal reached ✓" : `${Math.max(0, WATER_GOAL_ML-waterMl)}ml to go`}
            icon={<Droplets className="h-4 w-4 text-blue-400"/>} ok={waterMl >= WATER_GOAL_ML}
            progress={Math.min(100, (waterMl/WATER_GOAL_ML)*100)} />
        </Link>
        <Link href="/dashboard/intake">
          <StatTile label="Coffee today" value={coffeeMl >= 1000 ? `${(coffeeMl/1000).toFixed(1)}L` : `${coffeeMl}ml`}
            sub={coffeeMl >= 400 ? "Over limit ⚠" : coffeeMl > 0 ? `${400-coffeeMl}ml to limit` : "none yet"}
            icon={<span className="text-base leading-none">☕</span>} ok={coffeeMl > 0 && coffeeMl <= 400} />
        </Link>
        <Link href="/dashboard/focus">
          <StatTile label="Focus today" value={focusMinToday >= 60 ? `${(focusMinToday/60).toFixed(1)}h` : `${focusMinToday}m`}
            sub={focusMinToday >= FOCUS_GOAL_MIN ? "Goal reached ✓" : `goal ${FOCUS_GOAL_MIN}m`}
            icon={<Timer className="h-4 w-4 text-primary"/>} ok={focusMinToday >= FOCUS_GOAL_MIN}
            progress={Math.min(100, (focusMinToday / FOCUS_GOAL_MIN) * 100)} />
        </Link>
        <Link href="/dashboard/habits">
          <StatTile label="Habits today" value={`${doneToday}/${habitsWithStreaks.length}`} icon={<CheckSquare className="h-4 w-4 text-amber-400"/>}
            progress={habitsWithStreaks.length > 0 ? (doneToday/habitsWithStreaks.length)*100 : 0} />
        </Link>
        {todayMedTags.length > 0 ? (
          <Link href="/dashboard/intake?tab=meds">
            <StatTile label="Taken today" value={`${todayMedTags.length}`}
              sub={todayMedTags.slice(0, 2).join(", ") + (todayMedTags.length > 2 ? ` +${todayMedTags.length - 2}` : "")}
              icon={<span className="text-base leading-none">💊</span>} ok />
          </Link>
        ) : null}
      </div>
    ),

    insights: <InsightsPanel />,
    notes: <NotesWidget />,
    screentime: isFeatureEnabled("screentime") ? <ScreenTimeCard /> : null,
    location: <LocationCard />,
    // The AC is the owner's device on the owner's credentials; /api/home serves it to no one else.
    ac: isHomeOwner(session.user.email) ? <AcCard /> : null,
    quests: <DailyQuests />,
    quickstart: <QuickStart hasCheckin={hasCheckedInToday} hasHabits={habits.length > 0} accountAgeDays={accountAgeDays} />,
  }

  // On phones the Today view (gauge, sleep/heart cards, calendar, timeline)
  // is the single source for these — drop their grid twins from the mobile stack.
  const craftedGreeting = `${getTimeGreeting(timezone).replace(/^\w/, c => c.toUpperCase())}, ${session!.user.name?.split(" ")[0] ?? "there"}`
  const craftedDate = format(today, "EEE d MMM")
  const latestIsToday = latestHealth != null && latestHealth.date.toISOString().slice(0, 10) === todayStr
  let phoneNightMin: number | null = null
  if (!latestIsToday || latestHealth?.sleepDuration == null) {
    const phoneSegs = await prisma.phoneSleepSegment.findMany({
      where: { userId, status: 0, end: { gte: todayStart, lte: todayEnd } },
      select: { start: true, end: true },
    }).catch(() => [] as { start: Date; end: Date }[])
    const longest = phoneSegs
      .map(s => Math.round((s.end.getTime() - s.start.getTime()) / 60_000))
      .sort((a, b) => b - a)[0]
    if (longest != null && longest >= 180) phoneNightMin = longest
  }
  const hasTodaySleep = (latestIsToday && latestHealth?.sleepDuration != null) || phoneNightMin != null
  const ringsHeading = hasTodaySleep || latestIsToday || !latestHealth
    ? "Today"
    : "Latest · " + format(latestHealth.date, "EEE d MMM")
  const heartPts = await loadHeartPoints(userId, latestHealth?.date)
  const wearable = !!ouraToken || latestHealth?.readinessScore != null || latestHealth?.activityScore != null

  return (
    <>
      <div className="crafted-only">
        <PlaceOrderPromptCard />
      <LocationGapWarning />
      </div>
      <CraftedToday
        greeting={craftedGreeting}
        dateLabel={craftedDate}
        ringsHeading={ringsHeading}
        source={{
          sleepScore: latestIsToday ? (latestHealth?.sleepScore ?? null) : (phoneNightMin != null ? null : (latestHealth?.sleepScore ?? null)),
          sleepDurationMin: latestIsToday
            ? (latestHealth?.sleepDuration ?? phoneNightMin)
            : (phoneNightMin ?? latestHealth?.sleepDuration ?? null),
          readinessScore: latestHealth?.readinessScore ?? null,
          activityScore: latestHealth?.activityScore ?? null,
          steps: latestHealth?.steps ?? null,
          activeMinutes: latestHealth?.activeMinutes ?? null,
          hrv: latestHealth?.hrv ?? null,
          ouraConnected: !!ouraToken,
          heartPoints: heartPts,
        }}
        goals={{ sleepH: SLEEP_GOAL_H, steps: STEP_GOAL }}
        sourceLabel={wearable ? "Wearable" : "Phone"}
        sleepDebtH={sleepDebtHours(weeklySleepDebt(healthLogs, todayStr, SLEEP_GOAL_H))}
        vitals={
          <Suspense fallback={<p className="text-sm text-muted-foreground">Checking last night against your baselines…</p>}>
            <VitalsCard userId={userId} />
            <DayNightVitals userId={userId} />
          </Suspense>
        }
        gettingStarted={
          <CraftedGettingStarted
            hasCheckin={hasCheckedInToday}
            hasHabits={habits.length > 0}
            hasSource={!!ouraToken || !!latestHealth}
            skippedOnboarding={skippedRow?.value === "true"}
            accountAgeDays={accountAgeDays}
          />
        }
      />
      <div className="original-only">
        <DashboardGrid
          header={header}
          blocks={blocks}
          mobileHidden={["health", "calendar", "habits", "reminders", "stats"]}
        />
      </div>
    </>
  )
}

function MetricBox({ icon, label, value, sub, ok }: {
  icon: React.ReactNode; label: string; value: string; sub?: string; ok?: boolean
}) {
  return (
    <div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground mb-0.5">{icon}{label}</div>
      <span className={`text-sm font-bold ${ok===true?"text-green-400":ok===false?"text-amber-400":""}`}>{value}</span>
      {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  )
}

function StatTile({ label, value, sub, icon, ok, progress }: {
  label: string; value: string; sub?: string; icon: React.ReactNode; ok?: boolean; progress?: number
}) {
  return (
    <div className={`rounded-xl border px-4 py-3 flex items-center gap-3 transition-all cursor-pointer hover:border-primary/30 hover:shadow-sm bg-gradient-to-br from-primary/5 to-card ${ok === true ? "border-green-500/30" : ""}`}>
      {icon}
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground tracking-wide">{label}</p>
        <p className={`text-lg font-bold tabular-nums ${ok === true ? "text-green-400" : ""}`}>{value}</p>
        {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
        {progress !== undefined && (
          <div className="mt-1.5 h-1 bg-secondary rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${progress}%`,
                background: ok ? "linear-gradient(90deg, #22c55e, #4ade80)" : "linear-gradient(90deg, var(--primary), color-mix(in srgb, var(--primary) 70%, #fff))",
              }}
            />
          </div>
        )}
      </div>
    </div>
  )
}
