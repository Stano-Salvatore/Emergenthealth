import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { hasWearableNight, wearableNights } from "@/lib/week-nights"

describe("a recorded night is sleep or another wearable reading", () => {
  it("does not count a weigh-in-only HealthLog row", () => {
    expect(hasWearableNight({ sleepDuration: null, steps: null })).toBe(false)
    expect(hasWearableNight({})).toBe(false)
  })

  it("counts a night with sleep, steps, or another wearable column", () => {
    expect(hasWearableNight({ sleepDuration: 420 })).toBe(true)
    expect(hasWearableNight({ steps: 0 })).toBe(true)
    expect(hasWearableNight({ hrv: 38 })).toBe(true)
    expect(hasWearableNight({ restingHR: 58 })).toBe(true)
  })

  it("keeps only the wearable days, so seven weigh-ins are not seven nights", () => {
    const week = [
      { date: "Mon", sleepDuration: 400, steps: 8000 },
      { date: "Tue", sleepDuration: null, steps: null },
      { date: "Wed", sleepDuration: null, steps: null },
    ]
    expect(wearableNights(week).map(d => d.date)).toEqual(["Mon"])
  })
})

describe("This Week and the weekly review share that count", () => {
  const strip = (f: string) =>
    readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

  it("the header and the daily breakdown use wearable nights, not every HealthLog row", () => {
    const week = strip("src/app/dashboard/week/page.tsx")
    expect(week).toMatch(/wearableNights\(thisWeekLogs\)/)
    expect(week).toMatch(/recordedNights\.map/)
    expect(week).not.toMatch(/daysInWeek = thisWeekLogs\.length/)
  })

  it("the review prompt counts the same wearable days", () => {
    const review = strip("src/lib/weekly-review.ts")
    expect(review).toMatch(/wearableNights\(thisWeekLogs\)/)
    expect(review).toMatch(/Days with wearable data/)
  })
})
