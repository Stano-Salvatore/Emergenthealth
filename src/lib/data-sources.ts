// Per-metric source of truth. Pure: the Settings card imports the labels and
// the writers import the rule. The database half is lib/data-sources-store.
//
// "Automatic" is the rule in lib/health-precedence, untouched. A chosen source
// wins on every day it has a value; on days it has none, the automatic value
// stands. One source per metric per day, so nothing is ever added together.

export type SourceValue = number | string | null
/** Column values as stored in JSON: instants are ISO strings. */
export type SourceValues = Record<string, SourceValue>
export type DaySources = Record<string, { values: SourceValues; at: number }>

export const BEFORE = "_before"
export const AUTO = "_auto"
export const EARLIER = "earlier"

export const NIGHT_CORE = ["sleepDuration", "deepSleep", "remSleep", "lightSleep", "sleepStart", "sleepEnd"]
/** Details of the same night. They travel with it, so one source's stages never sit beside another's score. */
export const NIGHT_EXTRA = ["sleepEfficiency", "sleepLatency", "awakeTime", "timeInBed", "restlessPeriods", "sleepScore"]
const ACTIVITY = ["steps", "caloriesBurned", "totalCalories", "activeMinutes"]
const DATE_COLUMNS = new Set(["sleepStart", "sleepEnd"])

export interface MetricDef {
  id: string
  label: string
  /** The column shown, and the one a source must have to win the day. */
  primary: string
  columns: string[]
  unit: "duration" | "steps" | "min" | "kcal" | "bpm" | "ms" | "%" | "°C" | "score" | "/min" | "kg" | "km" | "ml/kg/min"
  /** Sources that can produce this metric. */
  sources: string[]
}

const one = (id: string, label: string, unit: MetricDef["unit"], sources: string[]): MetricDef =>
  ({ id, label, primary: id, columns: [id], unit, sources })

export const METRICS: MetricDef[] = [
  { id: "sleep", label: "Sleep", primary: "sleepDuration", columns: [...NIGHT_CORE, ...NIGHT_EXTRA], unit: "duration", sources: ["oura", "hc", "apple", "phone", "manual", "import"] },
  one("steps", "Steps", "steps", ["oura", "hc", "apple", "manual", "import"]),
  one("activeMinutes", "Active minutes", "min", ["oura", "hc", "apple", "manual"]),
  one("caloriesBurned", "Active calories", "kcal", ["oura", "hc", "apple", "manual", "import"]),
  one("totalCalories", "Total calories", "kcal", ["oura", "hc"]),
  one("restingHR", "Resting heart rate", "bpm", ["oura", "hc", "apple", "manual"]),
  one("hrv", "Heart rate variability", "ms", ["oura", "hc", "apple"]),
  one("spo2", "Blood oxygen", "%", ["oura", "hc"]),
  one("skinTemp", "Skin temperature", "°C", ["oura"]),
  one("readinessScore", "Readiness score", "score", ["oura"]),
  one("activityScore", "Activity score", "score", ["oura"]),
  one("weight", "Weight", "kg", ["hc", "apple", "manual", "import"]),
  one("distanceKm", "Distance", "km", ["oura", "hc"]),
  one("breathingRate", "Breathing rate", "/min", ["oura", "hc"]),
  one("vo2Max", "VO2 max", "ml/kg/min", ["oura", "hc"]),
]

export const TRACKED_COLUMNS = [...new Set([...METRICS.flatMap(m => m.columns), "sedentaryTime", "distanceKm", "breathingRate", "vo2Max"])]

export const metricById = (id: string) => METRICS.find(m => m.id === id)
export type Choices = Record<string, string>

const HC_ORIGIN = /^hc:[A-Za-z0-9._-]{1,120}$/
export const isHcOrigin = (s: string) => HC_ORIGIN.test(s)
export const familyOf = (s: string) => (s.startsWith("hc:") ? "hc" : s)

export function canChoose(metricId: string, source: string): boolean {
  const m = metricById(metricId)
  if (!m) return false
  if (source.startsWith("hc:") && !isHcOrigin(source)) return false
  return m.sources.includes(familyOf(source))
}

const SOURCE_LABELS: Record<string, string> = {
  auto: "Automatic",
  oura: "Oura",
  hc: "Health Connect",
  apple: "Apple Health",
  phone: "Phone estimate",
  manual: "Entered by hand",
  import: "Imported file",
  earlier: "Earlier records",
}

const HC_APPS: Record<string, string> = {
  "com.sec.android.app.shealth": "Samsung Health",
  "com.ouraring.oura": "Oura",
  "com.google.android.apps.fitness": "Google Fit",
  "com.fitbit.FitbitMobile": "Fitbit",
  "com.garmin.android.apps.connectmobile": "Garmin Connect",
  "com.withings.waho": "Withings",
  "com.strava": "Strava",
  "fi.polar.polarflow": "Polar Flow",
  "com.whoop.android": "WHOOP",
  "com.xiaomi.wearable": "Mi Fitness",
  "com.huami.watch.hmwatchmanager": "Zepp",
  "com.urbandroid.sleep": "Sleep as Android",
  "com.google.android.apps.healthdata": "Health Connect",
  "android": "Android",
}

export function sourceLabel(source: string): string {
  if (source.startsWith("hc:")) {
    const pkg = source.slice(3)
    const name = HC_APPS[pkg] ?? (pkg.startsWith("com.android.healthconnect.phone") ? "This phone" : pkg)
    return name + " via Health Connect"
  }
  return SOURCE_LABELS[source] ?? source
}

export function formatMetric(m: MetricDef, v: SourceValue | undefined): string {
  if (typeof v !== "number") return "–"
  const r1 = Math.round(v * 10) / 10
  switch (m.unit) {
    case "duration": { const h = Math.floor(v / 60), mm = Math.round(v % 60); return h ? h + "h " + String(mm).padStart(2, "0") + "m" : mm + "m" }
    case "steps": return Math.round(v).toLocaleString("en-GB")
    case "%": return r1 + "%"
    case "°C": return (v > 0 ? "+" : "") + (Math.round(v * 100) / 100) + " °C"
    case "score": return String(Math.round(v))
    case "ms": return Math.round(v) + " ms"
    case "kcal": return Math.round(v).toLocaleString("en-GB") + " kcal"
    default: return r1 + " " + m.unit
  }
}

/** Tracked columns of a row or a write, as JSON values. Nulls are kept only when asked. */
export function toValues(row: object | null | undefined, keepNull = false, columns: string[] = TRACKED_COLUMNS): SourceValues {
  const out: SourceValues = {}
  if (!row) return out
  const r = row as Record<string, unknown>
  for (const c of columns) {
    const v = r[c]
    if (v instanceof Date) { if (!Number.isNaN(v.getTime())) out[c] = v.toISOString() }
    else if (typeof v === "number" && Number.isFinite(v)) out[c] = v
    else if (typeof v === "string" && DATE_COLUMNS.has(c)) out[c] = v
    else if (v === null && keepNull) out[c] = null
  }
  return out
}

/** JSON values back into what Prisma writes. */
export function toColumns(values: SourceValues): Record<string, number | Date | null> {
  const out: Record<string, number | Date | null> = {}
  for (const [c, v] of Object.entries(values)) {
    if (!TRACKED_COLUMNS.includes(c)) continue
    if (v === null) out[c] = null
    else if (DATE_COLUMNS.has(c)) out[c] = new Date(v)
    else if (typeof v === "number") out[c] = v
  }
  return out
}

/**
 * A later write from the same source over its earlier one. A whole new night
 * (one with bed times) replaces the old night rather than mixing with it.
 */
export function mergeSample(prev: SourceValues, incoming: SourceValues): SourceValues {
  const out: SourceValues = { ...prev }
  if (incoming.sleepStart != null && incoming.sleepDuration != null) {
    for (const c of [...NIGHT_CORE, ...NIGHT_EXTRA]) if (c in out) out[c] = null
  }
  // A cleared value stays as null, so an older inferred one cannot return.
  for (const [c, v] of Object.entries(incoming)) out[c] = v
  return out
}

const RING_MARKERS = ["readinessScore", "activityScore", "sedentaryTime", "skinTemp", "breathingRate", "sleepLatency", "restlessPeriods", "awakeTime", "timeInBed"]

/** Split a row from before sources were tracked into what the ring wrote and the rest. */
export function inferEarlier(row: SourceValues, ringMarked: boolean): Record<string, SourceValues> {
  const ring = ringMarked || RING_MARKERS.some(c => row[c] != null)
  const ringActivity = !ringMarked || row.activityScore != null || row.sedentaryTime != null
  const out: Record<string, SourceValues> = {}
  for (const [c, v] of Object.entries(row)) {
    if (v == null || !TRACKED_COLUMNS.includes(c)) continue
    const fromRing = ring && c !== "weight" && (ringActivity || !ACTIVITY.includes(c))
    ;(out[fromRing ? "oura" : EARLIER] ??= {})[c] = v
  }
  return out
}

/**
 * Every real source's values for a day: recorded samples, with what the row
 * held before tracking filling in metrics that source has not re-sent.
 */
export function daySources(samples: DaySources, current: SourceValues, ringMarked: boolean): DaySources {
  const out: DaySources = {}
  const before = samples[BEFORE]
  const base = before ? before.values : (samples[AUTO] ? { ...current, ...samples[AUTO].values } : current)
  const marked = before ? before.values.ring === 1 : ringMarked
  for (const [s, values] of Object.entries(inferEarlier(base, marked))) out[s] = { values, at: 0 }
  for (const [s, sample] of Object.entries(samples)) {
    if (s.startsWith("_")) continue
    const inferred = out[s]?.values
    let values = sample.values
    if (inferred) {
      values = { ...sample.values }
      for (const m of METRICS) {
        if (m.columns.some(c => c in sample.values)) continue
        for (const c of m.columns) if (inferred[c] != null) values[c] = inferred[c]
      }
    }
    out[s] = { values, at: sample.at }
  }
  return out
}

/** The values the automatic rule holds for a day. */
export function autoValues(current: SourceValues, samples: DaySources): SourceValues {
  const snap = samples[AUTO]?.values
  if (!snap) return current
  const out = { ...current }
  for (const [c, v] of Object.entries(snap)) {
    if (v === null) delete out[c]
    else out[c] = v
  }
  return out
}

export function chosenWins(m: MetricDef, sources: DaySources, choice: string | undefined): boolean {
  return !!choice && choice !== "auto" && sources[choice]?.values[m.primary] != null
}

/** One metric's columns for a day, and the source that supplied them. */
export function resolveMetric(
  m: MetricDef, auto: SourceValues, sources: DaySources, choice?: string,
): { values: SourceValues; source: string | null; chosen: boolean } {
  const wins = chosenWins(m, sources, choice)
  const from = wins ? sources[choice!].values : auto
  const values: SourceValues = {}
  for (const c of m.columns) values[c] = from[c] ?? null
  return { values, source: wins ? choice! : attribute(m, auto, sources), chosen: wins }
}

const ORDER = ["oura", "hc", "apple", "manual", "import", EARLIER]

/** Which source the automatic value most likely came from. */
export function attribute(m: MetricDef, auto: SourceValues, sources: DaySources): string | null {
  const v = auto[m.primary]
  if (v == null) return null
  const matches = ORDER.filter(s => sources[s]?.values[m.primary] === v)
  if (!matches.length) return EARLIER
  if (matches.includes("oura") && sources.oura.at > 0) return "oura"
  const recorded = matches.filter(s => sources[s].at > 0).sort((a, b) => sources[b].at - sources[a].at)
  return recorded[0] ?? matches[0]
}

/**
 * What to write for a day after a writer ran its automatic rule.
 * auto = the automatic values after that write.
 * Returns the snapshot to keep and the columns to put in HealthLog.
 */
export function applyChoices(auto: SourceValues, sources: DaySources, choices: Choices): { snapshot: SourceValues; columns: SourceValues } {
  const snapshot: SourceValues = {}
  const columns: SourceValues = {}
  for (const [id, choice] of Object.entries(choices)) {
    const m = metricById(id)
    if (!m) continue
    const r = resolveMetric(m, auto, sources, choice)
    if (!r.chosen) continue
    for (const c of m.columns) {
      snapshot[c] = auto[c] ?? null
      columns[c] = r.values[c]
    }
  }
  return { snapshot, columns }
}

/** Columns whose value differs between two sets. */
export function diffValues(next: SourceValues, prev: SourceValues): SourceValues {
  const out: SourceValues = {}
  for (const [c, v] of Object.entries(next)) if ((prev[c] ?? null) !== (v ?? null)) out[c] = v
  return out
}

// ─── Keeping Oura out of AI prompts ──────────────────────────────────────────

const KEEP_FOR_AI = new Set(["id", "userId", "date", "syncedAt", "weight", "workouts"])

/**
 * A HealthLog row as an AI may see it when Oura data is excluded. Any column
 * not proven to come from another source is dropped, including columns this
 * file has never heard of. Where another source has the value, that is used.
 */
export function withoutOura(row: Record<string, unknown>, sources: DaySources, choices: Choices = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(row)) out[k] = KEEP_FOR_AI.has(k) ? row[k] : null
  const others = ["hc", "apple", "manual", "import"]
  for (const m of METRICS) {
    if (m.id === "weight") continue
    const choice = choices[m.id]
    const order = choice && choice !== "oura" ? [choice, ...others] : others
    const pick = order.find(s => sources[s]?.values[m.primary] != null)
    if (!pick) continue
    const cols = toColumns(Object.fromEntries(m.columns.map(c => [c, sources[pick].values[c] ?? null])))
    for (const c of m.columns) if (c in row) out[c] = cols[c]
  }
  const dist = others.find(s => sources[s]?.values.distanceKm != null)
  if (dist && "distanceKm" in row) out.distanceKm = sources[dist].values.distanceKm
  return out
}

export interface SourceOption { source: string; label: string; value: string | null; date: string | null }
export interface MetricRow {
  id: string
  label: string
  choice: string
  /** The source behind the newest value shown in the app. */
  current: SourceOption | null
  options: SourceOption[]
}
export interface FreshnessRow { id: string; label: string; at: string | null; state: "ok" | "stale" | "failed" | "never"; note: string | null }
export interface DataSourcesView {
  metrics: MetricRow[]
  freshness: FreshnessRow[]
  hasOura: boolean
  excludeOuraFromAi: boolean
}

export function hasAnyValue(row: Record<string, unknown>): boolean {
  return Object.entries(row).some(([k, v]) => v != null && !["id", "userId", "date", "syncedAt", "ringAt"].includes(k))
}
