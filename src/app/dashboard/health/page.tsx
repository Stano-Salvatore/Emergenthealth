import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { scoreHex } from "@/lib/score-color"
export const metadata: Metadata = { title: "Health" }

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { HealthEntryForm } from "@/components/health/HealthEntryForm"
import { OuraSyncButton } from "@/components/health/OuraSyncButton"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { CraftedHealthRings } from "@/components/crafted/CraftedHealthRings"
import { CraftedHealthMetrics, craftedMetricIcons } from "@/components/crafted/CraftedHealthMetrics"
import {
  SleepChart, StepsChart, HRChart, WeightChart, ActivityChart,
  ReadinessChart, HRVChart, SpO2Chart, ActivityScoreChart,
  StressRecoveryChart, BreathingRateChart, MoodChart,
  type ChartDay,
} from "@/components/health/HealthCharts"
import {
  Moon, Footprints, Heart, Scale, Zap, Activity, Thermometer, Wind, Shield,
  TrendingDown, TrendingUp, Minus, Eye, Bed, Clock, RefreshCw, HeartPulse,
  Cake, Droplets, Smile, Bike, Dumbbell, PersonStanding, Waves, Flower2,
  Armchair, Flame, Leaf, Utensils,
} from "lucide-react"
import { format } from "date-fns"
import LabsPage from "@/app/dashboard/labs/page"
import BodyPage from "@/app/dashboard/body/page"
import { isFeatureEnabled } from "@/lib/features"
import { getGoals } from "@/lib/goals"
import { localDateStr, addDaysISO } from "@/lib/local-date"
import { getUserTimezone } from "@/lib/user-timezone"
import { readSyncStatus } from "@/lib/sync-status-store"
import { explainBlanks, listPhrase, scopeRemedy, type SyncStatus } from "@/lib/sync-status"
import { sleepDebtWindow, weeklySleepDebt, sleepRegularity } from "@/lib/sleep-rhythm"
import { loadHeartPoints } from "@/lib/health-connect-import"
import { InfoNote } from "@/components/ui/info-note"
import { loadMoodByDay, moodDay } from "@/lib/mood-series"
import { loadWeightSeries } from "@/lib/weight-series"
import { RelevantPatterns } from "@/components/insights/RelevantPatterns"
import { BreathingNightsCard } from "@/components/vitals/BreathingNightsCard"
import { DayNightVitals } from "@/components/vitals/DayNightVitals"

interface StravaActivityRow {
  id: string
  type: string
  name: string | null
  distanceM: number | null
  movingTimeSec: number
  startDate: Date
  day: string
}


// This page renders on the server, where date-fns `format` uses the server's
// clock — UTC on Vercel. A bedtime of 19:23 was being shown as 17:23. Times
// belong to the person who slept them, so they render in their zone.
function hhmm(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d)
}

export default async function HealthPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const activeTab = tab ?? "metrics"

  const session = await auth()
  if (!session?.user?.id) return null
  const userId = session.user.id

  const userGoals = await getGoals(userId)
  const STEP_GOAL = userGoals.steps
  const SLEEP_GOAL_H = userGoals.sleepH
  const READINESS_GOAL = userGoals.readinessMin

  if (activeTab === "weight") {
    redirect("/dashboard/health?tab=body")
  }
  if (activeTab === "body") {
    return (
      <div className="space-y-6">
        <CraftedHeader />
        <BodyPage />
      </div>
    )
  }
  if (activeTab === "labs" && isFeatureEnabled("labs")) {
    return (
      <div className="space-y-6">
        <CraftedHeader />
        <LabsPage />
      </div>
    )
  }

  const ouraToken = await prisma.ouraToken.findUnique({ where: { userId }, select: { id: true } })
  const isOuraConnected = !!ouraToken

  // 14 days back from the user's today, not the server's — on UTC the window
  // slipped a day for anyone east of Greenwich late in the evening.
  const timezone = await getUserTimezone(userId)
  const since14str = addDaysISO(localDateStr(timezone), -14)
  const stravaActivities = await prisma.stravaActivity.findMany({
    where: { userId, day: { gte: since14str } },
    orderBy: { startDate: "desc" },
    take: 30,
    select: { id: true, type: true, name: true, distanceM: true, movingTimeSec: true, startDate: true, day: true },
  }).catch(() => [] as StravaActivityRow[])

  const since30 = new Date()
  since30.setDate(since30.getDate() - 29)

  // Sixty nights, three columns, for the regularity card below: enough to put
  // the last month beside the month before it. Deliberately its own query
  // rather than widening `logs` to 60 — that array is what every chart on this
  // page is drawn from, and doubling it would silently double every x-axis.
  const since60 = new Date()
  since60.setDate(since60.getDate() - 59)
  const rhythmRows = await prisma.healthLog.findMany({
    where: { userId, date: { gte: since60 } },
    orderBy: { date: "desc" },
    select: { date: true, sleepStart: true, sleepEnd: true },
  }).catch(() => [] as { date: Date; sleepStart: Date | null; sleepEnd: Date | null }[])

  const [moodByDay, logs] = await Promise.all([
    // The mood line on the chart, from both tables. It read MoodLog alone,
    // and since the dashboard's mood buttons came off, the morning check-in
    // is where most moods are answered — so the line had quietly emptied.
    loadMoodByDay(userId, moodDay(since30), "9999-12-31"),
    prisma.healthLog.findMany({
    where: { userId },
    orderBy: { date: "desc" },
    take: 30,
    select: {
      id: true,
      date: true,
      sleepDuration: true,
      deepSleep: true,
      remSleep: true,
      lightSleep: true,
      steps: true,
      restingHR: true,
      weight: true,
      activeMinutes: true,
      caloriesBurned: true,
      readinessScore: true,
      hrv: true,
      spo2: true,
      skinTemp: true,
      sleepEfficiency: true,
      sleepLatency: true,
      cardiovascularAge: true,
      pulseWaveVelocity: true,
      vo2Max: true,
      resilienceLevel: true,
      stressHigh: true,
      totalCalories: true,
      distanceKm: true,
      breathingRate: true,
      awakeTime: true,
      timeInBed: true,
      restlessPeriods: true,
      activityScore: true,
      recoveryHigh: true,
      sedentaryTime: true,
      breathingDisturbance: true,
      sleepStart: true,
      sleepEnd: true,
      sleepScore: true,
    },
  }),
  ])


  const recent7 = logs.slice(0, 7)
  const prior7  = logs.slice(7, 14)
  // Activity is still accumulating today, so today's partial steps, active
  // minutes and activity score would drag a daily average down. Overnight
  // metrics (sleep, HRV, resting HR, readiness) are complete for today.
  const todayISOForAvg = localDateStr(timezone)
  const fullDays = logs.filter(l => l.date.toISOString().slice(0, 10) < todayISOForAvg)
  const recentFull7 = fullDays.slice(0, 7)
  const priorFull7 = fullDays.slice(7, 14)
  function avg(arr: (number | null)[]) {
    const vals = arr.filter((v): v is number => v != null)
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }

  const avgSleepMin     = avg(recent7.map(l => l.sleepDuration))
  const avgSteps        = avg(recentFull7.map(l => l.steps))
  const avgHR           = avg(recent7.map(l => l.restingHR))
  // Weight from both tables (lib/weight-series), and the card says LATEST,
  // so it shows the latest reading — it used to show a 7-day mean of the
  // ring's column under that label.
  const weightSeries = await loadWeightSeries(userId, 30)
  const todayISO = localDateStr(timezone)
  const weightRecent = weightSeries.filter(p => p.date >= addDaysISO(todayISO, -6))
  const weightPrior = weightSeries.filter(p => p.date < addDaysISO(todayISO, -6))
  const latestWeight    = weightSeries.length ? weightSeries[weightSeries.length - 1].kg : null
  const avgWeight       = avg(weightRecent.map(p => p.kg))
  const avgActiveMins   = avg(recentFull7.map(l => l.activeMinutes))
  const avgReadiness    = avg(recent7.map(l => l.readinessScore))
  const avgHRV          = avg(recent7.map(l => l.hrv))
  const avgSpo2         = avg(recent7.map(l => l.spo2))
  const avgActivityScore = avg(recentFull7.map(l => l.activityScore))
  const avgSleepScore   = avg(recent7.map(l => l.sleepScore))

  // Week-over-week trend: "+0.4h", "-312", … next to each 7-day average.
  // lowerIsBetter flips the good/bad coloring (resting HR, sedentary time).
  function trend(cur: number | null, prev: number | null, opts: {
    digits?: number; suffix?: string; lowerIsBetter?: boolean; minDelta?: number
  } = {}): { text: string; good: boolean; up: boolean } | null {
    if (cur == null || prev == null) return null
    const d = cur - prev
    if (Math.abs(d) < (opts.minDelta ?? 0)) return null
    const num = (opts.digits ?? 0) > 0 ? Math.abs(d).toFixed(opts.digits) : Math.round(Math.abs(d)).toLocaleString()
    return {
      text: `${num}${opts.suffix ?? ""}`,
      good: opts.lowerIsBetter ? d < 0 : d > 0,
      up: d >= 0,
    }
  }

  const tSleepScore = trend(avgSleepScore, avg(prior7.map(l => l.sleepScore)), { minDelta: 1 })
  const tSleep      = trend(
    avgSleepMin != null ? avgSleepMin / 60 : null,
    (() => { const p = avg(prior7.map(l => l.sleepDuration)); return p != null ? p / 60 : null })(),
    { digits: 1, suffix: "h", minDelta: 0.1 })
  const tSteps      = trend(avgSteps, avg(priorFull7.map(l => l.steps)), { minDelta: 100 })
  const tHR         = trend(avgHR, avg(prior7.map(l => l.restingHR)), { lowerIsBetter: true, minDelta: 1 })
  const tActive     = trend(avgActiveMins, avg(priorFull7.map(l => l.activeMinutes)), { suffix: "m", minDelta: 3 })
  const tReadiness  = trend(avgReadiness, avg(prior7.map(l => l.readinessScore)), { minDelta: 1 })
  const tHRV        = trend(avgHRV, avg(prior7.map(l => l.hrv)), { suffix: "ms", minDelta: 1 })
  const tActivityScore = trend(avgActivityScore, avg(priorFull7.map(l => l.activityScore)), { minDelta: 1 })
  const tWeight     = (() => {
    const t = trend(avgWeight, avg(weightPrior.map(p => p.kg)), { digits: 1, suffix: "kg", minDelta: 0.1 })
    return t ? { text: t.text, good: null, up: t.up } : null   // weight direction isn't inherently good or bad
  })()

  // Sleep debt over the last seven nights. The arithmetic lives in
  // sleep-rhythm.ts because this screen, the Week screen and Emergy's scripted
  // answer were each doing it themselves and two of them disagreed.
  const debt          = weeklySleepDebt(logs, todayISO, SLEEP_GOAL_H)
  const debtNights    = sleepDebtWindow(logs, todayISO)
  const debtMin       = debt?.shortfallMin ?? 0   // positive = in debt
  const debtGoalMin   = (debt?.goalMin ?? 0) * (debt?.nights ?? 0)
  const debtActualMin = debtGoalMin - debtMin

  // How regular the hours are — the other number Oura shows and its API does
  // not. Split into the last 30 nights and the 30 before so it is read against
  // this account's own history rather than a population average nobody here
  // can check.
  const asRhythm = (rows: typeof rhythmRows) =>
    rows.map(r => ({ date: localDateStr(timezone, r.date), sleepStart: r.sleepStart, sleepEnd: r.sleepEnd }))
  const rhythmNow    = sleepRegularity(asRhythm(rhythmRows.slice(0, 30)), timezone)
  const rhythmBefore = sleepRegularity(asRhythm(rhythmRows.slice(30)), timezone)
  const rhythmShift  = rhythmNow && rhythmBefore ? rhythmNow.sri - rhythmBefore.sri : null

  const weightByDay = new Map(weightSeries.map(p => [p.date, p.kg]))
  const chartData: ChartDay[] = logs.map(l => ({
    date: format(l.date, "MMM d"),
    sleepH:        l.sleepDuration != null ? Math.round((l.sleepDuration / 60) * 10) / 10 : null,
    deepMin:       l.deepSleep ?? null,
    remMin:        l.remSleep ?? null,
    lightMin:      l.lightSleep ?? null,
    awakeMin:      l.awakeTime ?? null,
    steps:         l.steps ?? null,
    restingHR:     l.restingHR ?? null,
    weight:        weightByDay.get(l.date.toISOString().slice(0, 10)) ?? l.weight ?? null,
    activeMin:     l.activeMinutes ?? null,
    calories:      l.caloriesBurned ?? null,
    readiness:     l.readinessScore ?? null,
    hrv:           l.hrv ?? null,
    spo2:          l.spo2 ?? null,
    distanceKm:    l.distanceKm ?? null,
    breathingRate: l.breathingRate ?? null,
    activityScore: l.activityScore ?? null,
    stressHigh:    l.stressHigh ?? null,
    recoveryHigh:  l.recoveryHigh ?? null,
    sedentaryMin:  l.sedentaryTime ?? null,
    mood:          moodByDay.get(moodDay(l.date)) ?? null,
  }))

  const latestLog = logs[0] ?? null
  const heartPts = await loadHeartPoints(userId, latestLog?.date)

  // Why the slow Oura figures below are blank, when they are.
  //
  // These four arrive from three endpoints Oura publishes on its own cadence,
  // and each box is guarded by `!= null` — so a missing figure renders as
  // nothing at all, which reads as "we never asked" whatever the truth was.
  // The last sync recorded which of the three refused, which came back empty,
  // and which returned rows; this turns that into the one line the empty space
  // was missing. Says nothing when nothing was recorded.
  const ouraRun = (await readSyncStatus(userId).catch(() => ({} as SyncStatus))).oura
  const blankReasons = explainBlanks("Oura", [
    { label: "cardio capacity", endpoint: "vO2_max", present: latestLog?.vo2Max != null },
    { label: "vascular age", endpoint: "daily_cardiovascular_age", present: latestLog?.cardiovascularAge != null },
    { label: "pulse wave velocity", endpoint: "daily_cardiovascular_age", present: latestLog?.pulseWaveVelocity != null },
    { label: "resilience", endpoint: "daily_resilience", present: latestLog?.resilienceLevel != null },
  ].filter(f => !f.present), ouraRun)
  // Said once under the group rather than after each reason: four figures
  // refused over two missing scopes is one thing to do, not four.
  const blankRemedy = blankReasons.length > 0 ? scopeRemedy("Oura", ouraRun) : null

  return (
    <div className="space-y-6">
      {/* ── header ── */}
      <CraftedHeader
        eyebrow={`${logs.length} days of data`}
        title="Health"
        action={<HealthEntryForm />}
      />
      <div className="original-only flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold">Health</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {/* Provenance only when it is known. Rows carry no source, so
                this used to credit a ring to Health Connect, Samsung and
                hand-logged days alike. */}
            {logs.length} days of data{isOuraConnected ? " · synced from Oura Ring" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isOuraConnected && <OuraSyncButton />}
          <HealthEntryForm />
        </div>
      </div>

      {logs.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Moon className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
            <h3 className="text-base font-semibold text-foreground">No health data yet</h3>
            <p className="mt-2 text-sm text-muted-foreground">Get started with one of these options:</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground text-left">
              <li className="flex items-start gap-2">
                <span className="text-primary mt-0.5 shrink-0">•</span>
                <span>
                  Connect Oura Ring in{" "}
                  <a href="/dashboard/settings#health" className="text-primary underline underline-offset-2 hover:text-primary/80 transition-colors">
                    Settings → Data connections
                  </a>
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-primary mt-0.5 shrink-0">•</span>
                <span>Or click <span className="font-medium text-foreground">&quot;Log Day&quot;</span> to add data manually</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* ── today's scores hero ── */}
          {latestLog && (
            <CraftedHealthRings
              dateLabel={format(latestLog.date, "EEE, d MMM")}
              source={{
                sleepScore: latestLog.sleepScore,
                sleepDurationMin: latestLog.sleepDuration,
                readinessScore: latestLog.readinessScore,
                activityScore: latestLog.activityScore,
                steps: latestLog.steps,
                activeMinutes: latestLog.activeMinutes,
                hrv: latestLog.hrv,
                ouraConnected: isOuraConnected,
                heartPoints: heartPts,
              }}
              goals={{ sleepH: SLEEP_GOAL_H, steps: STEP_GOAL }}
            />
          )}
          {latestLog && (latestLog.sleepScore != null || latestLog.readinessScore != null || latestLog.activityScore != null) && (
            <Card className="original-only">
              <CardContent className="py-5">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                  <p className="text-sm font-medium">{format(latestLog.date, "EEEE, MMM d")}</p>
                  <p className="text-xs text-muted-foreground">latest synced day</p>
                </div>
                <div className="flex items-center justify-around flex-wrap gap-4">
                  <ScoreRing label="Sleep" score={latestLog.sleepScore}
                    sub={latestLog.sleepDuration != null ? `${(latestLog.sleepDuration / 60).toFixed(1)}h` : undefined} />
                  <ScoreRing label="Readiness" score={latestLog.readinessScore}
                    sub={latestLog.hrv != null ? `${Math.round(latestLog.hrv)}ms HRV` : undefined} />
                  <ScoreRing label="Activity" score={latestLog.activityScore}
                    sub={latestLog.steps != null ? `${latestLog.steps.toLocaleString()} steps` : undefined} />
                </div>
              </CardContent>
            </Card>
          )}

          <CraftedHealthMetrics
            sleep={[
              { key: "sleepScore", icon: craftedMetricIcons.sleep, label: "Sleep score",
                today: latestLog?.sleepScore != null ? `${Math.round(latestLog.sleepScore)}` : "—",
                average: avgSleepScore != null ? `${Math.round(avgSleepScore)}` : "—",
                hint: "goal 85+", delta: tSleepScore },
              { key: "sleepH", icon: craftedMetricIcons.sleep, label: "Sleep duration",
                today: latestLog?.sleepDuration != null ? `${(latestLog.sleepDuration / 60).toFixed(1)}h` : "—",
                average: avgSleepMin != null ? `${(avgSleepMin / 60).toFixed(1)}h` : "—",
                hint: `goal ${SLEEP_GOAL_H}h`, delta: tSleep },
            ]}
            recovery={[
              { key: "readiness", icon: craftedMetricIcons.readiness, label: "Readiness",
                today: latestLog?.readinessScore != null ? `${Math.round(latestLog.readinessScore)}` : "—",
                average: avgReadiness != null ? `${Math.round(avgReadiness)}` : "—",
                hint: `goal ${READINESS_GOAL}+`, delta: tReadiness },
              { key: "hrv", icon: craftedMetricIcons.hrv, label: "HRV",
                today: latestLog?.hrv != null ? `${Math.round(latestLog.hrv)} ms` : "—",
                average: avgHRV != null ? `${Math.round(avgHRV)} ms` : "—", delta: tHRV },
              { key: "rhr", icon: craftedMetricIcons.heart, label: "Resting heart rate",
                today: latestLog?.restingHR != null ? `${Math.round(latestLog.restingHR)} bpm` : "—",
                average: avgHR != null ? `${Math.round(avgHR)} bpm` : "—", delta: tHR },
              { key: "spo2", icon: craftedMetricIcons.spo2, label: "SpO₂",
                today: latestLog?.spo2 != null ? `${latestLog.spo2.toFixed(1)}%` : "—",
                average: avgSpo2 != null ? `${avgSpo2.toFixed(1)}%` : "—" },
              { key: "weight", icon: craftedMetricIcons.weight, label: "Weight",
                today: latestWeight != null ? `${latestWeight.toFixed(1)} kg` : "—",
                average: avgWeight != null ? `${avgWeight.toFixed(1)} kg` : "—", delta: tWeight },
            ]}
            activity={[
              { key: "steps", icon: craftedMetricIcons.steps, label: "Steps",
                today: latestLog?.steps != null ? latestLog.steps.toLocaleString() : "—",
                average: avgSteps != null ? Math.round(avgSteps).toLocaleString() : "—",
                hint: `goal ${STEP_GOAL.toLocaleString()}`, delta: tSteps },
              { key: "active", icon: craftedMetricIcons.active, label: "Active minutes",
                today: latestLog?.activeMinutes != null ? `${Math.round(latestLog.activeMinutes)} min` : "—",
                average: avgActiveMins != null ? `${Math.round(avgActiveMins)} min` : "—", delta: tActive },
              { key: "activityScore", icon: craftedMetricIcons.active, label: "Activity score",
                today: latestLog?.activityScore != null ? `${Math.round(latestLog.activityScore)}` : "—",
                average: avgActivityScore != null ? `${Math.round(avgActivityScore)}` : "—",
                hint: "goal 70+", delta: tActivityScore },
            ]}
          />

          {/* ── 7-day summary (vs the week before) ── */}
          <div className="original-only grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-10 gap-3">
            <SummaryCard icon={<Moon className="h-4 w-4 text-primary" />} label="Sleep score"
              value={avgSleepScore != null ? `${Math.round(avgSleepScore)}` : "—"}
              good={avgSleepScore != null && avgSleepScore >= 85} target="goal 85+" delta={tSleepScore} />
            <SummaryCard icon={<Moon className="h-4 w-4 text-primary" />} label="Avg sleep"
              value={avgSleepMin != null ? `${(avgSleepMin / 60).toFixed(1)}h` : "—"}
              good={avgSleepMin != null && avgSleepMin / 60 >= SLEEP_GOAL_H} target={`goal ${SLEEP_GOAL_H}h`} delta={tSleep} />
            <SummaryCard icon={<Footprints className="h-4 w-4 text-move" />} label="Avg steps"
              value={avgSteps != null ? Math.round(avgSteps).toLocaleString() : "—"}
              good={avgSteps != null && avgSteps >= STEP_GOAL} target={`goal ${STEP_GOAL.toLocaleString()}`} delta={tSteps} />
            <SummaryCard icon={<Heart className="h-4 w-4 text-heart" />} label="Avg resting HR"
              value={avgHR != null ? `${Math.round(avgHR)} bpm` : "—"} delta={tHR} />
            <SummaryCard icon={<Scale className="h-4 w-4 text-life" />} label="Latest weight"
              value={latestWeight != null ? `${latestWeight.toFixed(1)} kg` : "—"} delta={tWeight} />
            <SummaryCard icon={<Zap className="h-4 w-4 text-move" />} label="Avg active"
              value={avgActiveMins != null ? `${Math.round(avgActiveMins)} min` : "—"} delta={tActive} />
            <SummaryCard icon={<Shield className="h-4 w-4 text-move" />} label="Avg readiness"
              value={avgReadiness != null ? `${Math.round(avgReadiness)}` : "—"}
              good={avgReadiness != null && avgReadiness >= READINESS_GOAL} target={`goal ${READINESS_GOAL}+`} delta={tReadiness} />
            <SummaryCard icon={<Activity className="h-4 w-4 text-primary" />} label="Avg HRV"
              value={avgHRV != null ? `${Math.round(avgHRV)} ms` : "—"} delta={tHRV} />
            <SummaryCard icon={<Wind className="h-4 w-4 text-heart" />} label="Avg SpO₂"
              value={avgSpo2 != null ? `${avgSpo2.toFixed(1)}%` : "—"}
              good={avgSpo2 != null && avgSpo2 >= 95} />
            <SummaryCard icon={<Zap className="h-4 w-4 text-move" />} label="Avg activity"
              value={avgActivityScore != null ? `${Math.round(avgActivityScore)}` : "—"}
              good={avgActivityScore != null && avgActivityScore >= 70} target="goal 70+" delta={tActivityScore} />
          </div>

          {/* ── sleep debt ── */}
          {debt && (
            <Card className={debtMin > 120 ? "border-status-off/30" : debtMin > 0 ? "border-status-watch/30" : "border-status-on/30"}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Moon className="h-4 w-4 text-primary" />
                    Sleep debt — last {debt.nights} nights
                  </CardTitle>
                  <Badge variant="secondary" className={`text-xs font-semibold flex items-center gap-1 ${debtMin > 120 ? "text-status-off" : debtMin > 0 ? "text-status-watch" : "text-status-on"}`}>
                    {debtMin > 120 ? <TrendingDown className="h-3 w-3" /> : debtMin > 0 ? <Minus className="h-3 w-3" /> : <TrendingUp className="h-3 w-3" />}
                    {debtMin > 0 ? `${(debtMin / 60).toFixed(1)}h in debt` : `${(Math.abs(debtMin) / 60).toFixed(1)}h surplus`}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Goal progress */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Actual sleep</span>
                    <span className="tabular-nums">{(debtActualMin / 60).toFixed(1)}h of {(debtGoalMin / 60).toFixed(0)}h goal</span>
                  </div>
                  <Progress value={Math.min((debtActualMin / debtGoalMin) * 100, 100)}
                    className={`h-2 ${debtMin > 120 ? "[&>div]:bg-status-off" : debtMin > 0 ? "[&>div]:bg-status-watch" : "metrics-debt-progress-met [&>div]:bg-status-on"}`} />
                </div>

                {/* Per-night bars */}
                <div className="flex items-end gap-1.5" style={{ height: 56 }}>
                  {debtNights.map((log, i) => {
                    const h = log.sleepDuration != null ? log.sleepDuration / 60 : 0
                    const pct = Math.min((h / (SLEEP_GOAL_H + 2)) * 100, 100)
                    const goalPct = (SLEEP_GOAL_H / (SLEEP_GOAL_H + 2)) * 100
                    const color = h === 0
                      ? "metrics-debt-bar-empty bg-secondary"
                      : h >= SLEEP_GOAL_H
                        ? "metrics-debt-bar-met bg-status-on"
                        : h >= 6
                          ? "metrics-debt-bar-short bg-status-watch"
                          : "metrics-debt-bar-poor bg-status-off"
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center gap-1 relative" style={{ height: 56 }}>
                        {/* Goal line */}
                        <div className="absolute w-full border-t border-dashed border-muted-foreground/30"
                          style={{ bottom: `${goalPct}%` }} />
                        {/* Bar */}
                        <div className="absolute bottom-5 w-full flex items-end" style={{ height: "80%" }}>
                          <div className={`w-full rounded-sm transition-all ${color}`}
                            style={{ height: `${pct}%`, minHeight: h > 0 ? 3 : 0 }} />
                        </div>
                        {/* Day label */}
                        <span className="absolute bottom-0 text-[9px] text-muted-foreground">
                          {format(log.date, "EEE")}
                        </span>
                      </div>
                    )
                  })}
                </div>

                {/* Tip */}
                {debtMin > 120 && (
                  <p className="text-xs text-muted-foreground bg-status-off/5 border border-status-off/15 rounded-lg px-3 py-2">
                    You are {(debtMin / 60).toFixed(1)}h short this week. Adding 30–45 min earlier each night is gentler than trying to repay a large debt in one go.
                  </p>
                )}
                {debtMin <= 0 && (
                  <p className="text-xs text-muted-foreground bg-status-on/5 border border-status-on/15 rounded-lg px-3 py-2">
                    You are on track — {(Math.abs(debtMin) / 60).toFixed(1)}h ahead of your sleep goal this week.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* ── sleep regularity ── */}
          {rhythmNow && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Moon className="h-4 w-4 text-primary" />
                    Sleep regularity — last {rhythmNow.pairs + 1} nights
                  </CardTitle>
                  {rhythmShift != null && Math.abs(rhythmShift) >= 2 && (
                    <Badge variant="secondary" className={`text-xs font-semibold flex items-center gap-1 ${rhythmShift > 0 ? "text-status-on" : "text-status-watch"}`}>
                      {rhythmShift > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                      {rhythmShift > 0 ? "+" : ""}{rhythmShift} vs the month before
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums font-mono">{rhythmNow.sri}</span>
                  <span className="text-xs text-muted-foreground">out of 100</span>
                </div>
                {/* Not a bar chart of nights: the number is about pairs of days,
                    and a per-night bar would invite reading one night as
                    "irregular", which it cannot be on its own. */}
                <div className="metrics-sleep-track h-2 rounded-full bg-secondary overflow-hidden">
                  <div className="metrics-sleep-fill h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, rhythmNow.sri))}%` }} />
                </div>
                <p className="original-only text-xs text-muted-foreground leading-relaxed">
                  For every minute of the clock, how often you were in the same state — asleep or awake —
                  on two days running. 100 is the same hours every day; 0 is today telling you nothing about tomorrow.
                  {rhythmBefore != null && rhythmShift != null && Math.abs(rhythmShift) < 2 && " Level with the month before."}
                </p>
                {rhythmBefore != null && rhythmShift != null && Math.abs(rhythmShift) < 2 && (
                  <p className="crafted-only text-xs text-muted-foreground leading-relaxed">Level with the month before.</p>
                )}
                <div className="original-only">
                  <InfoNote label="How sleep regularity is measured">
                    <p>
                      Read off the time you were in bed, which is the window a wearable reports — lying awake at 04:00 counts
                      as asleep here. Nights with no recording are left out rather than counted as a day spent up, so this
                      is {rhythmNow.pairs} {rhythmNow.pairs === 1 ? "pair" : "pairs"} of days, not every pair in the month.
                    </p>
                  </InfoNote>
                </div>
                <div className="crafted-only">
                  <InfoNote label="How sleep regularity is measured">
                    <p>
                      For every minute of the clock, how often you were in the same state — asleep or awake —
                      on two days running. 100 is the same hours every day; 0 is today telling you nothing about tomorrow.
                    </p>
                    <p>
                      Read off the time you were in bed, which is the window a wearable reports — lying awake at 04:00 counts
                      as asleep here. Nights with no recording are left out rather than counted as a day spent up, so this
                      is {rhythmNow.pairs} {rhythmNow.pairs === 1 ? "pair" : "pairs"} of days, not every pair in the month.
                    </p>
                  </InfoNote>
                </div>
              </CardContent>
            </Card>
          )}

          {/* ── latest day detail ── */}
          {latestLog && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <CardTitle className="text-base font-medium min-w-0">
                    {format(latestLog.date, "EEEE, MMM d")} — latest
                  </CardTitle>
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    {latestLog.sleepScore != null && (
                      <Badge variant="secondary" className="text-xs tabular-nums font-mono text-foreground">
                        Sleep {latestLog.sleepScore}
                      </Badge>
                    )}
                    {latestLog.readinessScore != null && (
                      <Badge variant="secondary" className="text-xs tabular-nums font-mono text-foreground">
                        Readiness {latestLog.readinessScore}
                      </Badge>
                    )}
                    {latestLog.activityScore != null && (
                      <Badge variant="secondary" className="text-xs tabular-nums font-mono text-foreground">
                        Activity {latestLog.activityScore}
                      </Badge>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Sleep section */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide">Sleep</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <StatBox icon={<Moon className="h-4 w-4 text-primary" />} label="Sleep"
                      value={latestLog.sleepDuration != null ? `${(latestLog.sleepDuration / 60).toFixed(1)}h` : "—"} />
                    <StatBox icon={<Moon className="h-4 w-4 text-sleep" />} label="Deep / REM"
                      value={latestLog.deepSleep != null || latestLog.remSleep != null
                        ? `${latestLog.deepSleep ?? "?"}m / ${latestLog.remSleep ?? "?"}m` : "—"} />
                    {latestLog.awakeTime != null && (
                      <StatBox icon={<Eye className="h-4 w-4 text-sleep" />} label="Awake"
                        value={`${latestLog.awakeTime} min`} />
                    )}
                    {latestLog.timeInBed != null && (
                      <StatBox icon={<Bed className="h-4 w-4 text-sleep" />} label="Time in bed"
                        value={`${(latestLog.timeInBed / 60).toFixed(1)}h`} />
                    )}
                    {latestLog.sleepEfficiency != null && (
                      <StatBox icon={<Zap className="h-4 w-4 text-sleep" />} label="Efficiency"
                        value={`${latestLog.sleepEfficiency}%`} />
                    )}
                    {latestLog.sleepLatency != null && (
                      <StatBox icon={<Clock className="h-4 w-4 text-sleep" />} label="Latency"
                        value={`${latestLog.sleepLatency} min`} />
                    )}
                    {latestLog.restlessPeriods != null && (
                      <StatBox icon={<RefreshCw className="h-4 w-4 text-sleep" />} label="Restless"
                        value={`${latestLog.restlessPeriods}×`} />
                    )}
                    {/* Oura's long-range scores. Each updates on its own
                        cadence, so these render only on the days it published
                        one rather than showing a stale figure as today's. */}
                    {latestLog.vo2Max != null && (
                      <StatBox icon={<HeartPulse className="h-4 w-4 text-heart" />} label="Cardio capacity"
                        value={`VO₂ ${Math.round(latestLog.vo2Max)}`} />
                    )}
                    {latestLog.cardiovascularAge != null && (
                      <StatBox icon={<Cake className="h-4 w-4 text-heart" />} label="Vascular age"
                        value={`${Math.round(latestLog.cardiovascularAge)} yr`} />
                    )}
                    {/* The figure vascular age is derived from, fetched and
                        stored beside it since the endpoint was added and read
                        by nothing until now. Stiffer arteries carry the pulse
                        faster, so lower is younger. */}
                    {latestLog.pulseWaveVelocity != null && (
                      <StatBox icon={<Droplets className="h-4 w-4 text-heart" />} label="Pulse wave velocity"
                        value={`${latestLog.pulseWaveVelocity.toFixed(1)} m/s`} />
                    )}
                    {latestLog.resilienceLevel != null && (
                      <StatBox icon={<Shield className="h-4 w-4 text-move" />} label="Resilience"
                        value={latestLog.resilienceLevel} />
                    )}
                    {latestLog.breathingRate != null && (
                      <StatBox icon={<Wind className="h-4 w-4 text-heart" />} label="Breathing rate"
                        value={`${latestLog.breathingRate.toFixed(1)} /min`} />
                    )}
                    {latestLog.sleepStart != null && latestLog.sleepEnd != null && (
                      <StatBox icon={<Moon className="h-4 w-4 text-sleep" />} label="Bedtime"
                        value={`${hhmm(latestLog.sleepStart, timezone)}–${hhmm(latestLog.sleepEnd, timezone)}`} />
                    )}
                  </div>
                  {/* One line per reason, not one per missing box: three of
                      these usually go quiet together and saying it three times
                      would be the same answer taking up three times the room. */}
                  {blankReasons.map(r => (
                    <p key={r.reason} className="text-[11px] text-muted-foreground/70 mt-2 leading-snug">
                      No {listPhrase(r.labels, "or")} — {r.reason}.
                    </p>
                  ))}
                  {blankRemedy && (
                    <p className="text-[11px] text-status-watch mt-2 leading-snug">{blankRemedy}</p>
                  )}
                </div>

                {/* Activity section */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide">Activity</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <StatBox icon={<Footprints className="h-4 w-4 text-move" />} label="Steps"
                      value={latestLog.steps != null ? latestLog.steps.toLocaleString() : "—"} />
                    {latestLog.distanceKm != null && (
                      <StatBox icon={<Footprints className="h-4 w-4 text-move" />} label="Distance"
                        value={`${latestLog.distanceKm.toFixed(2)} km`} />
                    )}
                    {latestLog.activeMinutes != null && (
                      <StatBox icon={<Zap className="h-4 w-4 text-move" />} label="Active min"
                        value={`${latestLog.activeMinutes} min`} />
                    )}
                    {latestLog.sedentaryTime != null && (
                      <StatBox icon={<Armchair className="h-4 w-4 text-muted-foreground" />} label="Sedentary"
                        value={`${Math.round(latestLog.sedentaryTime / 60)}h`} />
                    )}
                    {latestLog.caloriesBurned != null && (
                      <StatBox icon={<Flame className="h-4 w-4 text-move" />} label="Active cal"
                        value={`${latestLog.caloriesBurned} kcal`} />
                    )}
                    {latestLog.totalCalories != null && (
                      <StatBox icon={<Utensils className="h-4 w-4 text-fuel" />} label="Total cal"
                        value={`${latestLog.totalCalories} kcal`} />
                    )}
                  </div>
                </div>

                {/* Body & recovery section */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide">Body & recovery</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <StatBox icon={<Heart className="h-4 w-4 text-heart" />} label="Resting HR"
                      value={latestLog.restingHR != null ? `${latestLog.restingHR} bpm` : "—"} />
                    {latestLog.hrv != null && (
                      <StatBox icon={<Activity className="h-4 w-4 text-primary" />} label="HRV"
                        value={`${Math.round(latestLog.hrv)} ms`} />
                    )}
                    {latestLog.spo2 != null && (
                      <StatBox icon={<Wind className="h-4 w-4 text-heart" />} label="SpO₂"
                        value={`${(latestLog.spo2 as number).toFixed(1)}%`} />
                    )}
                    {latestLog.breathingDisturbance != null && (
                      <StatBox icon={<Wind className="h-4 w-4 text-heart" />} label="Breath disturb."
                        value={`${(latestLog.breathingDisturbance as number).toFixed(1)}`} />
                    )}
                    {latestLog.skinTemp != null && (
                      <StatBox icon={<Thermometer className="h-4 w-4 text-heart" />} label="Skin temp Δ"
                        value={`${latestLog.skinTemp > 0 ? "+" : ""}${(latestLog.skinTemp as number).toFixed(2)}°C`} />
                    )}
                    {latestLog.stressHigh != null && (
                      <StatBox icon={<Activity className="h-4 w-4 text-mind" />} label="High stress"
                        value={`${latestLog.stressHigh} min`} />
                    )}
                    {latestLog.recoveryHigh != null && (
                      <StatBox icon={<Leaf className="h-4 w-4 text-move" />} label="Recovery"
                        value={`${latestLog.recoveryHigh} min`} />
                    )}
                    {latestLog.weight != null && (
                      <StatBox icon={<Scale className="h-4 w-4 text-life" />} label="Weight"
                        value={`${latestLog.weight} kg`} />
                    )}
                  </div>
                </div>

                {/* Progress bars */}
                <div className="space-y-2">
                  {latestLog.steps != null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Steps to goal</span>
                        <span>{latestLog.steps.toLocaleString()} / {STEP_GOAL.toLocaleString()}</span>
                      </div>
                      <Progress value={Math.min((latestLog.steps / STEP_GOAL) * 100, 100)} className="h-1.5" />
                    </div>
                  )}
                  {latestLog.sleepDuration != null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Sleep to goal</span>
                        <span>{(latestLog.sleepDuration / 60).toFixed(1)}h / {SLEEP_GOAL_H}h</span>
                      </div>
                      <Progress value={Math.min((latestLog.sleepDuration / (SLEEP_GOAL_H * 60)) * 100, 100)} className="h-1.5" />
                    </div>
                  )}
                  {latestLog.readinessScore != null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Readiness</span>
                        <span>{latestLog.readinessScore} / 100</span>
                      </div>
                      <Progress value={latestLog.readinessScore} className="h-1.5" />
                    </div>
                  )}
                  {latestLog.activityScore != null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Activity score</span>
                        <span>{latestLog.activityScore} / 100</span>
                      </div>
                      <Progress value={latestLog.activityScore} className="h-1.5" />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* ── charts ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0">

            {chartData.some(d => d.sleepH != null) && (
              <Card className="lg:col-span-2">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Moon className="metrics-sleep-icon h-4 w-4 text-primary" /> Sleep — last {Math.min(logs.length, 30)} days
                  </CardTitle>
                </CardHeader>
                <CardContent className="min-w-0 overflow-x-auto"><SleepChart data={chartData} goal={SLEEP_GOAL_H} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.readiness != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Shield className="metrics-recovery-icon h-4 w-4 text-move" /> Readiness score
                  </CardTitle>
                </CardHeader>
                <CardContent><ReadinessChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.activityScore != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Zap className="metrics-activity-icon h-4 w-4 text-move" /> Activity score
                  </CardTitle>
                </CardHeader>
                <CardContent><ActivityScoreChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.steps != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Footprints className="metrics-activity-icon h-4 w-4 text-move" /> Steps
                  </CardTitle>
                </CardHeader>
                <CardContent><StepsChart data={chartData} goal={STEP_GOAL} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.activeMin != null || d.calories != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Zap className="metrics-activity-icon h-4 w-4 text-move" /> Activity
                  </CardTitle>
                </CardHeader>
                <CardContent><ActivityChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.stressHigh != null || d.recoveryHigh != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Activity className="h-4 w-4 text-mind" /> Stress and recovery
                  </CardTitle>
                </CardHeader>
                <CardContent><StressRecoveryChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.hrv != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Activity className="metrics-recovery-icon h-4 w-4 text-primary" /> HRV
                  </CardTitle>
                </CardHeader>
                <CardContent><HRVChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.restingHR != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Heart className="h-4 w-4 text-heart" /> Resting heart rate
                  </CardTitle>
                </CardHeader>
                <CardContent><HRChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.breathingRate != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Wind className="h-4 w-4 text-heart" /> Breathing rate
                  </CardTitle>
                </CardHeader>
                <CardContent><BreathingRateChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.spo2 != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Wind className="h-4 w-4 text-heart" /> Blood oxygen SpO₂
                  </CardTitle>
                </CardHeader>
                <CardContent><SpO2Chart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.weight != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Scale className="h-4 w-4 text-life" /> Weight
                  </CardTitle>
                </CardHeader>
                <CardContent><WeightChart data={chartData} /></CardContent>
              </Card>
            )}

            {chartData.some(d => d.mood != null) && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-1.5">
                    <Smile className="h-4 w-4 text-mind" /> Mood
                  </CardTitle>
                </CardHeader>
                <CardContent><MoodChart data={chartData} /></CardContent>
              </Card>
            )}

          </div>

          {/* ── recent log ── */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Recent entries</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y">
                {logs.slice(0, 10).map(log => (
                  <div key={log.id} className="flex items-center justify-between px-4 py-2.5 text-sm min-w-0">
                    <span className="text-muted-foreground w-20 shrink-0 text-xs">{format(log.date, "EEE MMM d")}</span>
                    <div className="flex items-center gap-3 flex-1 justify-end flex-wrap min-w-0 overflow-hidden">
                      {log.readinessScore != null && (
                        <span className="flex items-center gap-1 text-xs tabular-nums font-mono text-foreground">
                          <Shield className="h-3 w-3 text-muted-foreground" />{log.readinessScore}
                        </span>
                      )}
                      {log.activityScore != null && (
                        <span className="flex items-center gap-1 text-xs tabular-nums font-mono text-foreground">
                          <Zap className="h-3 w-3 text-muted-foreground" />{log.activityScore}
                        </span>
                      )}
                      {log.sleepDuration != null && (
                        <span className="flex items-center gap-1 tabular-nums font-mono text-foreground">
                          <Moon className="h-3 w-3 text-muted-foreground" />{(log.sleepDuration / 60).toFixed(1)}h
                        </span>
                      )}
                      {log.steps != null && (
                        <span className="flex items-center gap-1 tabular-nums font-mono text-foreground">
                          <Footprints className="h-3 w-3 text-muted-foreground" />{log.steps.toLocaleString()}
                        </span>
                      )}
                      {log.restingHR != null && (
                        <span className="flex items-center gap-1 tabular-nums font-mono text-foreground">
                          <Heart className="h-3 w-3 text-muted-foreground" />{log.restingHR}
                        </span>
                      )}
                      {log.hrv != null && (
                        <span className="flex items-center gap-1 text-xs tabular-nums font-mono text-foreground">
                          <Activity className="h-3 w-3 text-muted-foreground" />{Math.round(log.hrv)}ms
                        </span>
                      )}
                      {log.spo2 != null && (
                        <span className="flex items-center gap-1 text-xs tabular-nums font-mono text-foreground">
                          <Wind className="h-3 w-3 text-muted-foreground" />{(log.spo2 as number).toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* ── Recent Workouts (Strava) ── */}
      {stravaActivities.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Recent workouts</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {stravaActivities.map(activity => {
                const WorkoutIcon =
                  activity.type === "Run"           ? Footprints :
                  activity.type === "Ride"          ? Bike :
                  activity.type === "WeightTraining"? Dumbbell :
                  activity.type === "Walk"          ? PersonStanding :
                  activity.type === "Swim"          ? Waves :
                  activity.type === "Yoga"          ? Flower2 :
                  Activity
                const distKm = activity.distanceM != null
                  ? (activity.distanceM / 1000).toFixed(2) + " km"
                  : null
                const totalSec = activity.movingTimeSec
                const hours = Math.floor(totalSec / 3600)
                const mins = Math.floor((totalSec % 3600) / 60)
                const duration = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`
                return (
                  <div key={activity.id} className="flex items-center justify-between px-4 py-2.5 text-sm min-w-0">
                    <span className="text-muted-foreground w-20 shrink-0 text-xs">
                      {format(new Date(activity.startDate), "EEE MMM d")}
                    </span>
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <WorkoutIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="font-medium truncate min-w-0">{activity.name ?? activity.type}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                      {distKm && <span className="hidden sm:inline">{distKm}</span>}
                      <span>{duration}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <BreathingNightsCard userId={userId} />
      <DayNightVitals userId={userId} />

      <RelevantPatterns categories={["sleep", "recovery", "heart"]} limit={2} eyebrow="Sleep & recovery patterns" />
    </div>
  )
}

function SummaryCard({ icon, label, value, good, target, delta }: {
  icon: React.ReactNode; label: string; value: string; good?: boolean; target?: string
  delta?: { text: string; good: boolean | null; up?: boolean } | null
}) {
  return (
    <Card className={good ? "border-status-on/30" : ""}>
      <CardContent className="pt-4 pb-3">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">{icon}{label}</div>
        <p className="text-lg font-semibold tabular-nums font-mono text-foreground">{value}</p>
        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
          {target && <p className="text-[10px] text-muted-foreground">{target}</p>}
          {delta && (
            <p className={`inline-flex items-center gap-0.5 text-[10px] font-medium tabular-nums ${
              delta.good == null ? "text-muted-foreground" : delta.good ? "text-status-on" : "text-status-off"}`}>
              {delta.up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {delta.text}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// SVG progress ring for a 0–100 score. Colour is status, per the handoff —
// see lib/score-color for why there is only one scale now.
function ScoreRing({ label, score, sub }: { label: string; score: number | null; sub?: string }) {
  const R = 34, C = 2 * Math.PI * R
  const pct = score != null ? Math.max(0, Math.min(100, score)) : 0
  const color = scoreHex(score)
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: 84, height: 84 }}>
        <svg width={84} height={84} viewBox="0 0 84 84" className="-rotate-90">
          <circle cx={42} cy={42} r={R} fill="none" strokeWidth={7} className="stroke-secondary" />
          <circle cx={42} cy={42} r={R} fill="none" strokeWidth={7} stroke={color} strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          {/* The RING carries the status; the figure stays neutral. Tinting the
              number too is what design/handoff/README.md rules out — a metric's
              own glyph must not take a status colour, or the two palettes stop
              being distinguishable. The dashboard's gauge already did this. */}
          <span className="text-xl font-semibold tabular-nums font-mono">{score != null ? Math.round(score) : "—"}</span>
        </div>
      </div>
      <p className="text-xs font-medium">{label}</p>
      {sub && <p className="text-[10px] text-muted-foreground -mt-1">{sub}</p>}
    </div>
  )
}

function StatBox({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}<span>{label}</span></div>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  )
}
