import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted Brief", () => {
  const view = strip("src/components/crafted/CraftedBrief.tsx")
  const today = strip("src/app/api/today/route.ts")

  it("puts Emergy first, with no weather teaser above the brief", () => {
    const briefAt = view.indexOf("<DailyBriefing")
    expect(briefAt).toBeGreaterThan(-1)
    const beforeBrief = view.slice(view.indexOf("return ("), briefAt)
    expect(beforeBrief).not.toMatch(/Rainy|tonightLine|Low /)
    expect(view).not.toMatch(/tonightLine/)
    expect(view).not.toMatch(/tomorrow\. Low/)
  })

  it("shows sleep debt on Last night in neutral tabular figures", () => {
    expect(view).toMatch(/Sleep debt/)
    expect(view).toMatch(/debtH/)
    expect(view).toMatch(/tabular-nums/)
    expect(today).toMatch(/debtH/)
    expect(today).toMatch(/weeklySleepDebt\(/)
  })

  it("draws weather with stroke icons rather than emoji", () => {
    expect(view).toMatch(/WeatherGlyph/)
    expect(view).not.toMatch(/weatherEmoji/)
    expect(view).toMatch(/H \{daily\.today\.max\}/)
    expect(view).not.toMatch(/↑/)
  })

  it("uses semantic ring tokens and drops the duplicate quick-nav", () => {
    expect(view).toMatch(/var\(--domain-move\)/)
    expect(view).toMatch(/var\(--domain-fuel\)/)
    expect(view).not.toMatch(/#60a5fa/)
    expect(view).not.toMatch(/Dashboard/)
  })

  it("leaves the Brief heading to the section tabs", () => {
    const page = strip("src/app/dashboard/brief/page.tsx")
    expect(page).toMatch(/<CraftedHeader\s*\/>/)
    expect(page).not.toMatch(/title=["']Brief["']/)
  })

  it("leaves tonight's bedtime to Emergy rather than repeating it under the rings", () => {
    expect(view).not.toMatch(/Tonight aim for/)
    expect(view).not.toMatch(/today\?\.bedtime/)
    expect(view).toMatch(/Last synced/)
  })
})

describe("Crafted Check-in", () => {
  const morning = strip("src/app/dashboard/checkin/page.tsx")
  const evening = strip("src/components/checkin/EveningCheckIn.tsx")

  it("swaps Morning and Evening tab emoji for Sunrise and Moon", () => {
    expect(morning).toMatch(/Sunrise/)
    expect(morning).toMatch(/crafted-only h-3.5 w-3.5/)
    expect(morning).toMatch(/Moon/)
  })

  it("gives every mood and energy option a Lucide icon", () => {
    expect(morning).toMatch(/icon: Angry/)
    expect(morning).toMatch(/icon: Laugh/)
    expect(evening).toMatch(/icon: Angry/)
    expect(evening).toMatch(/label: "Rough"/)
    expect(evening).toMatch(/CheckInGlyph/)
  })
})
