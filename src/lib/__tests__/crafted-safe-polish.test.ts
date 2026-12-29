import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted safe UI polish", () => {
  it("explains an empty weight range without claiming there is no data at all", () => {
    const chart = strip("src/components/body/WeightOverTimeChart.tsx")
    expect(chart).toMatch(/No weigh-ins in the last/)
    expect(chart).toMatch(/Show 180d/)
    expect(chart).toMatch(/Show all/)
    expect(chart).toMatch(/No weight data yet/)
  })

  it("puts the year on Weight goal mini-chart ticks when the span crosses a year", () => {
    const card = strip("src/components/body/WeightGoalCard.tsx")
    expect(card).toMatch(/crossesYear/)
    expect(card).toMatch(/year: "numeric"/)
  })

  it("scrolls the active section tab into view and fades overflow edges", () => {
    const nav = strip("src/components/layout/SectionNav.tsx")
    expect(nav).toMatch(/scrollIntoView/)
    expect(nav).toMatch(/behavior: "smooth"/)
    expect(nav).toMatch(/from-background/)
  })

  it("states permission counts in plain language", () => {
    const setup = strip("src/components/settings/PermissionSetup.tsx")
    expect(setup).toMatch(/not granted/)
    expect(setup).toMatch(/Allow/)
    expect(setup).toMatch(/Open/)
    expect(setup).not.toMatch(/hasn't granted yet/)
    expect(setup).not.toMatch(/Ask for all/)
    expect(setup).not.toMatch(/Ask for \$\{/)
    expect(setup).not.toMatch(/one dialog after another/)
  })

  it("leaves Crafted page headings to the section tabs", () => {
    expect(strip("src/app/dashboard/checkin/page.tsx")).toMatch(/<CraftedHeader\s*\/>/)
    expect(strip("src/app/dashboard/checkin/page.tsx")).not.toMatch(/CraftedHeader title=["']Check-in["']/)
    expect(strip("src/app/dashboard/symptoms/page.tsx")).toMatch(/original-only text-2xl font-semibold">Symptoms/)
    expect(strip("src/app/dashboard/strava/page.tsx")).toMatch(/original-only text-2xl font-semibold/)
    expect(strip("src/app/dashboard/report/page.tsx")).toMatch(/original-only text-2xl font-semibold/)
    expect(strip("src/app/dashboard/experiments/page.tsx")).not.toMatch(/crafted-only">Experiments/)
    expect(strip("src/app/dashboard/custom/page.tsx")).not.toMatch(/crafted-only flex items-center gap-2">\s*<Ruler/)
    expect(strip("src/app/dashboard/reminders/page.tsx")).toMatch(/<CraftedHeader\s*\/>/)
    expect(strip("src/app/dashboard/reminders/page.tsx")).toMatch(/original-only text-2xl font-bold">Reminders/)
  })

  it("swaps remaining Crafted UI emoji for Lucide strokes", () => {
    expect(strip("src/app/dashboard/streaks/page.tsx")).toMatch(/Trophy/)
    expect(strip("src/app/dashboard/streaks/page.tsx")).toMatch(/AchievementGlyph/)
    expect(strip("src/components/dashboard/MoodPatterns.tsx")).toMatch(/MoodFace/)
    expect(strip("src/app/dashboard/week/page.tsx")).toMatch(/moodFace/)
    expect(strip("src/app/dashboard/reminders/page.tsx")).toMatch(/CraftedGlyph icon=\{Bell\}/)
    expect(strip("src/app/dashboard/location/page.tsx")).toMatch(/CraftedGlyph icon=\{MapPin\}/)
    expect(strip("src/app/dashboard/rescuetime/page.tsx")).toMatch(/CraftedGlyph icon=\{Timer\}/)
  })

  it("tucks the remaining long explanations behind InfoNote", () => {
    expect(strip("src/app/dashboard/health/page.tsx")).toMatch(/For every minute of the clock/)
    expect(strip("src/components/timeline/MonthGlyphs.tsx")).toMatch(/InfoNote/)
    expect(strip("src/components/medications/MedScheduleCard.tsx")).toMatch(/InfoNote/)
    expect(strip("src/app/dashboard/experiments/page.tsx")).toMatch(/InfoNote/)
    expect(strip("src/components/settings/PermissionSetup.tsx")).toMatch(/InfoNote/)
    expect(strip("src/app/dashboard/stats/page.tsx")).toMatch(/InfoNote/)
  })

  it("cleans leftover units, separators, and developer wording", () => {
    expect(strip("src/components/crafted/CraftedBrief.tsx")).toMatch(/"h"/)
    expect(strip("src/components/crafted/CraftedBrief.tsx")).not.toMatch(/"hrs"/)
    expect(strip("src/components/crafted/CraftedToday.tsx")).toMatch(/\{" · "\}/)
    expect(strip("src/lib/lastfm.ts")).toMatch(/Last\.fm refused the connection/)
    expect(strip("src/components/settings/DeviceStatusChips.tsx")).toMatch(/may pause background sync/)
    expect(strip("src/app/dashboard/medications/page.tsx")).toMatch(/unnamed/)
    expect(strip("src/app/dashboard/medications/page.tsx")).not.toMatch(/unnamed tag/)
  })
})
