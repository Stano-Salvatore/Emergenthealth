// What the Data sources card shows.

import { prisma } from "@/lib/prisma"
import { loadSyncOverview } from "@/lib/sync-status-load"
import { isOverdue, SYNC_OVERDUE_HOURS } from "@/lib/sync-status"
import { dayKey, loadChoices, loadSamples, loadSideSources, sourcesFor, type SourceRow } from "@/lib/data-sources-store"
import {
  METRICS, autoValues, canChoose, familyOf, formatMetric, resolveMetric, sourceLabel, toValues,
  type DataSourcesView, type FreshnessRow, type MetricRow, type SourceOption,
} from "@/lib/data-sources"

const opt = (source: string, value: string | null = null, date: string | null = null): SourceOption =>
  ({ source, label: sourceLabel(source), value, date })

export async function loadDataSources(userId: string): Promise<DataSourcesView> {
  const [choices, samples, side, rows, sync, settings, apple] = await Promise.all([
    loadChoices(userId),
    loadSamples(userId, undefined),
    loadSideSources(userId, new Date(0)),
    prisma.healthLog.findMany({ where: { userId }, orderBy: { date: "desc" } }) as unknown as Promise<SourceRow[]>,
    loadSyncOverview(userId),
    prisma.healthSourceSettings.findUnique({ where: { userId } }),
    prisma.appleHealthKey.findUnique({ where: { userId }, select: { lastUsedAt: true } }).catch(() => null),
  ])
  const byDay = new Map(rows.map(r => [dayKey(r.date), r]))
  const days = [...new Set([...byDay.keys(), ...samples.keys(), ...side.keys()])].sort().reverse().map(k => {
    const row = byDay.get(k)
    const s = samples.get(k) ?? {}
    const current = toValues(row)
    return { k, current, auto: autoValues(current, s), sources: sourcesFor(row, s, side.get(k)) }
  })

  const oura = sync.sources.find(s => s.id === "oura")
  const hc = sync.sources.find(s => s.id === "health-connect")
  const hasOura = !!oura?.connected || days.some(d => d.sources.oura)

  const metrics: MetricRow[] = []
  for (const m of METRICS) {
    const choice = choices[m.id] ?? "auto"
    const latest = new Map<string, SourceOption>()
    let current: SourceOption | null = null
    for (const d of days) {
      for (const [s, sample] of Object.entries(d.sources)) {
        const v = sample.values[m.primary]
        if (v != null && !latest.has(s) && canChoose(m.id, s)) latest.set(s, opt(s, formatMetric(m, v), d.k))
      }
      if (current) continue
      // The Body page's weigh-in is what the app shows on a day with both.
      const body = m.id === "weight" && choice === "auto" ? side.get(d.k)?.manual?.values.weight : null
      const v = body ?? d.current[m.primary]
      if (v == null) continue
      const source = body != null ? "manual" : resolveMetric(m, d.auto, d.sources, choice).source ?? "earlier"
      current = opt(source, formatMetric(m, v), d.k)
    }
    const offered = new Set<string>()
    for (const s of m.sources) {
      if (latest.has(s) || (s === "oura" && oura?.connected) || (s === "hc" && hc?.connected) || (s === "apple" && apple)) offered.add(s)
    }
    for (const s of latest.keys()) if (familyOf(s) === "hc") offered.add(s)
    if (choice !== "auto") offered.add(choice)
    if (!current && !latest.size && choice === "auto") continue
    metrics.push({ id: m.id, label: m.label, choice, current, options: [...offered].map(s => latest.get(s) ?? opt(s)) })
  }

  const freshness: FreshnessRow[] = []
  const now = Date.now()
  if (oura?.connected) {
    const run = oura.run
    const newestRing = rows.find(r => r.ringAt)?.ringAt?.toISOString() ?? null
    const at = run?.at ?? newestRing
    freshness.push({
      id: "oura", label: "Oura", at,
      state: !at ? "never" : run && !run.ok ? "failed" : isOverdue(run ?? { at, ok: true }, "server", now) ? "stale" : "ok",
      note: run && !run.ok ? (run.error ?? "The last sync failed") : null,
    })
  }
  const device = (id: string, label: string, at: string | null, note: string) => {
    const old = at != null && now - Date.parse(at) > SYNC_OVERDUE_HOURS * 3_600_000
    freshness.push({ id, label, at, state: !at ? "never" : old ? "stale" : "ok", note: old ? note : null })
  }
  if (hc?.connected) device("hc", "Health Connect", hc.run?.at ?? null, "Open the app on your phone to refresh")
  if (apple) device("apple", "Apple Health", apple.lastUsedAt?.toISOString() ?? null, "Run the Apple Health shortcut to refresh")

  return { metrics, freshness, hasOura, excludeOuraFromAi: settings?.excludeOuraFromAi ?? false }
}

export async function setExcludeOura(userId: string, on: boolean) {
  const prev = await prisma.healthSourceSettings.findUnique({ where: { userId } })
  if ((prev?.excludeOuraFromAi ?? false) === on) return
  const data = { excludeOuraFromAi: on, excludeOuraSince: on ? new Date() : null }
  await prisma.healthSourceSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data })
}
