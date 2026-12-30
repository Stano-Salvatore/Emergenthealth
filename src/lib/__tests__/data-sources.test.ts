import { describe, it, expect, vi, beforeEach } from "vitest"
import type { NextRequest } from "next/server"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

const db = vi.hoisted(() => {
  const s = { logs: new Map<string, Any>(), samples: new Map<string, Any>(), choices: new Map<string, string>(), phone: [] as Any[] }
  const k = (d: Date) => d.toISOString().slice(0, 10)
  const inRange = (d: Date, r: Any) => !r || (r.in ? r.in.some((x: Date) => k(x) === k(d)) : !r.gte || d >= r.gte)
  const prisma: Any = {
    healthLog: {
      findMany: async ({ where }: Any) => [...s.logs.values()].filter(r => inRange(r.date, where.date)).map(r => ({ ...r })),
      findUnique: async ({ where }: Any) => s.logs.get(k(where.userId_date.date)) ?? null,
      upsert: async ({ where, create, update }: Any) => {
        const key = k(where.userId_date.date)
        const clean = (o: Any) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
        const row = s.logs.has(key) ? { ...s.logs.get(key), ...clean(update) } : clean(create)
        s.logs.set(key, row)
        return row
      },
    },
    healthSourceSample: {
      findMany: async ({ where }: Any) => [...s.samples.values()].filter(r => inRange(r.date, where.date) && (!where.source || r.source === where.source)),
      deleteMany: async ({ where }: Any) => { for (const o of where.OR) s.samples.delete(k(o.date) + "|" + o.source) },
    },
    healthSourceChoice: {
      findMany: async () => [...s.choices].map(([metric, source]) => ({ metric, source })),
      upsert: async ({ create }: Any) => { s.choices.set(create.metric, create.source) },
      deleteMany: async ({ where }: Any) => { s.choices.delete(where.metric) },
    },
    userPreference: { upsert: async () => ({}), findUnique: async () => ({ value: "UTC" }), deleteMany: async () => ({}) },
    bodyMeasurement: { findMany: async () => [] },
    phoneSleepSegment: { findMany: async () => s.phone },
    $executeRaw: async (_q: Any, _u: string, json: string) => {
      for (const e of JSON.parse(json)) s.samples.set(e.d + "|" + e.s, { date: new Date(e.d + "T00:00:00Z"), source: e.s, values: e.v, recordedAt: new Date(e.t) })
    },
  }
  return { s, prisma }
})
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }))
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1" } }) }))

import { POST as hc } from "@/app/api/sync/health-connect/route"
import { POST as manual } from "@/app/api/sync/health/route"
import { openSourceWrite, setChoice } from "@/lib/data-sources-store"
import { attribute, canChoose, inferEarlier, mergeSample, metricById, resolveMetric, sourceLabel, withoutOura } from "@/lib/data-sources"
import { scopeQuery, scopeSql, replyPrint, type AiScope } from "@/lib/ai-scope-filter"
import { dropGmailMirrors } from "@/lib/day-events"

const DAY = "2026-12-20"
const at = new Date(DAY + "T00:00:00Z")
const req = (b: unknown) => ({ json: async () => b }) as unknown as NextRequest
const row = () => db.s.logs.get(DAY)
const syncHc = (d: object) => hc(req({ days: [{ date: DAY, ...d }] }))
async function syncOura(f: object) {
  const w = await openSourceWrite("u1", [at])
  w.record(at, "oura", f)
  const fields = { ...w.resolve(at, f), ringAt: new Date() }
  await w.flush()
  await db.prisma.healthLog.upsert({ where: { userId_date: { date: at } }, create: { date: at, ...fields }, update: fields })
}
const ring = { steps: 9000, activityScore: 80, sleepDuration: 400, deepSleep: 80, sleepScore: 77, sleepEfficiency: 90, hrv: 50, readinessScore: 70 }

beforeEach(() => { db.s.logs.clear(); db.s.samples.clear(); db.s.choices.clear(); db.s.phone = [] })

describe("resolver", () => {
  const steps = metricById("steps")!
  const sources = { oura: { values: { steps: 9000 }, at: 5 }, hc: { values: { steps: 7000 }, at: 9 } }
  it("automatic keeps the automatic value", () => {
    expect(resolveMetric(steps, { steps: 9000 }, sources)).toEqual({ values: { steps: 9000 }, source: "oura", chosen: false })
  })
  it("a chosen source wins and falls back when it has nothing", () => {
    expect(resolveMetric(steps, { steps: 9000 }, sources, "hc").values.steps).toBe(7000)
    expect(resolveMetric(steps, { steps: 9000 }, sources, "manual")).toMatchObject({ values: { steps: 9000 }, chosen: false })
  })
  it("attributes and infers", () => {
    expect(attribute(steps, { steps: 1 }, sources)).toBe("earlier")
    expect(inferEarlier({ steps: 100, hrv: 40, weight: 70 }, true)).toEqual({ earlier: { steps: 100, weight: 70 }, oura: { hrv: 40 } })
  })
  it("a new night replaces the old one", () => {
    expect(mergeSample({ sleepDuration: 300, deepSleep: 50 }, { sleepDuration: 420, sleepStart: "x" }).deepSleep).toBeNull()
  })
  it("validates and names sources", () => {
    expect(canChoose("steps", "hc:com.ouraring.oura")).toBe(true)
    expect(canChoose("steps", "_auto")).toBe(false)
    expect(canChoose("readinessScore", "hc")).toBe(false)
    expect(sourceLabel("hc:com.sec.android.app.shealth")).toBe("Samsung Health via Health Connect")
  })
})

describe("writers", () => {
  it("automatic behaves as before but remembers the losing source", async () => {
    await syncOura(ring)
    await syncHc({ steps: 7000 })
    expect(row().steps).toBe(9000)
    expect(db.s.samples.get(DAY + "|hc").values.steps).toBe(7000)
  })
  it("switching re-resolves history and switching back restores it", async () => {
    await syncOura(ring)
    await syncHc({ steps: 7000, sleepDurationMin: 450, sleepStart: "2026-12-19T23:00:00Z", sleepEnd: "2026-12-20T06:30:00Z" })
    expect(await setChoice("u1", "steps", "hc")).toBe(1)
    await setChoice("u1", "sleep", "hc")
    expect(row()).toMatchObject({ steps: 7000, sleepDuration: 450, deepSleep: null, sleepScore: null })
    await syncOura({ ...ring, steps: 9500 })
    await syncHc({ steps: 7200 })
    expect(row().steps).toBe(7200)
    await setChoice("u1", "steps", "auto")
    await setChoice("u1", "sleep", "auto")
    expect(row()).toMatchObject({ steps: 9500, sleepDuration: 400, deepSleep: 80, sleepScore: 77, sleepStart: null })
  })
  it("one Health Connect app can be chosen", async () => {
    await syncHc({ steps: 8000, origins: { "com.a": { steps: 8000 }, "com.b": { steps: 6000 } } })
    await setChoice("u1", "steps", "hc:com.b")
    await syncHc({ steps: 8100, origins: { "com.a": { steps: 8100 }, "com.b": { steps: 6100 } } })
    expect(row().steps).toBe(6100)
  })
  it("manual entries respect and can hold the choice", async () => {
    await syncOura(ring)
    await setChoice("u1", "steps", "manual")
    const res = await (await manual(req({ date: DAY, steps: 1234 }))).json()
    expect(res.written).toEqual(["steps"])
    expect(row().steps).toBe(1234)
    await setChoice("u1", "steps", "oura")
    const again = await (await manual(req({ date: DAY, steps: 2000 }))).json()
    expect(again.kept).toEqual(["steps"])
    expect(row().steps).toBe(9000)
  })
  it("the phone estimate is used only when chosen", async () => {
    db.s.phone = [{ start: new Date("2026-12-19T23:00:00Z"), end: new Date("2026-12-20T07:00:00Z") }]
    await syncHc({ steps: 100 })
    expect(row().sleepDuration).toBeUndefined()
    await setChoice("u1", "sleep", "phone")
    expect(row().sleepDuration).toBe(480)
  })
  it("rows from before tracking can still be attributed to Oura", async () => {
    db.s.logs.set(DAY, { date: at, ...ring, ringAt: new Date() })
    await syncHc({ steps: 7000 })
    await setChoice("u1", "steps", "hc")
    await setChoice("u1", "steps", "oura")
    expect(row().steps).toBe(9000)
  })
})

describe("keeping Oura out of AI", () => {
  const scope: AiScope = {
    userId: "u1", since: new Date(0), choices: {}, cleanReplies: new Set([replyPrint("clean")]),
    sources: async () => new Map([[DAY, { hc: { values: { steps: 7000 }, at: 1 } }]]),
  }
  const full = { id: "1", userId: "u1", date: at, ...ring, someFutureColumn: 3, ringAt: new Date() }
  it("drops every unproven column", () => {
    expect(withoutOura(full, {})).toMatchObject({ steps: null, hrv: null, someFutureColumn: null, ringAt: null })
  })
  it("substitutes other sources and re-applies filters", async () => {
    const q = async () => [full]
    expect(await scopeQuery(scope, "HealthLog", "findMany", { where: { userId: "u1" }, select: { steps: true, hrv: true } }, q)).toEqual([{ steps: 7000, hrv: null }])
    expect(await scopeQuery(scope, "HealthLog", "findFirst", { where: { userId: "u1", sleepDuration: { not: null } } }, q)).toBeNull()
  })
  it("hides derived caches, Oura tags and old replies", async () => {
    const q = vi.fn(async () => [{ role: "assistant", content: "clean" }, { role: "assistant", content: "nudge" }])
    expect(await scopeQuery(scope, "UserPreference", "findUnique", { where: { userId_key: { key: "insights_cache:overall" } } }, q)).toBeNull()
    expect(await scopeQuery(scope, "ChatMessage", "findMany", { where: {} }, q)).toHaveLength(1)
    expect(scopeSql('SELECT 1 FROM "OuraTag" WHERE')).toContain("'manual_'")
  })
})

describe("Gmail stays mirrored by the phone", () => {
  const g = { id: "g", title: "Stay at Erika", start: "2026-12-03", end: "2026-12-05", isAllDay: true, description: "use the official Google Calendar app. https://g.co/calendar" }
  const d = { id: "d", title: "Stay at Erika", start: "2026-12-03T14:30:00.000Z", end: "2026-12-04T06:05:00.000Z", isAllDay: false }
  it("drops the timed copy only", () => {
    expect(dropGmailMirrors([g], [d])).toEqual([])
    expect(dropGmailMirrors([{ ...g, description: null }], [d])).toEqual([d])
    expect(dropGmailMirrors([g], [{ ...d, start: "2026-12-10T10:00:00Z", end: "2026-12-10T11:00:00Z" }])).toHaveLength(1)
  })
})
