import { describe, it, expect } from "vitest"
import { mergeBodyHistory, isWeightOnlyRow } from "../body-history"

const empty = {
  waistCm: null, hipsCm: null, chestCm: null, neckCm: null,
  bodyFatPct: null, musclePct: null, bmi: null, notes: null, source: "manual",
}

describe("mergeBodyHistory", () => {
  it("keeps a Body-page weigh-in when HealthLog has none", () => {
    const rows = mergeBodyHistory(
      [{ id: "m1", date: "2026-09-20", weightKg: 47.0, ...empty }],
      [],
      160,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].weightKg).toBe(47.0)
    expect(rows[0].bmi).toBe(18.4)
  })

  it("adds a HealthLog-only weigh-in as a weight row", () => {
    const rows = mergeBodyHistory([], [{ date: "2026-09-21", kg: 78.4 }], 175)
    expect(rows).toHaveLength(1)
    expect(rows[0].weightKg).toBe(78.4)
    expect(isWeightOnlyRow(rows[0].id)).toBe(true)
    expect(rows[0].bmi).toBe(25.6)
  })

  it("fills a measurement day that has tape numbers but no weight", () => {
    const rows = mergeBodyHistory(
      [{ id: "m1", date: "2026-09-20", weightKg: null, ...empty, waistCm: 72 }],
      [{ date: "2026-09-20", kg: 47.0 }],
      null,
    )
    expect(rows[0].weightKg).toBe(47.0)
    expect(rows[0].waistCm).toBe(72)
    expect(isWeightOnlyRow(rows[0].id)).toBe(false)
  })

  it("does not overwrite a BodyMeasurement weight with the series", () => {
    const rows = mergeBodyHistory(
      [{ id: "m1", date: "2026-09-20", weightKg: 47.0, ...empty }],
      [{ date: "2026-09-20", kg: 78.4 }],
      null,
    )
    expect(rows[0].weightKg).toBe(47.0)
  })
})
