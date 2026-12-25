import { describe, it, expect } from "vitest"
import { craftedRings, ringMode, baselineTickPos } from "@/lib/crafted-rings"

const goals = { sleepH: 7.5, steps: 8000 }

describe("Crafted rings follow the source the person actually has", () => {
  it("uses Sleep / Readiness / Activity when wearable scores exist", () => {
    const rings = craftedRings({
      sleepScore: 73, sleepDurationMin: 420, readinessScore: 77, activityScore: 79,
      steps: 5668, activeMinutes: 47, hrv: 86, ouraConnected: true,
    }, goals)
    expect(ringMode({
      sleepScore: 73, sleepDurationMin: 420, readinessScore: 77, activityScore: 79,
      steps: 5668, activeMinutes: 47, hrv: 86,
    })).toBe("wearable")
    expect(rings.map(r => r.label)).toEqual(["Sleep", "Readiness", "Activity"])
    expect(rings[0].score).toBe(73)
  })

  it("never shows blank Oura rings for a phone-only account", () => {
    const rings = craftedRings({
      sleepScore: null, sleepDurationMin: 390, readinessScore: null, activityScore: null,
      steps: 4960, activeMinutes: 42, hrv: null,
    }, goals)
    expect(rings.map(r => r.label)).toEqual(["Sleep", "Steps", "Active min"])
    expect(rings.every(r => r.score != null)).toBe(true)
  })

  it("places a baseline tick near the centre when the reading matches usual", () => {
    expect(baselineTickPos(54, 54, 0)).toBe(50)
    expect(baselineTickPos(null, 54, null)).toBe(50)
  })
})
