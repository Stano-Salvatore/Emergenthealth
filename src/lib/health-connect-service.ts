// Health Connect service — only runs inside the Capacitor Android WebView.
// Gracefully no-ops in browser / SSR context.
//
// Uses @kiwi-health/capacitor-health-connect which supports:
// Steps, SleepSession (+ stages), RestingHeartRate, HeartRateVariabilityRmssd,
// OxygenSaturation, Weight, ActiveCaloriesBurned, TotalCaloriesBurned.
//
// Sleep stage codes (Health Connect):
//   1 = AWAKE_IN_BED, 2 = SLEEPING, 3 = OUT_OF_BED,
//   4 = LIGHT_SLEEP, 5 = DEEP_SLEEP, 6 = REM_SLEEP

export type HCAvailability = "Available" | "NotInstalled" | "NotSupported"

import { isNativeShell } from "@/lib/native/shell"
import { todayLocalISO } from "@/lib/local-date"
import { countsAsWorkout, exerciseWorkoutType, hrHistograms, mergeSpans, stepActiveMinutes, type HrHistogram, type Span } from "@/lib/health-connect-activity"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Plugin = any

async function getPlugin(): Promise<{ plugin: Plugin } | null> {
  if (typeof window === "undefined") return null
  // The plugin has no web implementation: in a browser every call rejects
  // with '"HealthConnect" plugin is not implemented on web', and the auto-sync
  // on the dashboard layout made that an unhandled rejection in every web
  // session. Not even worth importing outside the shell.
  if (!isNativeShell()) return null
  try {
    const mod = await import("@kiwi-health/capacitor-health-connect")
    // Holder object: the Capacitor proxy is thenable (`then` is a bridge
    // call), so returning it from this async function would invoke
    // HealthConnect.then() — unimplemented on Android, 66 times in the logs.
    const plugin = (mod as any).HealthConnect ?? null // eslint-disable-line @typescript-eslint/no-explicit-any
    return plugin ? { plugin } : null
  } catch {
    return null
  }
}

// Callers unwrap the holder themselves: `const hc = (await getPlugin())?.plugin`.
// An async helper returning the bare proxy brings the same hang back.

/** Older APKs can leave a call unanswered; no screen should spin for ever. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Health Connect did not answer")), ms)
    p.then(v => { clearTimeout(t); resolve(v) }, e => { clearTimeout(t); reject(e) })
  })
}
const CHECK_MS = 15_000
const READ_MS = 90_000

/** True on APKs whose manifest declares the newer types and whose plugin is patched. */
async function capabilityVersion(hc: Plugin): Promise<number> {
  try {
    const r = await within<{ version?: number }>(Promise.resolve(hc.ehCapabilities()), CHECK_MS)
    return r?.version ?? 0
  } catch {
    return 0
  }
}


export async function checkAvailability(): Promise<HCAvailability> {
  const hc = (await getPlugin())?.plugin ?? null
  if (!hc) return "NotSupported"
  try {
    const { availability } = await within<{ availability: string }>(hc.checkAvailability(), CHECK_MS)
    return availability as HCAvailability
  } catch {
    return "NotSupported"
  }
}

/**
 * The record types this app asks Health Connect for.
 *
 * Exported because the AndroidManifest has to declare a matching
 * `android.permission.health.READ_*` for every one of them — Health Connect
 * grants nothing it has not been told about, and the refusal is silent.
 * `health-permissions-declared.test.ts` holds the two lists together.
 */
export const READ_TYPES = [
  "Steps",
  "SleepSession",
  "RestingHeartRate",
  "HeartRateVariabilityRmssd",
  "OxygenSaturation",
  "Weight",
  "ActiveCaloriesBurned",
  "TotalCaloriesBurned",
  "ExerciseSession",
  "HeartRateSeries",
  // Read by APKs that declare them (capability 3 and up).
  "Distance",
  "FloorsClimbed",
  "RespiratoryRate",
  "BodyTemperature",
  "BodyFat",
  "BloodPressure",
  "BloodGlucose",
  "Hydration",
  "Nutrition",
  "Vo2Max",
] as const

/** Added with capability 3: distance, floors, breathing, body temperature, body fat, blood pressure, glucose, drinks, meals, VO2 max. */
export const MORE_TYPES = new Set<string>(["Distance","FloorsClimbed","RespiratoryRate","BodyTemperature","BodyFat","BloodPressure","BloodGlucose","Hydration","Nutrition","Vo2Max"])

/** Added later: an APK from before them cannot grant them, so it is not asked. */
const EXTRA_TYPES = new Set<string>(["ExerciseSession", "HeartRateSeries"])

async function typesFor(hc: Plugin): Promise<string[]> {
  const v = await capabilityVersion(hc)
  return READ_TYPES.filter(t => (v >= 2 || !EXTRA_TYPES.has(t)) && (v >= 3 || !MORE_TYPES.has(t)))
}

export async function requestPermissions(): Promise<boolean> {
  const hc = (await getPlugin())?.plugin ?? null
  if (!hc) return false
  try {
    const read = await typesFor(hc)
    // Already allowed: asking again only risks a failed prompt.
    const have = await within<{ hasAllPermissions?: boolean }>(hc.checkHealthPermissions({ read, write: [] }), CHECK_MS)
    if (have?.hasAllPermissions === true) return true
    const result = await hc.requestHealthPermissions({ read, write: [] })
    return result.hasAllPermissions === true
  } catch {
    return false
  }
}

/** Which of the types this phone will actually hand over. */
export interface TypePermissions {
  granted: string[]
  missing: string[]
}

/**
 * Ask about each record type on its own.
 *
 * Every read goes through `safeRead`, which returns `[]` on any error — so a
 * type the phone refuses is indistinguishable from a type with no records.
 * That is fine for a ring taken off for a night and very much not fine for a
 * permission that can never be granted, which looks the same forever.
 *
 * `requestHealthPermissions` answers only `hasAllPermissions`, so one refusal
 * out of eight reads as a flat "denied" with no way to learn which, while the
 * other seven may be working perfectly.
 *
 * Asked one type at a time deliberately. The plugin's granted list comes back
 * as Android permission strings, and mapping those back to record types means
 * re-deriving AndroidX's own table by hand — which is not mechanical
 * (`HeartRateVariabilityRmssd` is granted by `READ_HEART_RATE_VARIABILITY`,
 * suffix dropped). Eight cheap calls let the plugin do the mapping it already
 * does correctly.
 */
export async function permissionsByType(): Promise<TypePermissions | null> {
  const hc = (await getPlugin())?.plugin ?? null
  if (!hc) return null
  const granted: string[] = []
  const missing: string[] = []
  for (const type of await typesFor(hc)) {
    try {
      const r = await within<{ hasAllPermissions?: boolean }>(hc.checkHealthPermissions({ read: [type], write: [] }), CHECK_MS)
      ;(r.hasAllPermissions === true ? granted : missing).push(type)
    } catch {
      missing.push(type)
    }
  }
  return { granted, missing }
}

export type DayPayload = {
  date: string           // "YYYY-MM-DD"
  steps?: number
  sleepDurationMin?: number
  deepSleepMin?: number
  remSleepMin?: number
  lightSleepMin?: number
  sleepStart?: string    // ISO
  sleepEnd?: string
  restingHR?: number
  hrv?: number
  spo2?: number
  weight?: number        // kg
  caloriesBurned?: number
  totalCalories?: number
  activeMinutes?: number
  /** Minutes at each heart rate; the server turns it into heart points. */
  hrMinutes?: HrHistogram
  origins?: Record<string, DayPayload>
  distanceKm?: number
  breathingRate?: number
  vo2Max?: number
  floors?: number
  bodyTemp?: number
}

/** Records that are kept one by one rather than summed into a day. */
export type HcExtras = {
  bloodPressure: { id: string; time: string; systolic: number; diastolic: number }[]
  bodyFat: { id: string; time: string; day: string; pct: number }[]
  hydration: { id: string; time: string; ml: number }[]
  nutrition: { id: string; time: string; name: string; mealType: string; kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }[]
  glucose: { id: string; time: string; day: string; mmol: number }[]
  /** Types this phone read in full, so records missing now were deleted. */
  read: string[]
}

export type WorkoutPayload = { id: string; type: string; title?: string; start: string; end: string; day: string }

/**
 * The day an instant belongs to, on the clock the phone is showing.
 *
 * `toISOString().slice(0, 10)` is the UTC day, and this code only ever runs on
 * the user's own device — so for anyone ahead of Greenwich every record
 * between local midnight and their offset was filed under yesterday. In
 * Central European Summer Time that is two hours of every night: the steps
 * walked home after midnight, the calories burned with them, and a weight
 * taken before dawn, all added to the wrong day and then correlated against
 * the wrong night's sleep. Health Connect hands back instants; the device
 * clock is the one the user keeps.
 */
export function dateStr(d: Date): string {
  return todayLocalISO(d)
}

function avg(arr: number[]): number | undefined {
  if (!arr.length) return undefined
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

export async function readLast30Days(): Promise<{ days: DayPayload[]; failedTypes: string[]; workouts: WorkoutPayload[]; window: { from: string; to: string }; extras?: HcExtras }> {
  const hc = (await getPlugin())?.plugin ?? null
  if (!hc) return { days: [], failedTypes: [], workouts: [], window: { from: "", to: "" } }

  const endTime = new Date()
  // From a local midnight. Starting exactly 30 x 24 h ago cut the oldest day
  // in two, and each sync overwrote that day's full count with the remainder.
  const startTime = new Date(endTime)
  startTime.setDate(startTime.getDate() - 29)
  startTime.setHours(0, 0, 0, 0)
  const firstDay = dateStr(startTime)
  const timeRangeFilter = { type: "between" as const, startTime, endTime }

  // A refused type still reads as an empty list downstream — but its NAME is
  // collected now, so the sync outcome can say which reads failed this run
  // instead of a broken read posing as a quiet week.
  //
  // Refusals are learned from the permission check, never from a read: the
  // plugin's readRecords has no reject path, so a SecurityException for an
  // ungranted type is thrown inside its coroutine, never reaches the catch
  // below, and kills the app (or leaves the promise hanging).
  const perms = await permissionsByType()
  const granted = new Set<string>(perms?.granted ?? [])
  const failedTypes: string[] = [...(perms?.missing ?? [])]
  async function safeRead(type: string) {
    if (!granted.has(type)) return []
    try {
      const { records } = await within<{ records: unknown[] }>(hc.readRecords({ type, timeRangeFilter }), READ_MS)
      return records as any[] // eslint-disable-line @typescript-eslint/no-explicit-any
    } catch {
      failedTypes.push(type)
      return []
    }
  }

  const all: Record<string, HcRecord[]> = {}
  for (const type of ["Steps","SleepSession","RestingHeartRate","HeartRateVariabilityRmssd","OxygenSaturation","Weight","ActiveCaloriesBurned","TotalCaloriesBurned","ExerciseSession"]) all[type] = await safeRead(type)
  const more = (await capabilityVersion(hc)) >= 3
  if (more) for (const type of MORE_TYPES) all[type] = await safeRead(type)
  // A night that began before the window was cut off by it. The oldest night
  // ends on the first day, so it is read separately from the evening before.
  {
    const sleepFrom = new Date(startTime)
    sleepFrom.setDate(sleepFrom.getDate() - 1)
    sleepFrom.setHours(12, 0, 0, 0)
    if (granted.has("SleepSession")) {
      try {
        const { records } = await within<{ records: unknown[] }>(hc.readRecords({ type: "SleepSession", timeRangeFilter: { type: "between", startTime: sleepFrom, endTime: startTime } }), READ_MS)
        const seen = new Set(all.SleepSession.map(r => r.metadata?.id ?? r.startTime))
        for (const r of records as HcRecord[]) if (!seen.has(r.metadata?.id ?? r.startTime)) all.SleepSession.push(r)
      } catch { /* the main read already reported a failure */ }
    }
  }
  all.SleepSession = all.SleepSession.filter(r => dateStr(new Date(r.endTime)) >= firstDay)
  const days = aggregateDays(all).filter(d => d.date >= firstDay)

  // The same days per app, so one app can be chosen in Data sources.
  const origins = new Set<string>()
  for (const list of Object.values(all)) for (const r of list) {
    const o = r.metadata?.dataOrigin
    if (typeof o === "string" && o) origins.add(o)
  }
  const byDate = new Map(days.map(d => [d.date, d]))
  for (const origin of origins) {
    const own = Object.fromEntries(Object.entries(all).map(([t, list]) => [t, list.filter(r => r.metadata?.dataOrigin === origin)]))
    for (const d of aggregateDays(own)) {
      const day = byDate.get(d.date)
      if (day) (day.origins ??= {})[origin] = d
    }
  }

  if (granted.has("HeartRateSeries")) {
    // Only the last week: the heart points ring shows the newest day.
    const hrStart = new Date(endTime)
    hrStart.setDate(hrStart.getDate() - 6)
    hrStart.setHours(0, 0, 0, 0)
    try {
      const r = await within<{ minutes: number[]; bpm: number[] }>(
        hc.readHeartRateMinutes({ timeRangeFilter: { type: "between", startTime: hrStart, endTime } }), READ_MS)
      for (const [d, h] of hrHistograms(r.minutes ?? [], r.bpm ?? [], dateStr)) {
        const day = byDate.get(d)
        if (day) day.hrMinutes = h
      }
    } catch {
      failedTypes.push("HeartRateSeries")
    }
  }

  const workouts: WorkoutPayload[] = []
  for (const r of all.ExerciseSession) {
    const s = spanOf(r)
    if (!s) continue
    const type = exerciseWorkoutType(r.exerciseType)
    if (!countsAsWorkout(type, (s.end - s.start) / 60_000)) continue
    const start = new Date(s.start).toISOString()
    workouts.push({
      id: String(r.metadata?.id || start), type, start, end: new Date(s.end).toISOString(), day: dateStr(new Date(s.start)),
      ...(typeof r.title === "string" && r.title.trim() ? { title: r.title.trim().slice(0, 80) } : {}),
    })
  }

  let extras: HcExtras | undefined
  if (more) {
    extras = collectExtras(all, failedTypes)
    for (const d of days) {
      const x = dailyExtras.get(d.date)
      if (x) Object.assign(d, x)
    }
    // Days that only have one of the newer types still count.
    for (const [date, x] of dailyExtras) if (date >= firstDay && !days.some(d => d.date === date)) days.push({ date, ...x })
  }

  return { days, failedTypes, workouts, window: { from: firstDay, to: dateStr(endTime) }, ...(extras ? { extras } : {}) }
}

const dailyExtras = new Map<string, Partial<DayPayload>>()

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (v && typeof v === "object" && typeof (v as { value?: unknown }).value === "number") return (v as { value: number }).value
  return null
}
function rid(r: HcRecord, fallback: string): string {
  return String(r.metadata?.id || r.metadata?.clientRecordId || fallback)
}
const MEALS: Record<number, string> = { 1: "breakfast", 2: "lunch", 3: "dinner", 4: "snack" }

function collectExtras(all: Record<string, HcRecord[]>, failed: string[]): HcExtras {
  dailyExtras.clear()
  const day = (d: string) => { if (!dailyExtras.has(d)) dailyExtras.set(d, {}); return dailyExtras.get(d)! }
  const recs = (t: string) => all[t] ?? []

  // Distance: metres summed per day, counted once per app (the largest app wins, like steps).
  const dist = new Map<string, Map<string, number>>()
  for (const r of recs("Distance")) {
    const m = num(r.distance); if (m == null) continue
    const d = dateStr(new Date(r.startTime)), o = String(r.metadata?.dataOrigin ?? "")
    if (!dist.has(d)) dist.set(d, new Map())
    dist.get(d)!.set(o, (dist.get(d)!.get(o) ?? 0) + m)
  }
  for (const [d, per] of dist) day(d).distanceKm = Math.round(Math.max(...per.values()) / 10) / 100

  const floors = new Map<string, Map<string, number>>()
  for (const r of recs("FloorsClimbed")) {
    const f = num(r.floors); if (f == null) continue
    const d = dateStr(new Date(r.startTime)), o = String(r.metadata?.dataOrigin ?? "")
    if (!floors.has(d)) floors.set(d, new Map())
    floors.get(d)!.set(o, (floors.get(d)!.get(o) ?? 0) + f)
  }
  for (const [d, per] of floors) day(d).floors = Math.round(Math.max(...per.values()) * 10) / 10

  const resp = new Map<string, number[]>()
  for (const r of recs("RespiratoryRate")) {
    const v = num(r.rate); if (v == null || v <= 0) continue
    const d = dateStr(new Date(r.time))
    if (!resp.has(d)) resp.set(d, [])
    resp.get(d)!.push(v)
  }
  for (const [d, v] of resp) day(d).breathingRate = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10

  // Body temperature: the day's average reading.
  const temp = new Map<string, number[]>()
  for (const r of recs("BodyTemperature")) {
    let v = num(r.temperature); if (v == null) continue
    if (r.temperature?.unit === "fahrenheit") v = (v - 32) / 1.8
    const d = dateStr(new Date(r.time))
    if (!temp.has(d)) temp.set(d, [])
    temp.get(d)!.push(v)
  }
  for (const [d, v] of temp) day(d).bodyTemp = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10

  // VO2 max: the latest reading of the day.
  const vo2 = new Map<string, { t: number; v: number }>()
  for (const r of recs("Vo2Max")) {
    const v = num(r.vo2MillilitersPerMinuteKilogram); if (v == null) continue
    const t = new Date(r.time).getTime(), d = dateStr(new Date(r.time))
    if (!vo2.has(d) || vo2.get(d)!.t < t) vo2.set(d, { t, v })
  }
  for (const [d, x] of vo2) day(d).vo2Max = Math.round(x.v * 10) / 10

  const out: HcExtras = { bloodPressure: [], bodyFat: [], hydration: [], nutrition: [], glucose: [], read: [...MORE_TYPES].filter(t => !failed.includes(t)) }
  for (const r of recs("BloodPressure")) {
    const s = num(r.systolic), d = num(r.diastolic)
    if (s == null || d == null) continue
    out.bloodPressure.push({ id: rid(r, r.time), time: new Date(r.time).toISOString(), systolic: Math.round(s), diastolic: Math.round(d) })
  }
  for (const r of recs("BodyFat")) {
    const v = num(r.percentage); if (v == null) continue
    out.bodyFat.push({ id: rid(r, r.time), time: new Date(r.time).toISOString(), day: dateStr(new Date(r.time)), pct: Math.round(v * 10) / 10 })
  }
  for (const r of recs("Hydration")) {
    const v = num(r.volume); if (v == null) continue
    const u = r.volume?.unit
    const ml = u === "milliliter" ? v : u === "fluidOunceUs" ? v * 29.5735 : (u === "liter" || !u) ? v * 1000 : null
    if (ml == null) continue
    out.hydration.push({ id: rid(r, r.startTime), time: new Date(r.startTime).toISOString(), ml: Math.round(ml) })
  }
  for (const r of recs("Nutrition")) {
    const kcal = toKcal(r.energy)
    const g = (x: unknown) => { const v = num(x); if (v == null) return null; const u = (x as { unit?: string })?.unit; return u === "milligram" ? v / 1000 : u === "kilogram" ? v * 1000 : v }
    const mt = typeof r.mealType === "number" ? MEALS[r.mealType] : typeof r.mealType === "string" ? r.mealType.toLowerCase() : undefined
    out.nutrition.push({
      id: rid(r, r.startTime), time: new Date(r.startTime).toISOString(),
      name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 120) : "Meal",
      mealType: mt && ["breakfast","lunch","dinner","snack"].includes(mt) ? mt : "other",
      kcal: kcal == null ? null : Math.round(kcal), proteinG: g(r.protein), carbsG: g(r.totalCarbohydrate), fatG: g(r.totalFat),
    })
  }
  for (const r of recs("BloodGlucose")) {
    let v = num(r.level); if (v == null) continue
    if (r.level?.unit === "milligramsPerDeciliter") v = v / 18.0156
    out.glucose.push({ id: rid(r, r.time), time: new Date(r.time).toISOString(), day: dateStr(new Date(r.time)), mmol: Math.round(v * 10) / 10 })
  }
  return out
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type HcRecord = any

function aggregateDays(records: Record<string, HcRecord[]>): DayPayload[] {
  const recs = (type: string) => records[type] ?? []
  const dayMap = new Map<string, DayPayload>()
  const getDay = (d: string) => {
    if (!dayMap.has(d)) dayMap.set(d, { date: d })
    return dayMap.get(d)!
  }

  const hrMap = new Map<string, number[]>()
  const hrvMap = new Map<string, number[]>()
  const spo2Map = new Map<string, number[]>()

  // Steps and calories: summed per app, then the largest single app's total
  // kept. Two apps writing the same walk (Samsung Health's pedometer and the
  // Oura app) both come back from readRecords — Health Connect de-duplicates
  // only in aggregate() — so adding across apps counts the day twice.
  const byOrigin = new Map<string, Map<string, number>>()
  const addByOrigin = (kind: "steps" | "active" | "total" | "minutes", d: string, r: any, v: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const key = `${kind}|${d}`
    const origin: string = r.metadata?.dataOrigin ?? "unknown"
    let perApp = byOrigin.get(key)
    if (!perApp) byOrigin.set(key, perApp = new Map())
    perApp.set(origin, (perApp.get(origin) ?? 0) + v)
  }

  // ── Active minutes: exercise sessions, then brisk steps outside them ──────
  const sessions = mergeSpans(recs("ExerciseSession").map(spanOf).filter((s): s is Span => s != null && s.end - s.start <= 86_400_000))
  const sessionMin = new Map<string, number>()
  for (const s of sessions) {
    const d = dateStr(new Date(s.start))
    sessionMin.set(d, (sessionMin.get(d) ?? 0) + (s.end - s.start) / 60_000)
  }

  // ── Steps ─────────────────────────────────────────────────────────────────
  for (const r of recs("Steps")) {
    addByOrigin("steps", dateStr(new Date(r.startTime)), r, r.count ?? 0)
    const s = spanOf(r)
    if (s) addByOrigin("minutes", dateStr(new Date(r.startTime)), r, stepActiveMinutes(s, r.count ?? 0, sessions))
  }

  // ── Sleep (longest session wins; stages summed) ───────────────────────────
  for (const r of recs("SleepSession")) {
    const start = new Date(r.startTime)
    const end = new Date(r.endTime)
    const d = dateStr(end) // attribute sleep to wake-up day
    const durationMin = Math.round((end.getTime() - start.getTime()) / 60_000)
    const day = getDay(d)
    if (!day.sleepDurationMin || durationMin > day.sleepDurationMin) {
      day.sleepDurationMin = durationMin
      day.sleepStart = start.toISOString()
      day.sleepEnd = end.toISOString()
      let light = 0, deep = 0, rem = 0
      for (const stage of r.stages ?? []) {
        const dur = Math.round(
          (new Date(stage.endTime).getTime() - new Date(stage.startTime).getTime()) / 60_000
        )
        if (stage.stage === 4) light += dur
        else if (stage.stage === 5) deep += dur
        else if (stage.stage === 6) rem += dur
      }
      // A shorter session's stages must not stay attached to this one.
      delete day.deepSleepMin; delete day.remSleepMin; delete day.lightSleepMin
      if (deep > 0) day.deepSleepMin = deep
      if (rem > 0) day.remSleepMin = rem
      if (light > 0) day.lightSleepMin = light
    }
  }

  // ── Resting HR (average per day) ─────────────────────────────────────────
  for (const r of recs("RestingHeartRate")) {
    const d = dateStr(new Date(r.time))
    if (!hrMap.has(d)) hrMap.set(d, [])
    // Skipped when absent, not counted as zero. These lists are averaged, so a
    // reading with no value would pull the day's figure towards a number no
    // heart ever produced — and a day where every record lacked one would come
    // out as exactly 0 bpm and be stored as a measurement.
    if (r.beatsPerMinute != null) hrMap.get(d)!.push(r.beatsPerMinute)
  }

  // ── HRV (average per day) ─────────────────────────────────────────────────
  for (const r of recs("HeartRateVariabilityRmssd")) {
    const d = dateStr(new Date(r.time))
    if (!hrvMap.has(d)) hrvMap.set(d, [])
    if (r.heartRateVariabilityMillis != null) hrvMap.get(d)!.push(r.heartRateVariabilityMillis)
  }

  // ── SpO₂ (average per day) ───────────────────────────────────────────────
  for (const r of recs("OxygenSaturation")) {
    const d = dateStr(new Date(r.time))
    if (!spo2Map.has(d)) spo2Map.set(d, [])
    if (r.percentage?.value != null) spo2Map.get(d)!.push(r.percentage.value)
  }

  // ── Weight (latest per day) ───────────────────────────────────────────────
  for (const r of recs("Weight")) {
    const d = dateStr(new Date(r.time))
    const kg = r.weight?.unit === "kilogram"
      ? r.weight.value
      : r.weight?.unit === "pound"
        ? r.weight.value * 0.453592
        : r.weight?.unit === "gram"
          ? r.weight.value / 1000
          : null
    if (kg != null) getDay(d).weight = Math.round(kg * 10) / 10
  }

  // ── Active calories ───────────────────────────────────────────────────────
  for (const r of recs("ActiveCaloriesBurned")) {
    const kcal = toKcal(r.energy)
    if (kcal != null) addByOrigin("active", dateStr(new Date(r.startTime)), r, kcal)
  }

  // ── Total calories ────────────────────────────────────────────────────────
  for (const r of recs("TotalCaloriesBurned")) {
    const kcal = toKcal(r.energy)
    if (kcal != null) addByOrigin("total", dateStr(new Date(r.startTime)), r, kcal)
  }

  for (const [key, perApp] of byOrigin) {
    const [kind, d] = key.split("|")
    const best = Math.max(...perApp.values())
    const day = getDay(d)
    if (kind === "steps") day.steps = best
    else if (kind === "active") day.caloriesBurned = Math.round(best)
    else if (kind === "minutes") day.activeMinutes = best
    else day.totalCalories = Math.round(best)
  }
  for (const [d, m] of sessionMin) getDay(d).activeMinutes = (getDay(d).activeMinutes ?? 0) + m
  for (const day of dayMap.values()) {
    if (day.activeMinutes != null) day.activeMinutes = Math.min(1440, Math.round(day.activeMinutes))
  }

  // Merge averaged metrics
  for (const [d, vals] of hrMap) {
    const a = avg(vals); if (a != null) getDay(d).restingHR = Math.round(a)
  }
  for (const [d, vals] of hrvMap) {
    const a = avg(vals); if (a != null) getDay(d).hrv = Math.round(a * 10) / 10
  }
  for (const [d, vals] of spo2Map) {
    const a = avg(vals); if (a != null) getDay(d).spo2 = Math.round(a * 10) / 10
  }

  return [...dayMap.values()]
}

function spanOf(r: HcRecord): Span | null {
  if (!r.startTime || !r.endTime) return null
  const start = new Date(r.startTime).getTime(), end = new Date(r.endTime).getTime()
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? { start, end } : null
}

/** Unrounded, so many small records add up. Null for a unit we don't know: unknown is not zero. */
function toKcal(energy: { unit: string; value: number } | null | undefined): number | null {
  if (!energy || typeof energy.value !== "number" || !Number.isFinite(energy.value)) return null
  switch (energy.unit) {
    case "kcal":         // what the plugin's Serializer.kt actually sends
    case "kilocalories": return energy.value
    case "cal":
    case "calories":     return energy.value / 1000
    case "joules":       return energy.value / 4184
    case "kilojoules":   return energy.value / 4.184
    default:             return null
  }
}
/**
 * What the last sync run actually did. A failing sync used to look exactly
 * like a quiet one — safeRead erased refused types, the auto-sync swallowed
 * the POST failure, and Settings inferred health from a timestamp written
 * only on success. Every run writes this record now, both endings, and the
 * Settings card reads it back where someone can act on it.
 */
export interface SyncOutcome {
  at: number
  ok: boolean
  synced?: number
  /** Record types the phone refused THIS run — partial data, said out loud. */
  failedTypes?: string[]
  error?: string
}

export const SYNC_OUTCOME_KEY = "hc_last_sync_outcome"

export function lastSyncOutcome(): SyncOutcome | null {
  try {
    const raw = localStorage.getItem(SYNC_OUTCOME_KEY)
    const parsed = raw ? JSON.parse(raw) as SyncOutcome : null
    return parsed && typeof parsed.at === "number" && typeof parsed.ok === "boolean" ? parsed : null
  } catch {
    return null
  }
}

function recordOutcome(o: SyncOutcome) {
  try { localStorage.setItem(SYNC_OUTCOME_KEY, JSON.stringify(o)) } catch { /* storage unavailable — the sync itself still ran */ }
}

export async function syncToServer(): Promise<{ synced: number; failedTypes: string[] }> {
  let failedTypes: string[] = []
  try {
    const read = await readLast30Days()
    failedTypes = read.failedTypes
    const days = read.days
    // The days this read covered, and which types it could not read. The
    // server uses them to drop values deleted in Health Connect since the
    // last sync: a day or metric that is gone is simply absent from `days`,
    // which used to leave the old value standing.
    const coverage = read.window.from ? { from: read.window.from, to: read.window.to, failedTypes } : undefined
    if (days.length === 0 && !coverage) {
      recordOutcome({ at: Date.now(), ok: true, synced: 0, failedTypes })
      return { synced: 0, failedTypes }
    }
    const res = await fetch("/api/sync/health-connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days, workouts: read.workouts, ...(coverage ? { coverage } : {}), ...(read.extras ? { extras: read.extras } : {}) }),
    })
    if (!res.ok) throw new Error(`Sync failed: ${res.status}`)
    const data = await res.json()
    const synced = data.synced ?? days.length
    recordOutcome({ at: Date.now(), ok: true, synced, failedTypes })
    return { synced, failedTypes }
  } catch (err) {
    recordOutcome({
      at: Date.now(), ok: false, failedTypes,
      error: err instanceof Error ? err.message : String(err),
    })
    throw err
  }
}
