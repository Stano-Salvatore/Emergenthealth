// The one parser for insights_cache:overall.
//
// The cache is written as an envelope — { at, v, payload: { insights, … } } —
// by the insights page and the watch cron alike. Two readers in claude.ts
// disagreed about that: the chat context read payload.insights and saw ten
// patterns; the get_analysis tool read parsed.insights, saw undefined, and
// told the user "the cached pattern run is empty" in the same conversation.
// Every reader goes through here now, so the shape can only be wrong once.

export interface CachedInsight {
  id?: string
  title?: string
  finding?: string
  tier?: string
  delta?: number
  weekendDriven?: boolean
  highGroupN?: number
  lowGroupN?: number
  coverage?: string
  confounded?: string
  confident?: boolean
  [key: string]: unknown
}

/**
 * One card as a line for a model to read, with the caveats the Insights page
 * shows under it. A card flagged as weekend-driven, confounded or thinly
 * covered is still a card, and it still reaches the model — but handed over
 * as `finding` alone it arrived as a plain established fact, and the brief
 * repeated it as one while the page beneath said otherwise.
 */
export function insightForModel(i: CachedInsight): string {
  const text = i.finding ?? i.title ?? ""
  const caveats: string[] = []
  if (i.weekendDriven) caveats.push("mostly weekends — the effect fades or flips on weekdays alone")
  if (i.confounded) caveats.push(i.confounded)
  if (i.coverage) caveats.push(i.coverage)
  return caveats.length > 0 ? `${text} (caveat: ${caveats.join("; ")})` : text
}

export function parseInsightsCache(raw: string | null | undefined): { insights: CachedInsight[]; at: number | null } {
  if (!raw) return { insights: [], at: null }
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return { insights: parsed, at: null }
    const insights = Array.isArray(parsed?.payload?.insights) ? parsed.payload.insights
      : Array.isArray(parsed?.insights) ? parsed.insights
      : []
    const at = typeof parsed?.at === "number" ? parsed.at : null
    return { insights, at }
  } catch {
    return { insights: [], at: null }
  }
}

/** Younger than this, a cached run is served as it is. */
const FRESH_MS = 6 * 60 * 60 * 1000
/**
 * Older than fresh but younger than this, a run is served at once and a new
 * one computed after the response. The watch cron writes the overall run once
 * a day in the late afternoon UTC, so it is about fourteen hours old by the
 * next morning's first open — which a plain six-hour TTL always found
 * expired, and made wait on the full engine.
 */
const STALE_MS = 36 * 60 * 60 * 1000

export type InsightsCacheState = "fresh" | "stale" | "unusable"

/**
 * Whether a cache envelope may be shown. A run from another engine version is
 * never shown, however new: it would hide families that were just added, and
 * carry labels for cuts the engine no longer applies.
 */
export function insightsCacheState(
  envelope: { at?: unknown; v?: unknown; payload?: { dataRange?: { days?: unknown } } } | null | undefined,
  now: number,
  engineVersion: number,
  synced?: HealthChange | null,
): InsightsCacheState {
  if (!envelope || envelope.v !== engineVersion || typeof envelope.at !== "number") return "unusable"
  const age = now - envelope.at
  if (age >= STALE_MS) return "unusable"
  if (synced) {
    // A backfill, or the first data after a nearly empty run: what is cached
    // describes a different history, so it is not shown again.
    if (synced.bulkAt > envelope.at) return "unusable"
    if (synced.at > envelope.at) {
      const days = envelope.payload?.dataRange?.days
      return typeof days === "number" && days < THIN_RUN_DAYS ? "unusable" : "stale"
    }
  }
  return age < FRESH_MS ? "fresh" : "stale"
}

const THIN_RUN_DAYS = 14
/** This many brand-new days in one sync is a backfill. */
export const BULK_SYNC_DAYS = 3
export const HEALTH_CHANGE_KEY = "health_data_changed"
export interface HealthChange { at: number; bulkAt: number }

export function parseHealthChange(raw: string | null | undefined): HealthChange | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw)
    return typeof p?.at === "number" ? { at: p.at, bulkAt: typeof p.bulkAt === "number" ? p.bulkAt : 0 } : null
  } catch { return null }
}

const STILL_GROWING = new Set(["steps", "caloriesBurned", "totalCalories", "activeMinutes", "activityScore", "sedentaryTime", "distanceKm"])

/**
 * Whether a write changes what an insights run would see. The hourly sync
 * re-sends the same 30 days and nudges today's step count; neither counts.
 */
export function isNewHealthData(before: Record<string, unknown>, after: Record<string, unknown>, past: boolean): boolean {
  for (const [c, v] of Object.entries(after)) {
    if (v == null || before[c] === v) continue
    if (before[c] == null || past || !STILL_GROWING.has(c)) return true
  }
  return false
}

const inFlight = new Map<string, Promise<unknown>>()

/**
 * Join a computation already running under `key` rather than start a second.
 * Per server instance only — enough for the case that mattered, the Insights
 * page and its Watched panel asking for the same period in the same second.
 */
export function shareInFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key)
  if (running) return running as Promise<T>
  const p = run().finally(() => inFlight.delete(key))
  inFlight.set(key, p)
  return p
}
