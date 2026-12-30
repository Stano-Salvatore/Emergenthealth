// Database reads for the breathing, blood pressure trend and day/night cards.

import { prisma } from "@/lib/prisma"
import { getUserTimezone, userToday } from "@/lib/user-timezone"
import { addDaysISO } from "@/lib/local-date"
import { summariseBreathing, type BreathNight, type BreathingSummary } from "@/lib/breathing-nights"
import { bloodPressureTrend, type BpTrendResult } from "@/lib/bp-trend"
import { heartRateDayNight, type DayNightResult, type HrSample, type SleepWindow } from "@/lib/day-night"

const iso = (d: Date) => d.toISOString().slice(0, 10)

export async function loadBreathing(userId: string): Promise<BreathingSummary> {
  const today = await userToday(userId)
  const since = new Date(addDaysISO(today, -80) + "T00:00:00Z")
  const rows = await prisma.healthLog.findMany({
    where: { userId, date: { gte: since } },
    orderBy: { date: "asc" },
    select: { date: true, spo2: true, breathingRate: true, breathingDisturbance: true, sleepDuration: true },
  })
  const nights: BreathNight[] = rows.map(r => ({
    date: iso(r.date),
    spo2: r.spo2,
    breathingRate: r.breathingRate,
    disturbance: r.breathingDisturbance,
    sleepMinutes: r.sleepDuration,
  }))
  return summariseBreathing(nights, today)
}

function hourIn(tz: string) {
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false })
  return (d: Date) => Number(fmt.format(d)) % 24
}

export async function loadBpTrend(userId: string): Promise<BpTrendResult> {
  const now = new Date()
  const [tz, rows] = await Promise.all([
    getUserTimezone(userId),
    prisma.bloodPressureLog.findMany({
      where: { userId, loggedAt: { gte: new Date(now.getTime() - 60 * 86_400_000) } },
      select: { loggedAt: true, systolic: true, diastolic: true },
    }),
  ])
  return bloodPressureTrend(rows.map(r => ({ at: r.loggedAt, systolic: r.systolic, diastolic: r.diastolic })), now, hourIn(tz))
}

/**
 * Timed heart-rate samples live in "OuraHeartRateDay", which only the home
 * server keeps. Anywhere else the table is missing and the card falls back to
 * the night's resting heart rate.
 */
async function heartRateDays(userId: string, days: string[]): Promise<Map<string, HrSample[]>> {
  const out = new Map<string, HrSample[]>()
  try {
    const rows = await prisma.$queryRaw<{ day: string; samples: unknown }[]>`
      SELECT "day", "samples" FROM "OuraHeartRateDay"
      WHERE "userId" = ${userId} AND "day" = ANY(${days})`
    for (const r of rows) if (Array.isArray(r.samples)) out.set(r.day, r.samples as HrSample[])
  } catch {
    // No such table here.
  }
  return out
}

export async function loadDayNight(userId: string): Promise<DayNightResult | null> {
  const today = await userToday(userId)
  const since = new Date(addDaysISO(today, -7) + "T00:00:00Z")
  const allLogs = await prisma.healthLog.findMany({
    where: { userId, date: { gte: since }, sleepStart: { not: null }, sleepEnd: { not: null } },
    orderBy: { date: "desc" },
    select: { date: true, sleepStart: true, sleepEnd: true, restingHR: true, spo2: true, hrv: true },
  })
  // Very short sessions are naps logged as nights; the night shown should be a real night.
  const logs = allLogs.filter(l => l.sleepEnd!.getTime() - l.sleepStart!.getTime() >= 3 * 3_600_000)
  if (logs.length === 0) return null
  // Every recorded sleep in range, so another night's sleep is never counted as daytime.
  const windows: SleepWindow[] = allLogs.map(l => ({ start: l.sleepStart!, end: l.sleepEnd! }))

  // Look at the newest few nights and use the newest one that has samples.
  const candidates = logs.slice(0, 4)
  const wanted = new Set<string>()
  for (const l of candidates) {
    wanted.add(iso(l.date))
    wanted.add(addDaysISO(iso(l.date), -1))
    wanted.add(addDaysISO(iso(l.date), 1))
  }
  const hr = await heartRateDays(userId, [...wanted])

  for (const l of candidates) {
    const date = iso(l.date)
    const nightSamples = [...(hr.get(addDaysISO(date, -1)) ?? []), ...(hr.get(date) ?? [])]
    // The day after waking: from waking until the next sleep starts, or the end of that day.
    // The day that follows: from waking until the next sleep begins.
    const wake = l.sleepEnd!.getTime() / 1000
    const nextSleep = windows.map(w => w.start.getTime() / 1000).filter(t => t > wake).sort((a, b) => a - b)[0] ?? wake + 20 * 3600
    const daySamples = [...(hr.get(date) ?? []), ...(hr.get(addDaysISO(date, 1)) ?? [])]
      .filter(([t]) => t >= wake && t < nextSleep)
    const row = heartRateDayNight(nightSamples, daySamples, windows, { start: l.sleepStart!, end: l.sleepEnd! })
    if (!row) continue
    const nightOk = row.night != null
    return {
      nightDate: date,
      rows: [
        row,
        ...(nightOk && l.spo2 != null && l.spo2 >= 50 ? [{ key: "spo2" as const, label: "Blood oxygen", unit: "%", night: Math.round(l.spo2 * 10) / 10, day: null }] : []),
        ...(nightOk && l.hrv != null && l.hrv > 0 ? [{ key: "hrv" as const, label: "HRV", unit: " ms", night: Math.round(l.hrv), day: null }] : []),
      ],
    }
  }

  // No timed samples: the night's average heart rate alone.
  const l = candidates.find(c => c.restingHR != null)
  if (!l) return null
  return {
    nightDate: iso(l.date),
    rows: [
      { key: "heartRate", label: "Heart rate", unit: " bpm", night: l.restingHR, day: null },
      ...(l.spo2 != null && l.spo2 >= 50 ? [{ key: "spo2" as const, label: "Blood oxygen", unit: "%", night: Math.round(l.spo2 * 10) / 10, day: null }] : []),
      ...(l.hrv != null && l.hrv > 0 ? [{ key: "hrv" as const, label: "HRV", unit: " ms", night: Math.round(l.hrv), day: null }] : []),
    ],
  }
}
