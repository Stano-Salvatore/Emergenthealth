// Training load, the session-RPE way, and what readiness says to do today.
//
// Load = minutes × perceived effort (1–10). It's the Foster method — crude,
// but it works for a weight session and a run alike, needs no heart-rate
// strap, and is what the acute:chronic ratio in the sports literature is
// usually computed from. Strava rows without an effort score get a 5.

export interface LoadSession {
  /** YYYY-MM-DD */
  day: string
  minutes: number
  /** 1–10, null for synced activities with no score. */
  rpe: number | null
}

export type LoadTrend = "resting" | "easing" | "steady" | "building" | "spiking"

export interface TrainingLoad {
  /** Sum of load over the last 7 days. */
  acute: number
  /** Average weekly load over the last 28 days. */
  chronicWeekly: number
  /** acute ÷ chronicWeekly, null when there is no chronic base. */
  ratio: number | null
  trend: LoadTrend
  sessions7d: number
  minutes7d: number
  sessions28d: number
  summary: string
}

const DEFAULT_RPE = 5

export function sessionLoad(minutes: number, rpe: number | null | undefined): number {
  const m = Math.max(0, minutes)
  const r = rpe != null && rpe >= 1 && rpe <= 10 ? rpe : DEFAULT_RPE
  return Math.round(m * r)
}

function dayIndex(date: string): number {
  return Math.floor(Date.parse(date + "T00:00:00Z") / 86_400_000)
}

/** `today` is the user's local date; sessions after it are ignored. */
export function trainingLoad(sessions: LoadSession[], today: string): TrainingLoad {
  const t = dayIndex(today)
  let acute = 0, chronic = 0, s7 = 0, m7 = 0, s28 = 0
  for (const s of sessions) {
    const age = t - dayIndex(s.day)
    if (age < 0 || age >= 28) continue
    const load = sessionLoad(s.minutes, s.rpe)
    chronic += load
    s28++
    if (age < 7) { acute += load; s7++; m7 += s.minutes }
  }
  const chronicWeekly = Math.round(chronic / 4)
  const ratio = chronicWeekly > 0 ? Math.round((acute / chronicWeekly) * 100) / 100 : null

  let trend: LoadTrend
  if (s28 === 0 || (acute === 0 && chronicWeekly === 0)) trend = "resting"
  else if (ratio == null) trend = "building"
  else if (ratio < 0.8) trend = "easing"
  else if (ratio <= 1.3) trend = "steady"
  else if (ratio <= 1.5) trend = "building"
  else trend = "spiking"

  const summary = {
    // "No sessions", unqualified, is a claim about the person. This function
    // only ever sees Strava activities (loadSessionsForUser reads that table
    // and nothing else), so it was telling somebody who had walked 12,000
    // steps the day before that they had not trained in a month. True of the
    // table, false of them, and the kind of sentence that makes a companion
    // feel like it is not paying attention.
    //
    // Naming the source is the whole fix here: what this cannot see —
    // walking, the steps the phone counts — is now visibly outside the claim
    // rather than silently inside it. Hand-logged workouts DO count: chat's
    // logWorkout writes them into StravaActivity as source "manual", so the
    // claim names both feeders instead of pretending Strava is alone.
    resting: "No training logged in the last four weeks — no Strava sessions and no hand-logged workouts (walks and step counts are not in this).",
    easing: `Lighter week than usual — ${s7} session${s7 === 1 ? "" : "s"}, ${m7} min. Good if it's planned recovery.`,
    steady: `Steady load — ${s7} session${s7 === 1 ? "" : "s"}, ${m7} min this week, in line with your four-week average.`,
    building: s28 > 0 && ratio == null
      ? `First sessions on record — ${s7} this week.`
      : `Building — this week is ${Math.round(((ratio ?? 1) - 1) * 100)}% above your four-week average. Fine as a step up, not as a new normal yet.`,
    spiking: `Sharp jump — this week's load is ${ratio}× your four-week average. Injury risk climbs past 1.5; keep the next few days easy.`,
  }[trend]

  return { acute, chronicWeekly, ratio, trend, sessions7d: s7, minutes7d: m7, sessions28d: s28, summary }
}

export type SessionSuggestion = "hard" | "moderate" | "easy" | "rest"

export interface ReadinessSuggestion {
  suggestion: SessionSuggestion
  reason: string
}

/** Today's HRV and resting heart rate beside the recent ones, for days with no readiness score. */
export interface RecoveryVitals { hrv: number | null; restingHR: number | null; recentHrv: number[]; recentRHR: number[] }

export function recoveryVitals(rows: { date: Date; hrv?: number | null; restingHR?: number | null }[], today: string): RecoveryVitals {
  const onToday = (r: { date: Date }) => r.date.toISOString().slice(0, 10) === today
  const now = rows.find(onToday)
  const past = rows.filter(r => !onToday(r))
  const vals = (k: "hrv" | "restingHR") => past.map(r => r[k]).filter((n): n is number => n != null && n > 0)
  return { hrv: now?.hrv || null, restingHR: now?.restingHR || null, recentHrv: vals("hrv"), recentRHR: vals("restingHR") }
}

function usual(xs: number[]): number | null {
  if (xs.length < 5) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Strain from HRV and resting heart rate against the person's own usual. */
function suggestFromVitals(v: RecoveryVitals, load: TrainingLoad): ReadinessSuggestion | null {
  const hrvBase = v.hrv != null ? usual(v.recentHrv) : null
  const rhrBase = v.restingHR != null ? usual(v.recentRHR) : null
  if (hrvBase == null && rhrBase == null) return null
  const drop = hrvBase != null ? (1 - v.hrv! / hrvBase) * 100 : 0   // % below usual
  const rise = rhrBase != null ? v.restingHR! - rhrBase : 0          // bpm above usual
  const hrvText = hrvBase != null ? `HRV ${Math.round(v.hrv!)} ms (usual ${Math.round(hrvBase)})` : null
  const rhrText = rhrBase != null ? `resting heart rate ${Math.round(v.restingHR!)} bpm (usual ${Math.round(rhrBase)})` : null
  const say = (...xs: (string | null | false)[]) => { const t = xs.filter(Boolean).join(" and "); return t.charAt(0).toUpperCase() + t.slice(1) }

  if (drop >= 30 || rise >= 7 || (drop >= 15 && rise >= 4)) {
    return { suggestion: "rest", reason: `${say(drop >= 15 && hrvText, rise >= 4 && rhrText)}. That points to strain, so rest or an easy walk.` }
  }
  if (drop >= 12 || rise >= 3) {
    return { suggestion: "easy", reason: `${say(drop >= 12 && hrvText, rise >= 3 && rhrText)}. A little off, so keep it easy.` }
  }
  if (drop <= -10 && rise <= 0 && load.trend !== "building") {
    return { suggestion: "hard", reason: `${say(hrvText)}. You look well recovered, a good day for the hard session.` }
  }
  return { suggestion: "moderate", reason: `${say(hrvText, rhrText)}. Close to normal, so a normal session.` }
}

/**
 * What kind of session today's readiness supports, relative to the user's
 * own recent readiness rather than a fixed scale — a 70 is a good day for
 * one person and a slump for another. Load overrides: a spiking week is a
 * rest day whatever the ring says.
 */
export function suggestSession(
  readiness: number | null,
  recentReadiness: number[],
  load: TrainingLoad,
  vitals?: RecoveryVitals,
): ReadinessSuggestion {
  if (load.trend === "spiking") {
    return { suggestion: "rest", reason: "Load spiked this week — a rest or a walk protects the gains you already made." }
  }
  if (readiness == null) {
    const fromVitals = vitals ? suggestFromVitals(vitals, load) : null
    if (fromVitals) return fromVitals
    return load.trend === "building"
      ? { suggestion: "moderate", reason: "No readiness score today; load is already climbing, so keep it moderate." }
      : { suggestion: "moderate", reason: "No readiness score today — go by feel, moderate is the safe default." }
  }
  const sorted = [...recentReadiness].filter(n => Number.isFinite(n)).sort((a, b) => a - b)
  const median = sorted.length >= 5 ? sorted[Math.floor(sorted.length / 2)] : 70
  const delta = readiness - median

  if (readiness < 55 || delta <= -12) {
    return { suggestion: "rest", reason: `Readiness ${readiness} is well under your usual ${median}. Rest or an easy walk.` }
  }
  if (delta <= -5) {
    return { suggestion: "easy", reason: `Readiness ${readiness}, a little under your usual ${median}. Keep it easy — technique, mobility, a short jog.` }
  }
  if (delta >= 5 && load.trend !== "building") {
    return { suggestion: "hard", reason: `Readiness ${readiness}, above your usual ${median}. Good day for the hard session.` }
  }
  return { suggestion: "moderate", reason: `Readiness ${readiness}, about your usual. A normal session.` }
}
