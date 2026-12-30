import { NextRequest, NextResponse } from "next/server"
import { plausibleHeartRate, plausibleHrv, plausibleSpo2 } from "@/lib/vitals"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { phoneFieldsRespectingRing, PRECEDENCE_SELECT } from "@/lib/health-precedence"
import { openSourceWrite } from "@/lib/data-sources-store"
import { isHcOrigin } from "@/lib/data-sources"
import { importHcWorkouts, saveHeartPoints } from "@/lib/health-connect-import"
import { importHcExtras } from "@/lib/health-connect-extras"

export const runtime = "nodejs"
export const maxDuration = 60

type DayPayload = {
  date: string           // "YYYY-MM-DD"
  steps?: number
  sleepDurationMin?: number
  deepSleepMin?: number
  remSleepMin?: number
  lightSleepMin?: number
  sleepStart?: string    // ISO string
  sleepEnd?: string
  restingHR?: number
  hrv?: number
  spo2?: number
  weight?: number
  caloriesBurned?: number
  totalCalories?: number
  activeMinutes?: number
  hrMinutes?: unknown
  /** The same day per app that wrote into Health Connect, keyed by package. */
  origins?: Record<string, DayPayload>
  distanceKm?: number
  breathingRate?: number
  vo2Max?: number
  floors?: number
  bodyTemp?: number
}

const MAX_ORIGINS = 12

// The phone posts its last 30 days every hour. Twice that is room for a
// catch-up, and anything past it is not a phone — only the newest days are
// kept. Writes go a few at a time: the pool is shared by every user.
const MAX_DAYS = 62
const WRITE_BATCH = 10

/** A finite number within [min, max], rounded where the column is an integer; otherwise undefined, and the field isn't written. */
function inRange(v: unknown, min: number, max: number, int = true): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return undefined
  return int ? Math.round(v) : v
}

type Coverage = { from: string; to: string; failed: Set<string> }

function readCoverage(v: unknown): Coverage | null {
  if (!v || typeof v !== "object") return null
  const c = v as { from?: unknown; to?: unknown; failedTypes?: unknown }
  if (!isCalendarDay(c.from) || !isCalendarDay(c.to) || c.from > c.to) return null
  // A phone reads at most its last 30 days; anything wider is not a phone.
  if (Date.parse(c.to) - Date.parse(c.from) > MAX_DAYS * 86_400_000) return null
  const failed = new Set(Array.isArray(c.failedTypes) ? c.failedTypes.filter((t): t is string => typeof t === "string") : [])
  return { from: c.from, to: c.to, failed }
}

/** Columns each Health Connect record type feeds. */
const TYPE_COLUMNS: Record<string, string[]> = {
  Steps: ["steps"],
  SleepSession: ["sleepDuration", "deepSleep", "remSleep", "lightSleep", "sleepStart", "sleepEnd"],
  RestingHeartRate: ["restingHR"],
  HeartRateVariabilityRmssd: ["hrv"],
  OxygenSaturation: ["spo2"],
  Weight: ["weight"],
  ActiveCaloriesBurned: ["caloriesBurned"],
  TotalCaloriesBurned: ["totalCalories"],
  Distance: ["distanceKm"],
  RespiratoryRate: ["breathingRate"],
  Vo2Max: ["vo2Max"],
}

function instant(v: unknown): Date | undefined {
  if (typeof v !== "string") return undefined
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? undefined : d
}

function isCalendarDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + "T00:00:00.000Z")
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function readDay(d: DayPayload) {
  const v = {
    steps: inRange(d.steps, 0, 200_000),
    sleepDuration: inRange(d.sleepDurationMin, 0, 1440),
    deepSleep: inRange(d.deepSleepMin, 0, 1440),
    remSleep: inRange(d.remSleepMin, 0, 1440),
    lightSleep: inRange(d.lightSleepMin, 0, 1440),
    sleepStart: instant(d.sleepStart),
    sleepEnd: instant(d.sleepEnd),
    // Plausibility, not just presence: a device that reports a reading
    // with no value has had it turned into 0 upstream more than once.
    restingHR: plausibleHeartRate(typeof d.restingHR === "number" ? d.restingHR : null) ?? undefined,
    hrv: plausibleHrv(typeof d.hrv === "number" ? d.hrv : null) ?? undefined,
    spo2: plausibleSpo2(typeof d.spo2 === "number" ? d.spo2 : null) ?? undefined,
    weight: inRange(d.weight, 20, 400, false),
    caloriesBurned: inRange(d.caloriesBurned, 0, 20_000),
    totalCalories: inRange(d.totalCalories, 0, 30_000),
    activeMinutes: inRange(d.activeMinutes, 0, 1440),
    distanceKm: inRange(d.distanceKm, 0, 500, false),
    breathingRate: inRange(d.breathingRate, 3, 60, false),
    vo2Max: inRange(d.vo2Max, 5, 100, false),
  }
  const fields = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as Partial<typeof v>
  if (fields.restingHR !== undefined) fields.restingHR = Math.round(fields.restingHR)
  return fields
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  let body: { days: DayPayload[]; workouts?: unknown; coverage?: unknown; extras?: unknown }
  const NEWER_TYPES = new Set(["Distance", "RespiratoryRate", "Vo2Max"])
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const { days } = body
  const newerRead = new Set<string>(Array.isArray((body.extras as { read?: unknown } | undefined)?.read) ? ((body.extras as { read: unknown[] }).read.filter(t => typeof t === "string") as string[]) : [])
  if (!Array.isArray(days)) {
    return NextResponse.json({ error: "No data" }, { status: 400 })
  }
  // Which days the phone read, and which record types it could not read.
  // Sent by current apps; without it nothing is ever cleared.
  const coverage = readCoverage(body.coverage)
  if (days.length === 0 && !coverage) {
    return NextResponse.json({ error: "No data" }, { status: 400 })
  }

  // One entry per day — the last one sent wins, as it did when each was written in turn — newest days first.
  const byDay = new Map<string, DayPayload>()
  for (const d of days) if (d && typeof d === "object" && isCalendarDay(d.date)) byDay.set(d.date, d)
  const valid = [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_DAYS)

  // Days the phone read but sent nothing for were emptied in Health Connect.
  const covered: string[] = []
  if (coverage) {
    for (let t = Date.parse(coverage.from); t <= Date.parse(coverage.to); t += 86_400_000) {
      const k = new Date(t).toISOString().slice(0, 10)
      if (!byDay.has(k)) covered.push(k)
    }
  }
  const targets = [
    ...valid.map(d => ({ key: d.date, day: d as DayPayload | null })),
    ...covered.map(k => ({ key: k, day: null as DayPayload | null })),
  ]

  // The ring wins where it speaks (lib/health-precedence). This route is the
  // hourly writer, and it used to replace 30 days of ring values each time.
  const existingRows = await prisma.healthLog.findMany({
    where: { userId, date: { in: targets.map(d => new Date(d.key + "T00:00:00.000Z")) } },
    select: { date: true, weight: true, ...PRECEDENCE_SELECT },
  })
  const existingByDay = new Map(existingRows.map(r => [r.date.toISOString().slice(0, 10), r]))

  // A weigh-in typed by hand lives in the same column; a deleted Health
  // Connect weight must not take it with it.
  const manualWeight = new Set<string>()
  if (coverage) {
    const manual = await prisma.bodyMeasurement.findMany({
      where: { userId, weightKg: { not: null }, date: { gte: new Date(coverage.from + "T00:00:00.000Z"), lte: new Date(coverage.to + "T23:59:59.999Z") } },
      select: { date: true, source: true },
    }).catch(() => [])
    for (const m of manual) if (!m.source || m.source === "manual") manualWeight.add(m.date.toISOString().slice(0, 10))
  }

  // Each source's own values are kept, and a source the user chose wins.
  const sources = await openSourceWrite(userId, targets.map(d => new Date(d.key + "T00:00:00.000Z")))

  const writes = targets
    .flatMap(({ key, day }) => {
      const date = new Date(key + "T00:00:00.000Z")
      const existing = existingByDay.get(key) ?? null
      const fields: Record<string, unknown> = day ? readDay(day) : {}
      // A night without deep, REM or light stages has none: stages left over
      // from an earlier, longer night must not stay attached to it.
      if (fields.sleepDuration !== undefined) {
        for (const c of ["deepSleep", "remSleep", "lightSleep"]) if (!(c in fields)) fields[c] = null
      }
      if (coverage) {
        // Read in full, so a value missing now was deleted in Health Connect.
        const gone = (c: string) => !(c in fields) && existing != null && (existing as Record<string, unknown>)[c] != null
        for (const [type, cols] of Object.entries(TYPE_COLUMNS)) {
          if (coverage.failed.has(type)) continue
          // Distance, breathing and VO2 max are only read by newer apps; an
          // older app leaving them out does not mean they were deleted.
          if (NEWER_TYPES.has(type) && !newerRead.has(type)) continue
          for (const c of cols) {
            if (c === "weight" && manualWeight.has(key)) continue
            if (gone(c)) fields[c] = null
          }
        }
        if (!coverage.failed.has("Steps") && !coverage.failed.has("ExerciseSession") && gone("activeMinutes")) fields.activeMinutes = null
      }
      const present = Object.values(fields).some(v => v !== null && v !== undefined)
      // Absent is not zero, and nothing is not a day: a day with no value
      // left to write makes no row.
      if (!present && !Object.values(fields).includes(null)) return []
      if (!present && !existing) return []
      if (day) {
        if (coverage) sources.replace(date, "hc", fields)
        else sources.record(date, "hc", fields)
        const seen = new Set<string>()
        if (day.origins && typeof day.origins === "object") {
          for (const [pkg, own] of Object.entries(day.origins).slice(0, MAX_ORIGINS)) {
            if (own && typeof own === "object" && isHcOrigin("hc:" + pkg)) {
              seen.add("hc:" + pkg)
              if (coverage) sources.replace(date, "hc:" + pkg, readDay(own))
              else sources.record(date, "hc:" + pkg, readDay(own))
            }
          }
        }
        if (coverage) for (const o of sources.origins(date)) if (!seen.has(o)) sources.replace(date, o, null)
      } else if (coverage) {
        sources.replace(date, "hc", null)
        for (const o of sources.origins(date)) sources.replace(date, o, null)
      }
      const allowed: Record<string, unknown> = sources.resolve(date, phoneFieldsRespectingRing(sources.existing(date, existing), fields as never))
      const syncedAt = new Date()
      // Only what the ring rule and the chosen sources allowed is written.
      const create = Object.fromEntries(Object.entries({ ...fields, ...allowed }).filter(([, v]) => v !== null))
      return [() => prisma.healthLog.upsert({
        where: { userId_date: { userId, date } },
        create: { userId, date, ...create, syncedAt },
        update: { ...allowed, syncedAt },
      })]
    })

  await sources.flush()
  for (let i = 0; i < writes.length; i += WRITE_BATCH) {
    await Promise.all(writes.slice(i, i + WRITE_BATCH).map(w => w()))
  }

  // Extras: a failure here must not cost the daily values already written.
  const workouts = await importHcWorkouts(userId, body.workouts ?? (coverage ? [] : undefined), coverage && !coverage.failed.has("ExerciseSession") && Array.isArray(body.workouts) ? { from: coverage.from, to: coverage.to } : undefined).catch(e => { console.error("[health-connect] workouts:", e); return 0 })
  await saveHeartPoints(userId, valid).catch(e => console.error("[health-connect] heart points:", e))
  await importHcExtras(userId, body.extras, valid, coverage).catch(e => console.error("[health-connect] extras:", e))

  // Record last sync timestamp
  await prisma.userPreference.upsert({
    where: { userId_key: { userId, key: "health_connect_last_sync" } },
    create: { userId, key: "health_connect_last_sync", value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  }).catch(() => {})

  return NextResponse.json({ success: true, synced: writes.length, workouts })
}
