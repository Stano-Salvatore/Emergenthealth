import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted Log sub-tabs", () => {
  const intake = strip("src/app/dashboard/intake/page.tsx")
  const overview = strip("src/components/intake/OverviewTab.tsx")
  const body = strip("src/components/intake/BodyLoadTab.tsx")
  const caffeine = strip("src/app/dashboard/caffeine/page.tsx")
  const meds = strip("src/app/dashboard/medications/page.tsx")
  const food = strip("src/components/intake/FoodTab.tsx")
  const gaps = strip("src/components/intake/NutrientGapsCard.tsx")
  const fasting = strip("src/app/dashboard/fasting/page.tsx")
  const schedule = strip("src/components/medications/MedScheduleCard.tsx")

  it("uses the unlabeled Crafted header on Log and Fasting", () => {
    expect(intake).toMatch(/<CraftedHeader\s*\/>/)
    expect(intake).not.toMatch(/CraftedHeader title=["']Log["']/)
    expect(fasting).toMatch(/<CraftedHeader\s*\/>/)
  })

  it("draws Today, body, intake, food, meds and fasting with Lucide glyphs", () => {
    expect(overview).toMatch(/CraftedGlyph/)
    expect(overview).toMatch(/Droplets/)
    expect(overview).toMatch(/Coffee/)
    expect(overview).toMatch(/Flame/)
    expect(overview).toMatch(/Beef/)
    expect(body).toMatch(/HeartPulse/)
    expect(caffeine).toMatch(/CompoundGlyph/)
    expect(intake).toMatch(/DrinkGlyph/)
    expect(food).toMatch(/MacroCard/)
    expect(food).toMatch(/Wheat/)
    expect(gaps).toMatch(/Salad/)
    expect(meds).toMatch(/MedCategoryGlyph/)
    expect(meds).toMatch(/Pill/)
    expect(schedule).toMatch(/Today&apos;s plan|Today's plan/)
    expect(fasting).toMatch(/lucide=\{Timer\}/)
    expect(fasting).toMatch(/lucide=\{CheckCircle2\}/)
    expect(fasting).toMatch(/lucide=\{Flame\}/)
  })

  it("keeps Crafted figures in ink with tabular numbers and token bars", () => {
    expect(overview).toMatch(/log-bar-fuel/)
    expect(overview).toMatch(/log-micro-pill/)
    expect(intake).toMatch(/log-ink/)
    expect(intake).toMatch(/log-bar-fuel/)
    expect(food).toMatch(/log-ink/)
    expect(food).toMatch(/tabular-nums/)
    expect(food).toMatch(/log-micro-pill/)
  })

  it("folds In my body into Today without a separate Log tab", () => {
    const nav = strip("src/lib/nav-items.ts")
    const proxy = strip("src/proxy.ts")
    expect(nav).not.toMatch(/label: "In my body", emoji: "🫀"/)
    expect(intake).toMatch(/BodyLoadTab|OverviewTab/)
    expect(overview).toMatch(/BodyLoadTab embedded/)
    expect(body).toMatch(/Clear right now — log a coffee, drink, or dose to track how long it stays/)
    expect(body).toMatch(/embedded/)
    expect(body).toMatch(/showDailyTotal=\{!embedded\}/)
    expect(body).toMatch(/!embedded && !caf\.loading/)
    expect(proxy).toMatch(/tab: "body"/)
    expect(proxy).toMatch(/\/dashboard\/in-my-body/)
  })

  it("uses device-neutral Crafted copy and wraps Food micronutrient chips", () => {
    expect(overview).toMatch(/From today&apos;s meals and synced tags|From today's meals and synced tags/)
    expect(meds).toMatch(/Medications, vitamins, and drinks/)
    expect(meds).toMatch(/synced tags merged/)
    expect(food).toMatch(/flex flex-wrap gap-1/)
    expect(food).not.toMatch(/text-emerald-400\/80 truncate/)
  })
})
