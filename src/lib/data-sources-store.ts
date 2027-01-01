// The database half of lib/data-sources.
//
// HealthLog stays the one resolved row every screen reads. Writers call
// openSourceWrite before writing: it keeps each source's own values and, only
// for metrics the user chose a source for, adjusts what reaches HealthLog.
// With no choices made, writers write exactly what they wrote before.

import { prisma } from "@/lib/prisma"
import { phoneNights } from "@/lib/phone-sleep"
import { getUserTimezone, userToday } from "@/lib/user-timezone"
import { addDaysISO } from "@/lib/local-date"
import { BULK_SYNC_DAYS, isNewHealthData } from "@/lib/insights-cache"
import { markHealthDataChanged } from "@/lib/insights-invalidate"
import { withPhoneNightIfRingPartial } from "@/lib/sleep-fallback"
import { withPhoneStepsIfRingPartial } from "@/lib/steps-fallback"
import {
  AUTO, BEFORE, METRICS, applyChoices, autoValues, chosenWins, daySources,
  diffValues, mergeSample, metricById, toColumns, toValues,
  type Choices, type DaySources, type SourceValues,
} from "@/lib/data-sources"

export const dayKey = (d: Date) => d.toISOString().slice(0, 10)
export const dayDate = (k: string) => new Date(k + "T00:00:00.000Z")

export type SourceRow = Record<string, unknown> & { date: Date; ringAt?: Date | null }

/** False where the tables are absent, as in tests that stub the client. */
function available(): boolean {
  try { return typeof prisma.healthSourceSample?.findMany === "function" } catch { return false }
}

export async function loadChoices(userId: string): Promise<Choices> {
  if (!available()) return {}
  try {
    const rows = await prisma.healthSourceChoice.findMany({ where: { userId }, select: { metric: true, source: true } })
    return Object.fromEntries(rows.filter(r => metricById(r.metric)).map(r => [r.metric, r.source]))
  } catch { return {} }
}

export async function loadSamples(userId: string, range: { in?: Date[]; gte?: Date } | undefined): Promise<Map<string, DaySources>> {
  const out = new Map<string, DaySources>()
  if (!available()) return out
  const rows = await prisma.healthSourceSample.findMany({
    where: { userId, ...(range ? { date: range } : {}) },
    select: { date: true, source: true, values: true, recordedAt: true },
  })
  for (const r of rows) {
    const k = dayKey(r.date)
    const day = out.get(k) ?? {}
    day[r.source] = { values: (r.values ?? {}) as SourceValues, at: r.recordedAt.getTime() || 1 }
    out.set(k, day)
  }
  return out
}

/** Sources that live in their own tables: the phone's nights and Body-page weigh-ins. */
export async function loadSideSources(userId: string, since: Date, until = new Date(Date.now() + 2 * 86_400_000)): Promise<Map<string, DaySources>> {
  const out = new Map<string, DaySources>()
  const [tz, body] = await Promise.all([
    getUserTimezone(userId),
    prisma.bodyMeasurement.findMany({ where: { userId, date: { gte: since } }, select: { date: true, weightKg: true, source: true } }).catch(() => []),
  ])
  const nights = await phoneNights(userId, since, until, tz)
  for (const n of nights) {
    out.set(n.day, { phone: { values: { sleepDuration: n.minutes, sleepStart: n.start.toISOString(), sleepEnd: n.end.toISOString() }, at: 1 } })
  }
  for (const b of body) {
    if (b.weightKg == null || (b.source && b.source !== "manual")) continue
    const k = dayKey(b.date)
    out.set(k, { ...out.get(k), manual: { values: { weight: b.weightKg }, at: 1 } })
  }
  return out
}

export function sourcesFor(row: SourceRow | null | undefined, samples: DaySources = {}, side: DaySources = {}): DaySources {
  const out = daySources(samples, toValues(row), row?.ringAt != null)
  for (const [s, extra] of Object.entries(side)) {
    const have = out[s]
    out[s] = have ? { values: { ...extra.values, ...have.values }, at: have.at } : extra
  }
  return out
}

type Pending = { day: string; source: string; values: SourceValues | null; at: number }

async function savePending(userId: string, pending: Pending[]) {
  const ups = pending.filter(p => p.values)
  const dels = pending.filter(p => !p.values)
  for (let i = 0; i < ups.length; i += 500) {
    const json = JSON.stringify(ups.slice(i, i + 500).map(p => ({ d: p.day, s: p.source, v: p.values, t: new Date(p.at).toISOString() })))
    await prisma.$executeRaw`
      INSERT INTO "HealthSourceSample" ("userId", "date", "source", "values", "recordedAt")
      SELECT ${userId}, (e->>'d')::date, e->>'s', e->'v', (e->>'t')::timestamptz AT TIME ZONE 'UTC'
      FROM jsonb_array_elements(${json}::jsonb) e
      ON CONFLICT ("userId", "date", "source") DO UPDATE SET "values" = EXCLUDED."values", "recordedAt" = EXCLUDED."recordedAt"`
  }
  for (let i = 0; i < dels.length; i += 500) {
    await prisma.healthSourceSample.deleteMany({
      where: { userId, OR: dels.slice(i, i + 500).map(p => ({ date: dayDate(p.day), source: p.source })) },
    })
  }
}

const same = (a: SourceValues | undefined, b: SourceValues) => {
  if (!a) return false
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every(k => k in b && a[k] === b[k])
}

class Batch {
  private pending = new Map<string, Pending>()
  constructor(
    readonly choices: Choices,
    readonly rows: Map<string, SourceRow>,
    readonly samples: Map<string, DaySources>,
    readonly side: Map<string, DaySources>,
  ) {}

  day(k: string): DaySources {
    let d = this.samples.get(k)
    if (!d) { d = {}; this.samples.set(k, d) }
    return d
  }

  put(k: string, source: string, values: SourceValues | null) {
    const d = this.day(k)
    if (values && same(d[source]?.values, values)) return
    if (!values && !d[source]) return
    const at = Date.now()
    if (values) d[source] = { values, at }
    else delete d[source]
    this.pending.set(k + "|" + source, { day: k, source, values, at })
  }

  auto(k: string): SourceValues { return autoValues(toValues(this.rows.get(k)), this.day(k)) }

  /** Remember the row as it was before any source was tracked for it. */
  remember(k: string) {
    if (this.day(k)[BEFORE]) return
    const values = this.auto(k)
    this.put(k, BEFORE, this.rows.get(k)?.ringAt != null ? { ...values, ring: 1 } : values)
  }

  /** A source's values exactly as read now; columns missing from it are gone. */
  replace(k: string, source: string, incoming: object) {
    const values = toValues(incoming, true)
    if (!Object.keys(values).length) { this.put(k, source, null); return }
    this.remember(k)
    this.put(k, source, values)
  }

  record(k: string, source: string, incoming: object) {
    const values = toValues(incoming, true)
    if (!Object.keys(values).length) return
    this.remember(k)
    this.put(k, source, mergeSample(this.day(k)[source]?.values ?? {}, values))
  }

  /** Re-resolve a day from its automatic values; returns the columns to write. */
  settle(k: string, auto: SourceValues, written: SourceValues): SourceValues {
    const d = this.day(k)
    const row = this.rows.get(k)
    const { snapshot, columns } = applyChoices(auto, sourcesFor(row, d, this.side.get(k)), this.choices)
    const touched = new Set([...Object.keys(d[AUTO]?.values ?? {}), ...Object.keys(columns)])
    const target: SourceValues = {}
    for (const c of touched) target[c] = c in columns ? columns[c] : (auto[c] ?? null)
    this.put(k, AUTO, Object.keys(snapshot).length ? snapshot : null)
    // Anything the writer is about to change in a touched column is restated.
    const out = diffValues(target, toValues(row))
    for (const c of touched) if (c in written) out[c] = target[c]
    return out
  }

  flush(userId: string) { return savePending(userId, [...this.pending.values()]) }
}

async function openBatch(userId: string, days: string[] | null, choices: Choices): Promise<Batch> {
  const range = days ? { in: days.map(dayDate) } : undefined
  const [rows, samples] = await Promise.all([
    prisma.healthLog.findMany({ where: { userId, ...(range ? { date: range } : {}) } }) as unknown as Promise<SourceRow[]>,
    loadSamples(userId, range),
  ])
  // The phone's own sleep estimate is also a stand-in for a ring night that stopped early.
  const needsSide = true
  const first = days ? [...days].sort()[0] : "2000-01-02"
  const side = needsSide && first ? await loadSideSources(userId, new Date(dayDate(first).getTime() - 86_400_000)) : new Map<string, DaySources>()
  return new Batch(choices, new Map(rows.map(r => [dayKey(r.date), r])), samples, side)
}

export interface SourceWrite {
  /** The row as the automatic rule should see it. */
  existing<T extends object | null | undefined>(date: Date, row: T): T
  /** Keep one source's own values for the day. */
  record(date: Date, source: string, incoming: object): void
  /**
   * Replace one source's values for the day with what was just read. Unlike
   * record(), a column the source no longer has is dropped, not kept.
   */
  replace(date: Date, source: string, incoming: object | null): void
  /** The Health Connect apps that have a sample for the day. */
  origins(date: Date): string[]
  /** Adjust what a writer's automatic rule allowed. */
  resolve<T extends object>(date: Date, allowed: T): T
  /** True when a chosen source holds this column on that day. */
  held(date: Date, column: string): boolean
  /** The source the user chose for a metric, if any. */
  chosen(metric: string): string | undefined
  flush(): Promise<void>
}

const NOOP: SourceWrite = {
  existing: (_d, row) => row,
  record: () => {},
  replace: () => {},
  origins: () => [],
  resolve: (_d, allowed) => allowed,
  held: () => false,
  chosen: () => undefined,
  flush: async () => {},
}

export async function openSourceWrite(userId: string, dates: Date[]): Promise<SourceWrite> {
  if (!available() || dates.length === 0) return NOOP
  const choices = await loadChoices(userId)
  const active = Object.keys(choices).length > 0
  let batch: Batch
  try {
    batch = await openBatch(userId, [...new Set(dates.map(dayKey))], choices)
  } catch (e) {
    // Without choices this is bookkeeping and must not fail a sync. With them,
    // writing blind would overwrite the source the user picked.
    if (active) throw e
    console.error("[data-sources] could not open:", e)
    return NOOP
  }
  const changed = new Set<string>()
  const added = new Set<string>()
  // Yesterday in UTC may still be today somewhere, so only older days are surely over.
  const over = dayKey(new Date(Date.now() - 86_400_000))
  return {
    existing(date, row) {
      const snap = batch.samples.get(dayKey(date))?.[AUTO]?.values
      return row && snap ? { ...row, ...toColumns(snap) } : row
    },
    record(date, source, incoming) { batch.record(dayKey(date), source, incoming) },
    replace(date, source, incoming) {
      const k = dayKey(date)
      if (incoming) batch.replace(k, source, incoming)
      else batch.put(k, source, null)
    },
    origins(date) { return Object.keys(batch.samples.get(dayKey(date)) ?? {}).filter(s => s.startsWith("hc:")) },
    resolve(date, allowed) {
      const k = dayKey(date)
      const before = batch.auto(k)
      if (isNewHealthData(before, toValues(allowed), k < over)) {
        changed.add(k)
        if (!Object.keys(before).length) added.add(k)
      }
      const partial = <U extends object>(w: U) =>
        withPhoneStepsIfRingPartial(
          withPhoneNightIfRingPartial(w, sourcesFor(batch.rows.get(k), batch.day(k), batch.side.get(k)), choices.sleep),
          sourcesFor(batch.rows.get(k), batch.day(k), batch.side.get(k)),
          choices.steps,
          k < over,
        )
      if (!active && !batch.samples.get(k)?.[AUTO]) return partial(allowed)
      const written = toValues(allowed, true)
      const auto = { ...batch.auto(k) }
      for (const [c, v] of Object.entries(written)) { if (v === null) delete auto[c]; else auto[c] = v }
      return partial({ ...allowed, ...toColumns(batch.settle(k, auto, written)) })
    },
    held(date, column) { return column in (batch.samples.get(dayKey(date))?.[AUTO]?.values ?? {}) },
    chosen: metric => choices[metric],
    async flush() {
      try { await batch.flush(userId) } catch (e) {
        if (active) throw e
        console.error("[data-sources] could not save:", e)
      }
      if (changed.size) await markHealthDataChanged(userId, added.size >= BULK_SYNC_DAYS)
    },
  }
}



/** One manual weigh-in: returns the weight HealthLog should hold. */
export async function resolveManualWeight(userId: string, date: Date, weight: number): Promise<number> {
  const w = await openSourceWrite(userId, [date])
  w.record(date, "manual", { weight })
  const out = w.resolve(date, { weight })
  await w.flush()
  return out.weight ?? weight
}

/** Forget a deleted weigh-in so a later re-resolve cannot bring it back. */
export async function forgetWeight(userId: string, date: Date): Promise<void> {
  if (!available()) return
  try {
    const k = dayKey(date)
    const batch = await openBatch(userId, [k], {})
    for (const [s, sample] of Object.entries(batch.day(k))) {
      if (!("weight" in sample.values)) continue
      const next = { ...sample.values }
      delete next.weight
      batch.put(k, s, s === AUTO && !Object.keys(next).length ? null : next)
    }
    await batch.flush(userId)
  } catch (e) { console.error("[data-sources] could not forget weight:", e) }
}

/** Re-resolve stored history under the current choices. Returns days changed. */
export async function reresolve(userId: string, since?: Date): Promise<number> {
  if (!available()) return 0
  const choices = await loadChoices(userId)
  let days: string[] | null = null
  if (since) {
    days = []
    for (let t = since.getTime(); t < Date.now() + 2 * 86_400_000; t += 86_400_000) days.push(dayKey(new Date(t)))
  }
  const batch = await openBatch(userId, days, choices)
  const keys = new Set([...batch.rows.keys(), ...batch.side.keys()].filter(k => !days || days.includes(k)))
  const writes: (() => Promise<unknown>)[] = []
  for (const k of keys) {
    const row = batch.rows.get(k)
    const d = batch.day(k)
    if (!d[AUTO]) {
      const sources = sourcesFor(row, d, batch.side.get(k))
      if (!METRICS.some(m => chosenWins(m, sources, choices[m.id]))) continue
    }
    batch.remember(k)
    const settled = batch.settle(k, batch.auto(k), {})
    const dayOver = k < dayKey(new Date(Date.now() - 86_400_000))
    const fixed = withPhoneStepsIfRingPartial(
      withPhoneNightIfRingPartial(settled, sourcesFor(row, d, batch.side.get(k)), choices.sleep),
      sourcesFor(row, d, batch.side.get(k)),
      choices.steps,
      dayOver,
    )
    const cols = toColumns(fixed)
    // settle() returns only what changed. A partial ring day whose stored
    // steps are already the ring count would otherwise be left alone.
    if (typeof fixed.steps === "number" && row && row.steps !== fixed.steps) cols.steps = fixed.steps
    if (!Object.keys(cols).length) continue
    const date = dayDate(k)
    writes.push(() => prisma.healthLog.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date, ...cols },
      update: cols,
    }))
  }
  // Snapshots first: losing them after overwriting a row would lose the old value.
  await batch.flush(userId)
  for (let i = 0; i < writes.length; i += 10) await Promise.all(writes.slice(i, i + 10).map(w => w()))
  return writes.length
}

export async function setChoice(userId: string, metric: string, source: string): Promise<number> {
  if (source === "auto") await prisma.healthSourceChoice.deleteMany({ where: { userId, metric } })
  else await prisma.healthSourceChoice.upsert({
    where: { userId_metric: { userId, metric } },
    create: { userId, metric, source },
    update: { source },
  })
  const changed = await reresolve(userId)
  // Today's brief described the old numbers.
  if (changed) {
    await prisma.userPreference.deleteMany({ where: { userId, key: { startsWith: "daily_briefing_v2_" } } }).catch(() => null)
    await markHealthDataChanged(userId, true)
  }
  return changed
}

/** After new phone nights arrive. Only matters if the phone was chosen. */
export async function afterPhoneNights(userId: string): Promise<void> {
  try {
    if ((await loadChoices(userId)).sleep !== "phone") return
    await reresolve(userId, dayDate(addDaysISO(await userToday(userId), -14)))
  } catch (e) { console.error("[data-sources] phone nights:", e) }
}

/** Days on which the chosen weight source won, so HealthLog outranks the Body page there. */
export async function chosenWeightDays(userId: string, since: Date): Promise<Set<string>> {
  const out = new Set<string>()
  if (!available()) return out
  try {
    const choice = (await loadChoices(userId)).weight
    if (!choice || choice === "manual") return out
    const rows = await prisma.healthSourceSample.findMany({ where: { userId, source: AUTO, date: { gte: since } }, select: { date: true, values: true } })
    for (const r of rows) if ("weight" in ((r.values ?? {}) as SourceValues)) out.add(dayKey(r.date))
  } catch { /* the automatic order stands */ }
  return out
}
