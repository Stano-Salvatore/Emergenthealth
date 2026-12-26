import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted Training chips and Metrics charts", () => {
  const strava = strip("src/app/dashboard/strava/page.tsx")
  const charts = strip("src/components/health/HealthCharts.tsx")
  const health = strip("src/app/dashboard/health/page.tsx")
  const css = readFileSync("src/app/globals.css", "utf8")

  it("paints Crafted Training selections with terracotta, and keeps Original on move", () => {
    expect(strava).toMatch(/useIsCrafted/)
    expect(strava).toMatch(/border-primary bg-primary\/15 text-primary/)
    expect(strava).toMatch(/border-move bg-move\/15 text-move/)
    expect(strava).toMatch(/SUGGESTION_TONE_CRAFTED/)
    expect(strava).toMatch(/hard: "border-primary\/50 bg-primary\/10 text-primary"/)
  })

  it("makes the custom duration field look like minutes, not a second 45 chip", () => {
    expect(strava).toMatch(/aria-label="Custom minutes"/)
    expect(strava).toMatch(/placeholder=""/)
    expect(strava).toMatch(/>min</)
    expect(strava).toMatch(/inputMode="numeric"/)
    expect(strava).toMatch(/presetSelected \? "" : String\(minutes\)/)
    expect(strava).not.toMatch(/aria-label="Minutes"/)
  })

  it("uses Crafted sleep, recovery, activity and track tokens on Metrics charts", () => {
    expect(charts).toMatch(/--crafted-sleep/)
    expect(charts).toMatch(/--crafted-good/)
    expect(charts).toMatch(/--crafted-track/)
    expect(charts).toMatch(/crafted \? "--primary" : "--domain-move"/)
    expect(charts).toMatch(/#5E7194/)
    expect(charts).toMatch(/#C96A4A/)
    expect(charts).toMatch(/#4D8B31/)
  })

  it("keeps Original chart fallbacks and remaps Crafted sleep-debt bars", () => {
    expect(charts).toMatch(/#818cf8/)
    expect(charts).toMatch(/#a3e635/)
    expect(health).toMatch(/metrics-debt-bar-met/)
    expect(health).toMatch(/metrics-debt-bar-empty/)
    expect(health).toMatch(/metrics-debt-bar-short/)
    expect(css).toMatch(/metrics-debt-bar-short/)
    expect(css).toMatch(/\[data-ui="crafted"\] \.metrics-debt-bar-met/)
    expect(css).toMatch(/--crafted-sleep/)
    expect(css).toMatch(/--crafted-track/)
  })
})
