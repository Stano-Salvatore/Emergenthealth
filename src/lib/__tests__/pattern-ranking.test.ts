import { describe, it, expect } from "vitest"
import { assignTiers, type InsightResult } from "@/lib/correlations"
import { rankPatterns, rankAndMergePatterns } from "@/lib/pattern-ranking"
import { insightForModel } from "@/lib/insights-cache"

function makeInsight(overrides: Partial<InsightResult>): InsightResult {
  return {
    id: "test_id",
    category: "sleep",
    emoji: "🌙",
    title: "Test & Sleep",
    finding: "Test finding",
    delta: 10,
    highGroupLabel: "high",
    lowGroupLabel: "low",
    highGroupAvg: 75,
    lowGroupAvg: 68,
    highGroupN: 15,
    lowGroupN: 15,
    confident: true,
    pValue: 0.05,
    tier: "noise",
    ...overrides,
  }
}

describe("assignTiers (BH false-discovery fix)", () => {
  it("never labels a pattern Solid when its own p > 0.05, even in a tiny 4-test pool", () => {
    const insights = [
      makeInsight({ id: "a", pValue: 0.002 }),
      makeInsight({ id: "b", pValue: 0.015 }),
      makeInsight({ id: "c", pValue: 0.045 }),
      makeInsight({ id: "workout_hrv", pValue: 0.089 }),
    ]
    assignTiers(insights)
    const byId = new Map(insights.map(i => [i.id, i]))
    expect(byId.get("a")?.tier).toBe("strong")
    expect(byId.get("b")?.tier).toBe("strong")
    expect(byId.get("c")?.tier).toBe("strong")
    // Previously promoted to "strong" because (4/4)*0.10 = 0.10 >= 0.089
    expect(byId.get("workout_hrv")?.tier).toBe("suggestive")
    expect(byId.get("workout_hrv")?.qValue).toBeCloseTo(0.089, 3)
  })

  it("treats tied p <= 0.05 with q <= 0.10 consistently as Solid", () => {
    const insights = [
      makeInsight({ id: "t1", pValue: 0.001 }),
      makeInsight({ id: "t2", pValue: 0.003 }),
      makeInsight({ id: "t3", pValue: 0.003 }),
      ...Array.from({ length: 97 }, (_, idx) => makeInsight({ id: `n${idx}`, pValue: 0.5 })),
    ]
    assignTiers(insights)
    const byId = new Map(insights.map(i => [i.id, i]))
    expect(byId.get("t1")?.tier).toBe("strong")
    expect(byId.get("t2")?.tier).toBe("strong")
    expect(byId.get("t3")?.tier).toBe("strong")
  })
})

describe("rankPatterns (trust-first ordering)", () => {
  it("ranks Solid ahead of Suggestive even when Suggestive has a much larger % delta", () => {
    const items = [
      makeInsight({ id: "weekend_steps", tier: "suggestive", pValue: 0.0729, qValue: 0.61, effectSize: 0.42, delta: 32.6 }),
      makeInsight({ id: "bedtime_dur", tier: "strong", pValue: 0.002, qValue: 0.012, effectSize: 0.83, delta: -23.7 }),
    ]
    const ranked = rankPatterns(items)
    expect(ranked[0].id).toBe("bedtime_dur")
    expect(ranked[1].id).toBe("weekend_steps")
  })

  it("breaks equal q/p ties by practical effect size (Cohen's d), not raw % delta", () => {
    const items = [
      makeInsight({ id: "noisy_pct", tier: "strong", pValue: 0.001, qValue: 0.01, effectSize: 0.45, delta: 85 }),
      makeInsight({ id: "real_effect", tier: "strong", pValue: 0.001, qValue: 0.01, effectSize: 1.25, delta: -22 }),
    ]
    const ranked = rankPatterns(items)
    expect(ranked[0].id).toBe("real_effect")
  })
})

describe("rankAndMergePatterns (same-cause merging)", () => {
  it("merges four Late Bedtime sleep-panel cards into one card listing secondary effects", () => {
    const items = [
      makeInsight({ id: "sleep_panel_bedtime_duration", title: "Late Bedtime & Sleep length", tier: "strong", pValue: 0.002, qValue: 0.012, effectSize: 0.83, delta: -23.7 }),
      makeInsight({ id: "sleep_panel_bedtime_restless", title: "Late Bedtime & Restless periods", tier: "strong", pValue: 0.011, qValue: 0.033, effectSize: 0.65, delta: 27.3 }),
      makeInsight({ id: "sleep_panel_bedtime", title: "Late Bedtime & Sleep", tier: "suggestive", pValue: 0.017, qValue: 0.43, effectSize: 0.55, delta: -11.9 }),
      makeInsight({ id: "sleep_panel_bedtime_efficiency", title: "Late Bedtime & Sleep efficiency", tier: "suggestive", pValue: 0.079, qValue: 0.61, effectSize: 0.41, delta: 4.9 }),
      makeInsight({ id: "sleep_panel_bedtime_latency", title: "Late Bedtime & Time to fall asleep", tier: "noise", pValue: 0.42, qValue: 0.7, effectSize: 0.1, delta: -3 }),
    ]
    const merged = rankAndMergePatterns(items)
    const shown = merged.filter(i => i.tier !== "noise")
    expect(shown).toHaveLength(1)
    expect(shown[0].id).toBe("sleep_panel_bedtime_duration")
    expect(shown[0].relatedEffects?.map(e => e.label)).toEqual([
      "Restless periods",
      "Sleep",
      "Sleep efficiency",
    ])
    expect(shown[0].mergedIds).toHaveLength(4)
    // Noise card stays separate and does not pollute the Solid card
    expect(merged.filter(i => i.tier === "noise")).toHaveLength(1)

    const line = insightForModel(shown[0])
    expect(line).toContain("Restless periods +27.3%")
    expect(line).toContain("Sleep efficiency +4.9%")
  })
})
