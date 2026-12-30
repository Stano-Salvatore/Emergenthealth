// Activity derived from Health Connect records. Pure, so both the phone and
// the server can use it.

/** Moderate walking starts at about 100 steps a minute. */
const BRISK_CADENCE = 100
/** Records up to this long are judged on their own cadence. */
const FINE_RECORD_MIN = 15
/** Ordinary pottering inside a coarse record, in steps a minute, that is not counted. */
const AMBIENT_CADENCE = 6

export interface Span { start: number; end: number }

/** Overlapping spans merged, oldest first. */
export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const s of [...spans].filter(s => s.end > s.start).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else out.push({ ...s })
  }
  return out
}

/**
 * Active minutes in one step record, leaving out the part an exercise session
 * already covers. A short record counts when its cadence is brisk. A long one
 * (an hourly or daily total) hides its cadence, so the steps beyond ordinary
 * pottering are converted at the brisk rate.
 */
export function stepActiveMinutes(span: Span, steps: number, sessions: Span[]): number {
  const len = span.end - span.start
  if (!(steps > 0) || len < 0) return 0
  if (len === 0) return sessions.some(s => span.start >= s.start && span.start < s.end) ? 0 : steps / BRISK_CADENCE
  const covered = sessions.reduce((n, s) => n + Math.max(0, Math.min(s.end, span.end) - Math.max(s.start, span.start)), 0)
  const free = Math.max(0, 1 - covered / len)
  const minutes = len / 60_000
  if (minutes <= FINE_RECORD_MIN) return steps / minutes >= BRISK_CADENCE ? minutes * free : 0
  const extra = Math.max(0, steps - AMBIENT_CADENCE * minutes)
  return Math.min(minutes, extra / BRISK_CADENCE) * free
}

/** androidx.health.connect ExerciseSessionRecord constants, as the app's workout types. */
const EXERCISE: Record<number, string> = {
  8: "Ride", 9: "Ride",
  13: "WeightTraining", 70: "WeightTraining", 81: "WeightTraining",
  37: "Hike",
  48: "Yoga", 71: "Yoga", 83: "Yoga",
  56: "Run", 57: "Run",
  73: "Swim", 74: "Swim",
  79: "Walk",
}
export const exerciseWorkoutType = (code: unknown): string => (typeof code === "number" && EXERCISE[code]) || "Workout"

/** Watches auto-detect short strolls; those are steps, not training. */
export function countsAsWorkout(type: string, minutes: number): boolean {
  return minutes >= (type === "Walk" ? 20 : 10) && minutes <= 24 * 60
}

/** Minutes spent at each heart rate on one day: { "132": 4 }. */
export type HrHistogram = Record<string, number>

/** A sample stands for the time until the next one, up to this long. */
const MAX_HOLD_MIN = 10

/** Per-minute averages (epoch minutes, ascending) folded into one histogram per day. */
export function hrHistograms(minutes: number[], bpm: number[], dayOf: (d: Date) => string): Map<string, HrHistogram> {
  const out = new Map<string, HrHistogram>()
  for (let i = 0; i < minutes.length; i++) {
    const b = Math.round(bpm[i])
    if (!(b >= 25 && b <= 240)) continue
    const gap = i + 1 < minutes.length ? minutes[i + 1] - minutes[i] : 1
    const held = Math.max(1, Math.min(MAX_HOLD_MIN, gap))
    const day = dayOf(new Date(minutes[i] * 60_000))
    const h = out.get(day) ?? {}
    h[b] = (h[b] ?? 0) + held
    out.set(day, h)
  }
  return out
}

/**
 * Heart points: one per moderate minute and two per vigorous one. Zones are
 * shares of heart-rate reserve (Karvonen): moderate from 40%, vigorous from
 * 60%. Maximum heart rate is Tanaka's 208 - 0.7 x age, with 35 assumed when
 * the age is unknown. Null when the day has under an hour of readings.
 */
export function heartPoints(hist: unknown, restingHR: number | null | undefined, age: number | null | undefined): number | null {
  if (!hist || typeof hist !== "object" || Array.isArray(hist)) return null
  const years = age != null && age >= 10 && age <= 100 ? age : 35
  const max = 208 - 0.7 * years
  const rest = restingHR != null && restingHR >= 30 && restingHR <= 110 ? restingHR : 65
  const moderate = rest + 0.4 * (max - rest)
  const vigorous = rest + 0.6 * (max - rest)
  let total = 0, points = 0
  for (const [k, v] of Object.entries(hist as Record<string, unknown>)) {
    const b = Number(k)
    if (!(b >= 25 && b <= 240) || typeof v !== "number" || !(v > 0) || v > 1440) continue
    total += v
    if (b >= vigorous) points += 2 * v
    else if (b >= moderate) points += v
  }
  if (total < 60 || total > 1500) return null
  return Math.round(points)
}
