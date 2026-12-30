// Blood pressure trend: the last 14 days of readings against the 30 days
// before them, using medians so one odd reading does not decide the trend.
// Plain description of the readings only; no medical categories.

import { median } from "@/lib/anomalies"

export interface BpPoint {
  /** Instant of the reading. */
  at: Date
  systolic: number
  diastolic: number
}

export type BpTrend = "rising" | "falling" | "stable" | "unknown"

export interface BpWindow {
  count: number
  systolic: number | null
  diastolic: number | null
}

export interface BpTrendResult {
  trend: BpTrend
  recent: BpWindow
  previous: BpWindow
  /** Change in the median, recent minus previous. */
  systolicChange: number | null
  diastolicChange: number | null
  morning: BpWindow | null
  evening: BpWindow | null
  latest: { at: Date; systolic: number; diastolic: number } | null
}

const MIN_READINGS = 3
const SYS_CHANGE = 5
const DIA_CHANGE = 3
const DAY = 86_400_000

function windowOf(points: BpPoint[]): BpWindow {
  return {
    count: points.length,
    systolic: points.length ? median(points.map(p => p.systolic)) : null,
    diastolic: points.length ? median(points.map(p => p.diastolic)) : null,
  }
}

/**
 * `localHour` gives the hour (0-23) of a reading on the user's own clock.
 * Morning is 04:00-11:59, evening 17:00-23:59.
 */
export function bloodPressureTrend(points: BpPoint[], now: Date, localHour: (d: Date) => number): BpTrendResult {
  const valid = points.filter(p => p.systolic >= 50 && p.systolic <= 300 && p.diastolic >= 30 && p.diastolic <= 200 && p.at <= now)
  const age = (p: BpPoint) => (now.getTime() - p.at.getTime()) / DAY
  const recentPts = valid.filter(p => age(p) < 14)
  const previousPts = valid.filter(p => age(p) >= 14 && age(p) < 44)
  const recent = windowOf(recentPts)
  const previous = windowOf(previousPts)

  let trend: BpTrend = "unknown"
  let systolicChange: number | null = null
  let diastolicChange: number | null = null
  if (recent.count >= MIN_READINGS && previous.count >= MIN_READINGS) {
    systolicChange = recent.systolic! - previous.systolic!
    diastolicChange = recent.diastolic! - previous.diastolic!
    const up = systolicChange >= SYS_CHANGE || diastolicChange >= DIA_CHANGE
    const down = systolicChange <= -SYS_CHANGE || diastolicChange <= -DIA_CHANGE
    trend = up && !down ? "rising" : down && !up ? "falling" : "stable"
  }

  const last44 = valid.filter(p => age(p) < 44)
  const morningPts = last44.filter(p => { const h = localHour(p.at); return h >= 4 && h < 12 })
  const eveningPts = last44.filter(p => { const h = localHour(p.at); return h >= 17 })
  const sorted = [...valid].sort((a, b) => b.at.getTime() - a.at.getTime())
  const top = sorted[0]
  return {
    trend,
    recent,
    previous,
    systolicChange,
    diastolicChange,
    morning: morningPts.length >= MIN_READINGS && eveningPts.length >= MIN_READINGS ? windowOf(morningPts) : null,
    evening: morningPts.length >= MIN_READINGS && eveningPts.length >= MIN_READINGS ? windowOf(eveningPts) : null,
    latest: top ? { at: top.at, systolic: top.systolic, diastolic: top.diastolic } : null,
  }
}

export function bpTrendSentence(r: BpTrendResult): string {
  if (r.trend === "unknown") {
    return `Not enough readings to compare yet. The trend needs at least ${MIN_READINGS} readings in the last 14 days and ${MIN_READINGS} in the 30 days before.`
  }
  const s = r.systolicChange!, d = r.diastolicChange!
  // Round first, so a change of -0.4 reads "0" rather than "−0".
  const fmt = (v: number) => { const n = Math.round(v); return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) }
  const change = `${fmt(s)} / ${fmt(d)} mmHg`
  if (r.trend === "stable") return `Stable: the last 14 days are close to the 30 days before (${change}).`
  return `${r.trend === "rising" ? "Rising" : "Falling"}: the last 14 days are ${change} compared with the 30 days before.`
}
