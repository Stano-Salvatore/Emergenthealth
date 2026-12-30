import { describe, it, expect, vi } from "vitest"

// Overnight breathing as a Patterns outcome: blood oxygen, breathing rate and
// rough breathing nights, compared against the day before (or the night itself
// for bedtime, sleeping away and late phone use).

const { healthLogs, alcoholLogs, waterLogs, DAYS } = vi.hoisted(() => {
  const DAYS = 120
  const dates: string[] = []
  {
    const now = new Date()
    for (let i = DAYS; i >= 1; i--) dates.push(new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10))
  }
  const at = (ds: string) => new Date(ds + "T12:00:00.000Z")

  // Irregular drinking days, so the block permutation test is not fooled by a rhythm.
  const DRINK = "010010000100100001001000010010000100010010000100100001001000100101001000010010010000100100010010000100010010000100100001001000"
  const drank = (i: number) => DRINK[i % DRINK.length] === "1"
  // Rough nights: mostly the night after a drink, plus a few scattered ones.
  const roughNight = (i: number) => (i > 0 && drank(i - 1) && i % 7 !== 3) || i === 20 || i === 55 || i === 90

  const healthLogs = dates.map((ds, i) => ({
    date: at(ds),
    sleepScore: 75,
    sleepDuration: 440,
    readinessScore: 75,
    restingHR: 55,
    lowestHR: 50,
    daytimeHR: 70,
    stressHigh: 30,
    hrv: 50,
    breathingDisturbance: null,
    steps: 7000,
    activityScore: 70,
    deepSleep: 80,
    remSleep: 90,
    sleepLatency: 10,
    sleepEfficiency: 90,
    sleepStart: new Date(ds + "T00:30:00.000Z"),
    restlessPeriods: 3,
    spo2: roughNight(i) ? 92.5 : 96.8,
    breathingRate: roughNight(i) ? 17.2 : 14.6,
  }))

  // A drink is logged on drinking days; every day logs water so the diary is open.
  const alcoholLogs = dates.filter((_, i) => drank(i)).map(ds => ({
    loggedAt: new Date(ds + "T19:00:00.000Z"), type: "beer", amountMl: 500, note: null,
  }))
  const waterLogs = dates.map(ds => ({
    loggedAt: new Date(ds + "T12:00:00.000Z"), type: "water", amountMl: 300, note: null,
  }))

  return { healthLogs, alcoholLogs, waterLogs, DAYS }
})

vi.mock("@/lib/prisma", () => ({
  prisma: {
    healthLog: { findMany: vi.fn().mockResolvedValue(healthLogs) },
    bodyMeasurement: { findMany: vi.fn().mockResolvedValue([]) },
    bodyMeasurementLog: { findMany: vi.fn().mockResolvedValue([]) },
    foodLog: { findMany: vi.fn().mockResolvedValue([]) },
    stravaActivity: { findMany: vi.fn().mockResolvedValue([]) },
    intakeLog: {
      findMany: vi.fn((args: { where?: { type?: unknown } }) => {
        const list = (args?.where?.type as { in?: unknown } | undefined)?.in
        const alcohol = Array.isArray(list) && list.includes("beer") && !list.includes("water")
        return Promise.resolve(alcohol ? alcoholLogs : waterLogs)
      }),
    },
    habitCompletion: { findMany: vi.fn().mockResolvedValue([]) },
    weatherLog: { findMany: vi.fn().mockResolvedValue([]) },
    screenTimeLog: { findMany: vi.fn().mockResolvedValue([]) },
    deviceCalendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
    caffeineLog: { findMany: vi.fn().mockResolvedValue([]) },
    ouraTag: { findMany: vi.fn().mockResolvedValue([]) },
    moodLog: { findMany: vi.fn().mockResolvedValue([]) },
    symptomLog: { findMany: vi.fn().mockResolvedValue([]) },
    focusSession: { findMany: vi.fn().mockResolvedValue([]) },
    activitySpan: { findMany: vi.fn().mockResolvedValue([]) },
    rescuetimeLog: { findMany: vi.fn().mockResolvedValue([]) },
    bloodPressureLog: { findMany: vi.fn().mockResolvedValue([]) },
    userPreference: { findUnique: vi.fn().mockResolvedValue({ value: "UTC" }) },
    $queryRaw: vi.fn(() => Promise.resolve([])),
  },
}))

import { computeCorrelations } from "@/lib/correlations"
import { causeGroupKey } from "@/lib/pattern-ranking"
import { bpTrendSentence } from "@/lib/bp-trend"

describe("overnight breathing in Patterns", () => {
  it("links drinking to the next night's breathing", async () => {
    const { insights } = await computeCorrelations("user_breath", DAYS)
    const rate = insights.find(i => i.id === "breath_alcohol_rate")
    const spo2 = insights.find(i => i.id === "breath_alcohol_spo2")
    const rough = insights.find(i => i.id === "breath_alcohol_rough")
    expect(rate).toBeDefined()
    expect(spo2).toBeDefined()
    expect(rough).toBeDefined()
    // The night after a drink breathes faster and carries less oxygen.
    expect(rate!.highGroupAvg).toBeGreaterThan(rate!.lowGroupAvg)
    expect(spo2!.highGroupAvg).toBeLessThan(spo2!.lowGroupAvg)
    expect(rate!.delta).toBeLessThan(0)
    expect(spo2!.delta).toBeLessThan(0)
    // Rough nights are more common after a drink, and the card says so in plain words.
    expect(rough!.highGroupAvg).toBeGreaterThan(rough!.lowGroupAvg)
    expect(rough!.finding).toMatch(/rough breathing nights/)
    expect(rough!.pValue).toBeLessThan(0.05)
    for (const c of [rate!, spo2!, rough!]) {
      expect(c.category).toBe("recovery")
      expect(c.emoji).toBe("")
    }
  })

  it("groups breathing cards under the card for the same cause", () => {
    expect(causeGroupKey({ id: "breath_alcohol_rate" })).toBe("sleep_panel:alcohol")
    expect(causeGroupKey({ id: "breath_bedtime_spo2" })).toBe("sleep_panel:bedtime")
    expect(causeGroupKey({ id: "breath_slept_away_rough" })).toBe("slept_away:sleep")
    expect(causeGroupKey({ id: "breath_stress_rate" })).toBe("breath:stress")
    expect(causeGroupKey({ id: "breath_stress_rough" })).toBe("breath:stress")
  })
})

describe("blood pressure trend wording", () => {
  it("shows 0, not −0, for a tiny negative change", () => {
    const s = bpTrendSentence({
      trend: "stable", systolicChange: -0.3, diastolicChange: 0.2,
    } as never)
    expect(s).toContain("0 / 0 mmHg")
    expect(s).not.toContain("−0")
  })
})
