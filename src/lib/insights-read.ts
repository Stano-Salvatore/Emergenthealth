// Shared server-side reader for cached correlation patterns.
//
// Reads both the 90-day ("overall") and 1-year ("year") caches, ranks and
// merges them through the single shared trust-first function, labels findings
// by period with their calculated-at dates, and schedules a non-blocking
// background refresh whenever a cache is stale or unusable.

import { after } from "next/server"
import { prisma } from "@/lib/prisma"
import { computeCorrelations, ENGINE_VERSION, PERIOD_DAYS } from "@/lib/correlations"
import {
  HEALTH_CHANGE_KEY,
  insightsCacheState,
  parseHealthChange,
  parseInsightsCache,
  shareInFlight,
  type CachedInsight,
} from "@/lib/insights-cache"
import {
  causeGroupKey,
  rankAndMergePatterns,
  type MergedInsight,
} from "@/lib/pattern-ranking"

export const insightsCacheKey = (period: string) => `insights_cache:${period}`

export function recomputeInsightsCache(
  userId: string,
  period: string,
  windowDays = PERIOD_DAYS[period] ?? 90,
  refresh = false,
) {
  return shareInFlight(`${userId}:${period}${refresh ? ":refresh" : ""}`, async () => {
    const at = Date.now()
    const { insights, totalDays } = await computeCorrelations(userId, windowDays)
    const payload = { insights, dataRange: { days: totalDays } }
    await prisma.userPreference.upsert({
      where: { userId_key: { userId, key: insightsCacheKey(period) } },
      create: { userId, key: insightsCacheKey(period), value: JSON.stringify({ at, v: ENGINE_VERSION, payload }) },
      update: { value: JSON.stringify({ at, v: ENGINE_VERSION, payload }) },
    }).catch(() => null)
    return { payload, at }
  })
}

function triggerBackgroundRefresh(userId: string, period: string) {
  const run = () => recomputeInsightsCache(userId, period).then(() => undefined, () => undefined)
  try {
    after(run)
  } catch {
    void run()
  }
}

export interface PeriodPattern {
  period: "90d" | "1y"
  insight: MergedInsight<CachedInsight>
}

export interface LoadedPatterns {
  overall: MergedInsight<CachedInsight>[]
  yearSolid: MergedInsight<CachedInsight>[]
  combined: PeriodPattern[]
  overallAt: number | null
  yearAt: number | null
}

function safeJsonParse(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export async function loadPatternsForUser(
  userId: string,
  opts: { includeYear?: boolean; refreshIfStale?: boolean } = {},
): Promise<LoadedPatterns> {
  const { includeYear = true, refreshIfStale = true } = opts
  const [overallRow, yearRow, changeRow] = await Promise.all([
    prisma.userPreference.findUnique({ where: { userId_key: { userId, key: insightsCacheKey("overall") } }, select: { value: true } }).catch(() => null),
    includeYear
      ? prisma.userPreference.findUnique({ where: { userId_key: { userId, key: insightsCacheKey("year") } }, select: { value: true } }).catch(() => null)
      : Promise.resolve(null),
    prisma.userPreference.findUnique({ where: { userId_key: { userId, key: HEALTH_CHANGE_KEY } }, select: { value: true } }).catch(() => null),
  ])

  const byKey = new Map<string, string>()
  if (overallRow?.value) byKey.set(insightsCacheKey("overall"), overallRow.value)
  if (yearRow?.value) byKey.set(insightsCacheKey("year"), yearRow.value)
  if (changeRow?.value) byKey.set(HEALTH_CHANGE_KEY, changeRow.value)
  const synced = parseHealthChange(byKey.get(HEALTH_CHANGE_KEY))
  const now = Date.now()

  const overallRaw = byKey.get(insightsCacheKey("overall"))
  const overallEnv = safeJsonParse(overallRaw)
  const overallState = insightsCacheState(overallEnv, now, ENGINE_VERSION, synced)
  if (refreshIfStale && overallState !== "fresh") {
    triggerBackgroundRefresh(userId, "overall")
  }
  const overallParsed = parseInsightsCache(overallRaw)
  const overall = rankAndMergePatterns(overallParsed.insights)

  let yearSolid: MergedInsight<CachedInsight>[] = []
  let yearAt: number | null = null
  if (includeYear) {
    const yearRaw = byKey.get(insightsCacheKey("year"))
    const yearEnv = safeJsonParse(yearRaw)
    const yearState = insightsCacheState(yearEnv, now, ENGINE_VERSION, synced)
    if (refreshIfStale && yearState !== "fresh") {
      triggerBackgroundRefresh(userId, "year")
    }
    const yearParsed = parseInsightsCache(yearRaw)
    yearAt = yearParsed.at
    const yearMerged = rankAndMergePatterns(yearParsed.insights)
      .filter(i => i.tier === "strong")

    // Deduplicate 1-year Solid patterns that already appear as Solid in 90-day
    // (same id or same cause group), so we add genuinely new long-term signal.
    const solid90Keys = new Set<string>()
    for (const ins of overall) {
      if (ins.tier !== "strong") continue
      const gk = causeGroupKey(ins)
      if (gk) solid90Keys.add(gk)
      if (ins.id) solid90Keys.add(ins.id)
    }
    yearSolid = yearMerged.filter(ins => {
      const gk = causeGroupKey(ins)
      if (gk && solid90Keys.has(gk)) return false
      if (ins.id && solid90Keys.has(ins.id)) return false
      return true
    })
  }

  const shownOverall = overall.filter(i => i.tier !== "noise")
  const combined: PeriodPattern[] = [
    ...shownOverall.filter(i => i.tier === "strong").map(insight => ({ period: "90d" as const, insight })),
    ...yearSolid.map(insight => ({ period: "1y" as const, insight })),
    ...shownOverall.filter(i => i.tier !== "strong").map(insight => ({ period: "90d" as const, insight })),
  ]

  return {
    overall,
    yearSolid,
    combined,
    overallAt: overallParsed.at,
    yearAt,
  }
}

export function formatComputedDate(at: number | null): string {
  if (!at) return "unknown date"
  return new Date(at).toISOString().slice(0, 10)
}
