import { describe, it, expect } from "vitest"
import { patternLabelFromId, watchedPatternTitle } from "@/lib/pattern-label"

describe("patternLabelFromId", () => {
  it("names a sleep-panel aspect the way the card does", () => {
    expect(patternLabelFromId("sleep_panel_bedtime_restless")).toBe("Late Bedtime & Restless periods")
    expect(patternLabelFromId("sleep_panel_bedtime")).toBe("Late Bedtime & Sleep")
  })

  it("humanizes an unknown id rather than leaving a slug", () => {
    expect(patternLabelFromId("caffeine_readiness")).toBe("Caffeine Readiness")
  })
})

describe("watchedPatternTitle", () => {
  it("prefers a live title, then a cached one, then the id", () => {
    expect(watchedPatternTitle("sleep_panel_bedtime_restless", "Late Bedtime & Restless periods")).toBe(
      "Late Bedtime & Restless periods",
    )
    expect(watchedPatternTitle("x", null, { x: "Cached name" })).toBe("Cached name")
    expect(watchedPatternTitle("sleep_panel_bedtime_restless")).toBe("Late Bedtime & Restless periods")
  })
})
