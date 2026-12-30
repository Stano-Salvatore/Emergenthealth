import { NextResponse, after } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { ENGINE_VERSION, PERIOD_DAYS } from "@/lib/correlations"
import { HEALTH_CHANGE_KEY, insightsCacheState, parseHealthChange } from "@/lib/insights-cache"
import { insightsCacheKey, recomputeInsightsCache } from "@/lib/insights-read"

export const maxDuration = 60 // a year-window run is ~100 families × 1000 permutations

export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const userId = session.user.id

  const url = new URL(req.url)
  const period = url.searchParams.get("period") ?? "overall"
  const windowDays = PERIOD_DAYS[period] ?? 90
  const refresh = url.searchParams.get("refresh") === "1"

  if (!refresh) {
    const cached = await prisma.userPreference.findUnique({
      where: { userId_key: { userId, key: insightsCacheKey(period) } },
    }).catch(() => null)
    if (cached) {
      try {
        const parsed = JSON.parse(cached.value)
        const synced = await prisma.userPreference.findUnique({
          where: { userId_key: { userId, key: HEALTH_CHANGE_KEY } },
        }).catch(() => null)
        const state = insightsCacheState(parsed, Date.now(), ENGINE_VERSION, parseHealthChange(synced?.value))
        if (state !== "unusable") {
          if (state === "stale") after(() => recomputeInsightsCache(userId, period, windowDays).then(() => undefined, () => undefined))
          return NextResponse.json({ ...parsed.payload, computedAt: new Date(parsed.at).toISOString(), cached: true })
        }
      } catch { /* recompute */ }
    }
  }

  const { payload, at } = await recomputeInsightsCache(userId, period, windowDays, refresh)
  return NextResponse.json({ ...payload, computedAt: new Date(at).toISOString(), cached: false })
}
