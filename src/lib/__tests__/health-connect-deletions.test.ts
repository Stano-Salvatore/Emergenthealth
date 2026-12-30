import { describe, it, expect, vi, beforeEach } from "vitest"
import type { NextRequest } from "next/server"

// A Health Connect sync only ever added or replaced values. A day emptied in
// Health Connect, a metric deleted from a day, a night re-recorded without
// stages, or a deleted workout all kept the old value on the server.

const db = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  upserts: [] as { where: { userId_date: { date: Date } }; create: Record<string, unknown>; update: Record<string, unknown> }[],
  workouts: [] as Record<string, unknown>[],
  created: [] as Record<string, unknown>[],
  deleted: [] as string[],
  updated: [] as { id: string; data: Record<string, unknown> }[],
}))

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    healthLog: {
      findMany: async () => db.rows,
      upsert: async (args: (typeof db.upserts)[number]) => { db.upserts.push(args); return { id: "x" } },
    },
    bodyMeasurement: { findMany: async () => [] },
    userPreference: { upsert: async () => ({}), findUnique: async () => null },
    stravaActivity: {
      findMany: async () => db.workouts,
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => { db.deleted.push(...where.id.in); return { count: where.id.in.length } },
      update: async (a: { where: { id: string }; data: Record<string, unknown> }) => { db.updated.push({ id: a.where.id, data: a.data }); return {} },
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => { db.created.push(...data); return { count: data.length } },
    },
  },
}))

import { POST } from "@/app/api/sync/health-connect/route"

const req = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest
const at = (d: string) => new Date(d + "T00:00:00.000Z")
const upsertFor = (d: string) => db.upserts.find(u => u.where.userId_date.date.getTime() === at(d).getTime())
const coverage = { from: "2026-12-01", to: "2026-12-30", failedTypes: [] as string[] }

beforeEach(() => { db.rows = []; db.upserts = []; db.workouts = []; db.created = []; db.deleted = []; db.updated = [] })

describe("Health Connect deletions", () => {
  it("clears stages a re-recorded night no longer has", async () => {
    db.rows = [{ date: at("2026-12-18"), ringAt: null, sleepDuration: 411, deepSleep: 94, remSleep: 134, lightSleep: 169 }]
    await POST(req({ days: [{ date: "2026-12-18", sleepDurationMin: 25, lightSleepMin: 16, steps: 6631 }] }))
    expect(upsertFor("2026-12-18")!.update).toMatchObject({ sleepDuration: 25, deepSleep: null, remSleep: null, lightSleep: 16 })
  })

  it("leaves the ring's stages alone", async () => {
    db.rows = [{ date: at("2026-12-18"), ringAt: new Date(), sleepDuration: 411, deepSleep: 94, remSleep: 134, lightSleep: 169 }]
    await POST(req({ days: [{ date: "2026-12-18", sleepDurationMin: 25, lightSleepMin: 16 }] }))
    const u = upsertFor("2026-12-18")!.update
    expect(u).not.toHaveProperty("deepSleep")
    expect(u).not.toHaveProperty("sleepDuration")
  })

  it("clears a day that Health Connect no longer has", async () => {
    db.rows = [{ date: at("2026-12-20"), ringAt: null, steps: 17828, sleepDuration: 480, deepSleep: 92, restingHR: 56, weight: 75 }]
    await POST(req({ days: [{ date: "2026-12-21", steps: 7839 }], coverage }))
    const u = upsertFor("2026-12-20")?.update
    expect(u).toMatchObject({ steps: null, sleepDuration: null, deepSleep: null, restingHR: null, weight: null })
  })

  it("clears one deleted metric but keeps the rest of the day", async () => {
    db.rows = [{ date: at("2026-12-28"), ringAt: null, steps: 8903, sleepDuration: 411, weight: 74 }]
    await POST(req({ days: [{ date: "2026-12-28", sleepDurationMin: 411, deepSleepMin: 71, weight: 74 }], coverage }))
    const u = upsertFor("2026-12-28")!.update
    expect(u.steps).toBeNull()
    expect(u.sleepDuration).toBe(411)
    expect(u.weight).toBe(74)
  })

  it("does not clear a type the phone could not read", async () => {
    db.rows = [{ date: at("2026-12-28"), ringAt: null, steps: 8903, sleepDuration: 411 }]
    await POST(req({ days: [{ date: "2026-12-28", sleepDurationMin: 411 }], coverage: { ...coverage, failedTypes: ["Steps"] } }))
    expect(upsertFor("2026-12-28")!.update).not.toHaveProperty("steps")
  })

  it("changes nothing about missing days when the app sends no coverage", async () => {
    db.rows = [{ date: at("2026-12-20"), ringAt: null, steps: 17828 }]
    await POST(req({ days: [{ date: "2026-12-21", steps: 7839 }] }))
    expect(upsertFor("2026-12-20")).toBeUndefined()
  })

  it("does not clear a day the ring wrote", async () => {
    db.rows = [{ date: at("2026-12-20"), ringAt: new Date(), steps: 9000, sleepDuration: 430, activityScore: 80 }]
    await POST(req({ days: [{ date: "2026-12-21", steps: 7839 }], coverage }))
    const u = upsertFor("2026-12-20")?.update ?? {}
    expect(u).not.toHaveProperty("steps")
    expect(u).not.toHaveProperty("sleepDuration")
  })
})

describe("Health Connect workouts", () => {
  const hc = (id: string, day: string, start: string, sec: number, type: string, name = type) => ({
    id, stravaId: "hc_" + id, source: "health_connect", day, startDate: new Date(start), elapsedTimeSec: sec, movingTimeSec: sec, type, name,
  })

  it("keeps two overlapping sessions of different kinds", async () => {
    db.workouts = [hc("run", "2026-12-14", "2026-12-14T08:00:00Z", 2400, "Run", "Overlap run")]
    await POST(req({
      days: [{ date: "2026-12-14", steps: 7545 }],
      workouts: [
        { id: "run", type: "Run", title: "Overlap run", start: "2026-12-14T08:00:00Z", end: "2026-12-14T08:40:00Z", day: "2026-12-14" },
        { id: "str", type: "WeightTraining", title: "Overlap strength", start: "2026-12-14T08:20:00Z", end: "2026-12-14T09:00:00Z", day: "2026-12-14" },
      ],
      coverage,
    }))
    expect(db.created.map(c => c.stravaId)).toEqual(["hc_str"])
  })

  it("still treats the same kind at the same time as one workout", async () => {
    db.workouts = [hc("a", "2026-12-14", "2026-12-14T08:00:00Z", 2400, "Run")]
    await POST(req({
      days: [{ date: "2026-12-14", steps: 7545 }],
      workouts: [
        { id: "a", type: "Run", start: "2026-12-14T08:00:00Z", end: "2026-12-14T08:40:00Z", day: "2026-12-14" },
        { id: "b", type: "Run", start: "2026-12-14T08:05:00Z", end: "2026-12-14T08:40:00Z", day: "2026-12-14" },
      ],
      coverage,
    }))
    expect(db.created).toEqual([])
  })

  it("removes a workout deleted in Health Connect and updates a changed one", async () => {
    db.workouts = [
      hc("gone", "2026-12-29", "2026-12-29T08:30:00Z", 2400, "Run"),
      hc("old", "2026-12-20", "2026-12-20T01:00:00Z", 4740, "Walk", "Long walk"),
      hc("keep", "2026-12-05", "2026-12-05T01:00:00Z", 2640, "Run"),
    ]
    await POST(req({
      days: [{ date: "2026-12-05", steps: 11317 }],
      workouts: [{ id: "keep", type: "Run", start: "2026-12-05T01:00:00Z", end: "2026-12-05T01:29:00Z", day: "2026-12-05" }],
      coverage,
    }))
    expect(db.deleted.sort()).toEqual(["gone", "old"])
    expect(db.updated).toEqual([{ id: "keep", data: expect.objectContaining({ elapsedTimeSec: 1740 }) }])
  })

  it("removes nothing when exercise sessions could not be read", async () => {
    db.workouts = [hc("gone", "2026-12-29", "2026-12-29T08:30:00Z", 2400, "Run")]
    await POST(req({ days: [{ date: "2026-12-05", steps: 1 }], workouts: [], coverage: { ...coverage, failedTypes: ["ExerciseSession"] } }))
    expect(db.deleted).toEqual([])
  })
})
