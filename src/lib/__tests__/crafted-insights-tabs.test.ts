import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { bestDowDay, utcWeekday } from "@/lib/stats-dow"
import { SECTION_NAV } from "@/lib/nav-items"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted Insights sub-tabs", () => {
  const insights = strip("src/app/dashboard/insights/page.tsx")
  const stats = strip("src/app/dashboard/stats/page.tsx")
  const week = strip("src/app/dashboard/week/page.tsx")
  const timeline = strip("src/app/dashboard/timeline/page.tsx")
  const experiments = strip("src/app/dashboard/experiments/page.tsx")
  const custom = strip("src/app/dashboard/custom/page.tsx")
  const longView = strip("src/components/stats/LongView.tsx")
  const baseline = strip("src/components/dashboard/BaselineAlerts.tsx")
  const score = strip("src/components/dashboard/DailyScoreCard.tsx")

  it("keeps Custom metrics on the Insights tab bar", () => {
    expect(SECTION_NAV.insights.map(l => l.label)).toEqual([
      "Patterns", "Trends", "This Week", "Timeline", "Experiments", "Custom metrics",
    ])
  })

  it("uses the unlabeled Crafted header on Patterns and a header row on the other five", () => {
    expect(insights).toMatch(/<CraftedHeader\s*\/>/)
    expect(insights).not.toMatch(/CraftedHeader title=["']Insights["']/)
    expect(stats).toMatch(/<CraftedHeader\s*\/>/)
    expect(week).toMatch(/<CraftedHeader\s*\/>/)
    expect(timeline).toMatch(/<CraftedHeader\s*\/>/)
    expect(experiments).toMatch(/<CraftedHeader\s*\/>/)
    expect(custom).toMatch(/<CraftedHeader\s*\/>/)
  })

  it("draws Insights chrome with Lucide glyphs instead of UI emoji", () => {
    expect(insights).toMatch(/CategoryGlyph/)
    expect(insights).toMatch(/FlaskConical/)
    expect(stats).toMatch(/Footprints/)
    expect(stats).toMatch(/AlertTriangle/)
    expect(timeline).toMatch(/Day timeline/)
    expect(experiments).toMatch(/FlaskConical/)
    expect(custom).toMatch(/Ruler/)
    expect(custom).toMatch(/Custom Trackers/)
    expect(baseline).toMatch(/ArrowUp/)
    expect(score).toMatch(/CraftedGlyph/)
  })

  it("keeps Crafted figures in ink with tabular numbers", () => {
    expect(stats).toMatch(/log-ink/)
    expect(stats).toMatch(/tabular-nums/)
    expect(week).toMatch(/log-ink/)
    expect(week).toMatch(/Avg readiness/)
    expect(timeline).toMatch(/log-ink/)
    expect(strip("src/components/insights/InsightParts.tsx")).toMatch(/log-ink/)
  })

  it("uses warm, device-neutral copy", () => {
    expect(week).toMatch(/Weekly review/)
    expect(week).toMatch(/nights recorded/)
    expect(week).not.toMatch(/ring night/)
    expect(strip("src/components/dashboard/MoodPatterns.tsx")).toMatch(/Mood patterns/)
    expect(longView).not.toMatch(/permutation/)
    expect(longView).not.toMatch(/synthetic health age/)
    expect(custom).not.toMatch(/correlations engine/)
    expect(custom).toMatch(/Patterns/)
  })

  it("labels the week table's resting-HR column", () => {
    expect(week).toMatch(/Resting HR/)
    expect(week).toMatch(/restingHR/)
  })
})

describe("Trends weekday best and long-view bars", () => {
  it("names the weekday with the highest average", () => {
    expect(bestDowDay([
      { day: "Sun", val: 6.1 },
      { day: "Mon", val: 7.4 },
      { day: "Tue", val: 8.2 },
      { day: "Wed", val: 7.0 },
    ])).toBe("Tue")
  })

  it("reads a date-only stamp on its UTC weekday", () => {
    expect(utcWeekday(new Date("2026-12-26T00:00:00Z"))).toBe(6)
  })

  it("gives monthly bars an imposed height so percentages can resolve", () => {
    const longView = strip("src/components/stats/LongView.tsx")
    expect(longView).toMatch(/items-stretch/)
    expect(longView).toMatch(/h-full/)
    expect(longView).toMatch(/min-h-0/)
  })

  it("scales weekday bars to the tallest day rather than a borrowed floor", () => {
    const stats = strip("src/app/dashboard/stats/page.tsx")
    expect(stats).toMatch(/bestDowDay/)
    expect(stats).not.toMatch(/,\s*8000\)/)
    expect(stats).not.toMatch(/,\s*9\)/)
  })
})
