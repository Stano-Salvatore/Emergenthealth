// Rough breathing nights: nights when overnight blood oxygen sat clearly
// below the user's own usual, or breathing ran clearly faster than usual.
//
// Only nightly averages are stored (Oura and Health Connect both give one
// SpO2 and one breathing rate per night), so a "dip" here means a low nightly
// average, not a single low sample. Every band is the user's own: the median
// of their earlier nights and a robust spread around it. Nothing here is a
// clinical range, and a flagged night is a pattern to notice, not a diagnosis.

import { median, mad } from "@/lib/anomalies"
import { plausibleSpo2, plausibleBreathRate } from "@/lib/vitals"

export interface BreathNight {
  /** The morning the night ends on, YYYY-MM-DD. */
  date: string
  spo2: number | null
  breathingRate: number | null
  /** Oura's breathing disturbance index, when the ring reports it. */
  disturbance: number | null
  sleepMinutes: number | null
}

export type BreathReason = "oxygen" | "breathing" | "disturbance"

export interface JudgedNight extends BreathNight {
  rough: boolean
  reasons: BreathReason[]
  /** Usual oxygen and breathing from the nights before this one; null until there is enough history. */
  usualSpo2: number | null
  usualBreathing: number | null
}

export interface BreathingSummary {
  /** The last 30 nights that have a reading, oldest first. */
  nights: JudgedNight[]
  measured14: number
  measured30: number
  rough14: number
  rough30: number
  /** The most recent night with a reading, if it is within the last 2 days. */
  latest: JudgedNight | null
  usualSpo2: number | null
  usualBreathing: number | null
  /** True once there is enough history to compare against. */
  learned: boolean
  /** True when something is worth mentioning to Emergy. */
  notable: boolean
}

const HISTORY_DAYS = 45
const MIN_HISTORY = 7
/** A night shorter than this is too thin to judge. */
const MIN_SLEEP_MIN = 180
/** Nightly average oxygen this low is unusual for anyone wearing a ring. */
const LOW_SPO2 = 92
const SPO2_DROP = 2.5
const BREATH_RISE = 1.5
const DISTURBANCE_HIGH = 5

/** Robust spread, never below a floor so a very steady user is not flagged for tiny moves. */
function spread(values: number[], floor: number): number {
  return Math.max(floor, mad(values))
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86_400_000)

/** Judge each night against the nights before it. The result is oldest first. */
export function judgeNights(rows: BreathNight[]): JudgedNight[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date))
  return sorted.map((n, i) => {
    const before = sorted.slice(0, i).filter(p => daysBetween(n.date, p.date) <= HISTORY_DAYS)
    const spo2Hist = before.map(p => plausibleSpo2(p.spo2)).filter((v): v is number => v != null)
    const brHist = before.map(p => plausibleBreathRate(p.breathingRate)).filter((v): v is number => v != null)
    const dHist = before.map(p => p.disturbance).filter((v): v is number => v != null && v >= 0)

    const spo2 = plausibleSpo2(n.spo2)
    const br = plausibleBreathRate(n.breathingRate)
    const usualSpo2 = spo2Hist.length >= MIN_HISTORY ? median(spo2Hist) : null
    const usualBreathing = brHist.length >= MIN_HISTORY ? median(brHist) : null
    const longEnough = n.sleepMinutes == null || n.sleepMinutes >= MIN_SLEEP_MIN
    const reasons: BreathReason[] = []

    if (spo2 != null && longEnough) {
      const lowForAnyone = spo2 < LOW_SPO2 && (usualSpo2 == null || spo2 <= usualSpo2 - 1.5)
      const lowForYou = usualSpo2 != null && spo2 <= usualSpo2 - Math.max(SPO2_DROP, 2.5 * spread(spo2Hist, 0.4))
      if (lowForAnyone || lowForYou) reasons.push("oxygen")
    }
    if (br != null && longEnough && usualBreathing != null) {
      if (br >= usualBreathing + Math.max(BREATH_RISE, 2.5 * spread(brHist, 0.25))) reasons.push("breathing")
    }
    if (n.disturbance != null && longEnough && dHist.length >= MIN_HISTORY) {
      const usualD = median(dHist)
      if (n.disturbance >= DISTURBANCE_HIGH && n.disturbance >= usualD + 4) reasons.push("disturbance")
    }
    return { ...n, spo2, breathingRate: br, rough: reasons.length > 0, reasons, usualSpo2, usualBreathing }
  })
}

export function summariseBreathing(rows: BreathNight[], today: string): BreathingSummary {
  const judged = judgeNights(rows)
  const within = (n: JudgedNight, days: number) => {
    const d = daysBetween(today, n.date)
    return d >= 0 && d < days
  }
  const measured = (n: JudgedNight) => n.spo2 != null || n.breathingRate != null || n.disturbance != null
  const last30 = judged.filter(n => within(n, 30))
  const last14 = judged.filter(n => within(n, 14))
  const withReading = judged.filter(measured)
  const latest = withReading.length ? withReading[withReading.length - 1] : null
  const recentLatest = latest && daysBetween(today, latest.date) <= 2 ? latest : null
  const rough14 = last14.filter(n => n.rough).length
  const hist = judged.filter(n => daysBetween(today, n.date) <= HISTORY_DAYS)
  const spo2All = hist.map(n => n.spo2).filter((v): v is number => v != null)
  const brAll = hist.map(n => n.breathingRate).filter((v): v is number => v != null)
  const learned = spo2All.length >= MIN_HISTORY || brAll.length >= MIN_HISTORY
  return {
    nights: last30.filter(measured),
    measured14: last14.filter(measured).length,
    measured30: last30.filter(measured).length,
    rough14,
    rough30: last30.filter(n => n.rough).length,
    latest: recentLatest,
    usualSpo2: spo2All.length >= MIN_HISTORY ? median(spo2All) : null,
    usualBreathing: brAll.length >= MIN_HISTORY ? median(brAll) : null,
    learned,
    notable: learned && ((recentLatest?.rough ?? false) || rough14 >= 3),
  }
}

const REASON_TEXT: Record<BreathReason, string> = {
  oxygen: "blood oxygen below your usual",
  breathing: "faster breathing than usual",
  disturbance: "more breathing disturbances than usual",
}

export function reasonText(reasons: BreathReason[]): string {
  return reasons.map(r => REASON_TEXT[r]).join(" and ")
}

/** One calm sentence for the card. */
export function breathingHeadline(s: BreathingSummary): string {
  if (s.measured30 === 0) return "No overnight breathing readings yet."
  if (!s.learned) return "Still learning your usual nights. About a week of readings is enough to start comparing."
  if (s.rough30 === 0) return `No rough breathing nights in the last 30 nights (${s.measured30} with readings).`
  const verb = s.rough30 === 1 ? "nights was a rough breathing night" : "nights were rough breathing nights"
  return `${s.rough30} of the last 30 ${verb}; ${s.rough14} in the last 14.`
}

/** Short line for Emergy and the brief, or null when nothing is notable. */
export function breathingForModel(s: BreathingSummary): string | null {
  if (!s.notable) return null
  const parts: string[] = []
  if (s.latest?.rough) parts.push(`the night to ${s.latest.date} looked like a rough breathing night (${reasonText(s.latest.reasons)})`)
  if (s.rough14 >= 3) parts.push(`${s.rough14} of the last 14 nights were rough breathing nights`)
  return `Overnight breathing pattern: ${parts.join("; ")}. This is a pattern in their own data, not a diagnosis; mention it gently and only if it fits.`
}
