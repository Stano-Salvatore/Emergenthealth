// Day vs night vitals: average heart rate while asleep and while awake,
// from timed heart-rate samples split by the user's own sleep windows.
//
// Night is every sample inside a recorded sleep window. Day is every sample
// outside all sleep windows, leaving out workouts. A side needs enough
// samples before it is shown, and a metric with no daytime readings shows
// only its night value.

export type HrSample = [number, number, string?] // [epoch seconds, bpm, source]

export interface SleepWindow { start: Date; end: Date }

export interface DayNightRow {
  key: "heartRate" | "spo2" | "hrv"
  label: string
  unit: string
  night: number | null
  day: number | null
}

export interface DayNightResult {
  /** The morning the night ends on. */
  nightDate: string
  rows: DayNightRow[]
}

const MIN_NIGHT_SAMPLES = 12
const MIN_DAY_SAMPLES = 12

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export function splitHeartRate(samples: HrSample[], windows: SleepWindow[], nightWindows: SleepWindow[] = windows): { night: number[]; day: number[] } {
  const night: number[] = []
  const day: number[] = []
  const spans = windows.map(w => [w.start.getTime() / 1000, w.end.getTime() / 1000] as const)
  const nightSpans = nightWindows.map(w => [w.start.getTime() / 1000, w.end.getTime() / 1000] as const)
  for (const [t, bpm, source] of samples) {
    if (typeof bpm !== "number" || bpm < 25 || bpm > 220) continue
    // Workout readings are left out of both sides: the ring labels short bursts
    // "workout" even during sleep, and they would pull the average up.
    if (source === "workout" || source === "session") continue
    const asleep = nightSpans.some(([a, b]) => t >= a && t <= b)
    if (asleep) night.push(bpm)
    else if (spans.some(([a, b]) => t >= a && t <= b) || source === "sleep") continue
    else day.push(bpm)
  }
  return { night, day }
}

/** Heart-rate row for one night and the day that follows it, or null when neither side has enough samples. */
export function heartRateDayNight(nightSamples: HrSample[], daySamples: HrSample[], windows: SleepWindow[], nightWindow?: SleepWindow): DayNightRow | null {
  const n = splitHeartRate(nightSamples, windows, nightWindow ? [nightWindow] : windows).night
  const split = splitHeartRate(daySamples, windows)
  const d = split.day
  if (n.length < MIN_NIGHT_SAMPLES && d.length < MIN_DAY_SAMPLES) return null
  return {
    key: "heartRate",
    label: "Heart rate",
    unit: " bpm",
    night: n.length >= MIN_NIGHT_SAMPLES ? Math.round(mean(n)) : null,
    day: d.length >= MIN_DAY_SAMPLES ? Math.round(mean(d)) : null,
  }
}
