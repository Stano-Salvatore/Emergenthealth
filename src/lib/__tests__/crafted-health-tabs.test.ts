import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted Health sub-tabs", () => {
  const health = strip("src/app/dashboard/health/page.tsx")
  const weight = strip("src/app/dashboard/weight/page.tsx")
  const body = strip("src/app/dashboard/body/page.tsx")
  const labs = strip("src/app/dashboard/labs/page.tsx")
  const symptoms = strip("src/app/dashboard/symptoms/page.tsx")
  const strava = strip("src/app/dashboard/strava/page.tsx")
  const report = strip("src/app/dashboard/report/page.tsx")
  const cycle = strip("src/app/dashboard/cycle/page.tsx")

  it("leaves the duplicate Health heading off Weight, Body and Blood work", () => {
    expect(health).toMatch(/activeTab === "weight"[\s\S]*<CraftedHeader\s*\/>/)
    expect(health).toMatch(/activeTab === "body"[\s\S]*<CraftedHeader\s*\/>/)
    expect(health).toMatch(/activeTab === "labs"[\s\S]*<CraftedHeader\s*\/>/)
    expect(health).not.toMatch(/CraftedHeader title=["']Health["'] \/>\s*\n\s*<(Weight|Body|Labs)Page/)
  })

  it("uses device-neutral Weight copy and spelled-out day ranges", () => {
    expect(weight).toMatch(/connected devices and manual entry/)
    expect(weight).toMatch(/wearable or health app/)
    expect(weight).toMatch(/vs \$\{range\} days ago/)
    expect(weight).not.toMatch(/Oura sync/)
    expect(weight).not.toMatch(/text-blue-400/)
  })

  it("keeps Body figures in neutral ink and status on tokens", () => {
    expect(body).toMatch(/Body & trackers/)
    expect(body).toMatch(/Blood pressure/)
    expect(body).toMatch(/text-status-watch/)
    expect(body).toMatch(/tabular-nums/)
    expect(body).toMatch(/Fat %/)
    expect(body).not.toMatch(/text-yellow-400/)
    expect(body).not.toMatch(/📏/)
    expect(body).not.toMatch(/❤️/)
  })

  it("uses sentence case on Blood work and Lucide import icons", () => {
    expect(labs).toMatch(/Lab results/)
    expect(labs).toMatch(/Add result/)
    expect(labs).not.toMatch(/Lab Results/)
    const importer = strip("src/components/labs/LabImportCard.tsx")
    expect(importer).toMatch(/Import from a photo or PDF/)
    expect(importer).not.toMatch(/📄/)
  })

  it("replaces Symptoms, Training, report and Cycle UI emoji", () => {
    expect(symptoms).toMatch(/Log a symptom/)
    expect(symptoms).not.toMatch(/🩹/)
    expect(symptoms).not.toMatch(/🌤️/)
    expect(strava).toMatch(/ActivityGlyph/)
    expect(strava).not.toMatch(/🏃/)
    expect(report).toMatch(/Health report/)
    expect(cycle).not.toMatch(/🌸/)
    expect(strip("src/components/cycle/DayLogger.tsx")).not.toMatch(/s\.emoji/)
  })
})
