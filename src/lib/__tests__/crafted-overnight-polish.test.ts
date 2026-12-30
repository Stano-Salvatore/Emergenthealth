import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted overnight polish", () => {
  it("paints chart tooltips with hex card tokens and kills the tap outline", () => {
    const charts = strip("src/components/health/HealthCharts.tsx")
    const css = readFileSync("src/app/globals.css", "utf8")
    const tip = strip("src/components/ui/chart-tooltip.tsx")
    expect(charts).not.toMatch(/hsl\(var\(--card\)\)/)
    expect(tip).toMatch(/var\(--card\)/)
    expect(tip).toMatch(/tabular-nums/)
    expect(css).toMatch(/\.recharts-wrapper:focus/)
    expect(css).toMatch(/outline: none !important/)
    expect(charts).toMatch(/accessibilityLayer=\{false\}/)
  })

  it("puts weekly sleep debt on the Crafted Today rings card", () => {
    const today = strip("src/components/crafted/CraftedToday.tsx")
    const page = strip("src/app/dashboard/page.tsx")
    expect(today).toMatch(/Sleep debt/)
    expect(today).toMatch(/sleepDebtH/)
    expect(page).toMatch(/weeklySleepDebt\(/)
    expect(page).toMatch(/sleepDebtH=/)
  })

  it("tucks methodology notes behind an Info toggle", () => {
    expect(strip("src/app/dashboard/health/page.tsx")).toMatch(/InfoNote/)
    expect(strip("src/app/dashboard/health/page.tsx")).toMatch(/wearable reports/)
    expect(strip("src/app/dashboard/health/page.tsx")).not.toMatch(/the ring reports/)
    expect(strip("src/app/dashboard/insights/page.tsx")).toMatch(/InfoNote/)
    expect(strip("src/components/intake/NutrientGapsCard.tsx")).toMatch(/InfoNote/)
    expect(strip("src/components/ui/info-note.tsx")).toMatch(/from "lucide-react"/)
  })

  it("makes the Body weight-goal Edit control a bordered pill", () => {
    const card = strip("src/components/body/WeightGoalCard.tsx")
    expect(card).toMatch(/rounded-full border border-border/)
    expect(card).toMatch(/>\s*Edit\s*</)
  })

  it("makes Patterns searchable and collapsible by category", () => {
    const insights = strip("src/app/dashboard/insights/page.tsx")
    expect(insights).toMatch(/Search patterns/)
    expect(insights).toMatch(/aria-label="Search patterns"/)
    expect(insights).toMatch(/ChevronDown/)
    expect(insights).toMatch(/collapsed/)
    expect(insights).toMatch(/No patterns match/)
  })

  it("sweeps leftover Crafted UI emoji and duplicate Life headings", () => {
    expect(strip("src/components/dashboard/WatchedPatterns.tsx")).toMatch(/Star/)
    expect(strip("src/components/dashboard/WatchedPatterns.tsx")).not.toMatch(/⭐/)
    expect(strip("src/app/dashboard/habits/page.tsx")).toMatch(/<CraftedHeader\s*\/>/)
    expect(strip("src/app/dashboard/habits/page.tsx")).toMatch(/original-only text-2xl font-bold">Habits/)
    expect(strip("src/app/dashboard/journal/page.tsx")).toMatch(/CheckInGlyph/)
    expect(strip("src/app/dashboard/journal/page.tsx")).toMatch(/original-only text-2xl font-bold/)
    expect(strip("src/app/dashboard/focus/page.tsx")).toMatch(/CraftedGlyph/)
    expect(strip("src/app/dashboard/focus/page.tsx")).toMatch(/lucide=\{Timer\}/)
    expect(strip("src/app/dashboard/chat/page.tsx")).toMatch(/<CraftedHeader\s*\/>/)
    expect(strip("src/app/dashboard/chat/page.tsx")).not.toMatch(/🎤/)
    expect(strip("src/app/dashboard/calendar/page.tsx")).not.toMatch(/<CraftedHeader\s*\/>/)
    expect(strip("src/components/calendar/CraftedCalendarHeader.tsx")).toMatch(/Open menu/)
    expect(strip("src/components/calendar/CraftedCalendarHeader.tsx")).toMatch(/aria-label="Settings"/)
  })

  it("lets Overview follow strain when the five-vital band is still quiet", () => {
    const card = strip("src/components/dashboard/VitalsCard.tsx")
    expect(card).toMatch(/overnightBandStatus/)
    expect(card).toMatch(/strainHeadline/)
    expect(strip("src/lib/overnight-status.ts")).toMatch(/Major signs of strain|strainHeadline/)
  })

  it("names a watched pattern even when recent data is too thin to rebuild it", () => {
    const watched = strip("src/components/dashboard/WatchedPatterns.tsx")
    expect(watched).toMatch(/watchedPatternTitle/)
    expect(watched).toMatch(/Not enough recent data right now/)
    expect(watched).toMatch(/Stop watching/)
  })
})
