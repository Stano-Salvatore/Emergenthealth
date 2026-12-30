import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { countsAsWorkout, exerciseWorkoutType, heartPoints, hrHistograms, stepActiveMinutes } from "@/lib/health-connect-activity"
import { insightsCacheState, isNewHealthData } from "@/lib/insights-cache"
import { weeklySleepDebt } from "@/lib/sleep-rhythm"
import { craftedRings } from "@/lib/crafted-rings"
import { recoveryVitals, suggestSession, trainingLoad } from "@/lib/training-load"
import { availableIllnessParts, illnessSignal, type Anomaly } from "@/lib/anomalies"
import { describeReportSources } from "@/lib/report-sources"
import { canChoose } from "@/lib/data-sources"

const span = (a: number, b: number) => ({ start: a * 60_000, end: b * 60_000 })

describe("Health Connect activity", () => {
  it("reads the energy unit the plugin really sends", () => {
    const kt = readFileSync("node_modules/@kiwi-health/capacitor-health-connect/android/src/main/java/com/ubiehealth/capacitor/healthconnect/Serializer.kt", "utf8")
    const unit = kt.match(/fun Energy\.toJSONObject[\s\S]*?"unit", "(\w+)"/)?.[1]
    expect(unit).toBeTruthy()
    expect(readFileSync("src/lib/health-connect-service.ts", "utf8")).toContain(`case "${unit}":`)
  })
  it("counts brisk steps and skips time inside a session", () => {
    expect(stepActiveMinutes(span(0, 10), 1100, [])).toBe(10)
    expect(stepActiveMinutes(span(0, 10), 300, [])).toBe(0)
    expect(stepActiveMinutes(span(0, 10), 1100, [span(0, 5)])).toBe(5)
    expect(stepActiveMinutes(span(0, 60), 2360, [])).toBe(20)
    expect(canChoose("activeMinutes", "hc")).toBe(true)
  })
  it("maps sessions to workouts", () => {
    expect(exerciseWorkoutType(56)).toBe("Run")
    expect(exerciseWorkoutType(999)).toBe("Workout")
    expect(countsAsWorkout("Walk", 12)).toBe(false)
    expect(countsAsWorkout("Run", 30)).toBe(true)
  })
  it("scores heart points from zones", () => {
    expect(heartPoints({ "70": 300 }, 60, 30)).toBe(0)
    expect(heartPoints({ "120": 100, "150": 10 }, 60, 30)).toBe(120)
    expect(heartPoints({ "150": 10 }, 60, 30)).toBeNull()
    expect(hrHistograms([0, 5, 60], [80, 80, 90], () => "d").get("d")).toEqual({ "80": 15, "90": 1 })
  })
})

describe("reliability fixes", () => {
  it("refreshes insights after new health data", () => {
    const env = { at: 1000, v: 1, payload: { dataRange: { days: 60 } } }
    expect(insightsCacheState(env, 2000, 1, { at: 500, bulkAt: 0 })).toBe("fresh")
    expect(insightsCacheState(env, 2000, 1, { at: 1500, bulkAt: 0 })).toBe("stale")
    expect(insightsCacheState(env, 2000, 1, { at: 1500, bulkAt: 1500 })).toBe("unusable")
    expect(isNewHealthData({ steps: 100 }, { steps: 200 }, false)).toBe(false)
    expect(isNewHealthData({ steps: 100 }, { sleepDuration: 400 }, false)).toBe(true)
  })
  it("uses the same seven days for sleep debt", () => {
    const rows = [{ date: "2026-12-20", sleepDuration: 100 }, { date: new Date("2026-12-24"), sleepDuration: 420 }, { date: "2026-12-30", sleepDuration: 420 }]
    expect(weeklySleepDebt(rows, "2026-12-30", 8)).toEqual({ shortfallMin: 120, nights: 2, goalMin: 480 })
  })
  it("shows heart points only from heart rate", () => {
    const src = { sleepScore: null, sleepDurationMin: 400, readinessScore: null, activityScore: null, steps: 5000, activeMinutes: null, hrv: null }
    const g = { sleepH: 8, steps: 8000 }
    expect(craftedRings(src, g).map(r => r.label)).toEqual(["Sleep", "Steps"])
    expect(craftedRings({ ...src, heartPoints: 11 }, g)[2]).toMatchObject({ label: "Heart points", score: 50 })
  })
  it("suggests training from HRV and resting heart rate without readiness", () => {
    const load = trainingLoad([], "2026-12-30")
    const past = Array.from({ length: 10 }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 10 + i)), hrv: 60, restingHR: 55 }))
    const pick = (hrv: number, restingHR: number) => suggestSession(null, [], load, recoveryVitals([...past, { date: new Date("2026-12-30"), hrv, restingHR }], "2026-12-30")).suggestion
    expect(pick(35, 65)).toBe("rest")
    expect(pick(50, 56)).toBe("easy")
    expect(pick(60, 55)).toBe("moderate")
    expect(pick(70, 54)).toBe("hard")
  })
  it("scales the illness alert to the signals available", () => {
    const a = (metric: string, direction: "above" | "below", value: number, baseline: number, z: number, runLength: number) =>
      ({ metric, label: metric, direction, value, baseline, z, runLength, date: "2026-12-30" }) as Anomaly
    const pair = (z: number, run: number) => [a("restingHR", "above", 62, 56, z, run), a("hrv", "below", 40, 58, -z, run)]
    const two = ["restingHR", "hrv"]
    expect(illnessSignal(pair(2.5, 2), two)).toMatchObject({ value: 2, baseline: 2 })
    expect(illnessSignal(pair(2.5, 1), two)).toBeNull()
    expect(illnessSignal(pair(1.5, 4), two)).toBeNull()
    expect(illnessSignal(pair(4, 3))).toBeNull()
    expect(illnessSignal(pair(4, 3).slice(0, 1), ["restingHR"])).toBeNull()
    expect(availableIllnessParts({ hrv: Array(20).fill({ date: "x", value: 1 }), skinTemp: [] })).toEqual(["hrv"])
  })
  it("names the real source in the report", () => {
    const row = { steps: 5000 }
    expect(describeReportSources([{ row, sources: { hc: { values: row, at: 1 } } }])).toBe("Health Connect")
    expect(describeReportSources([{ row, sources: { oura: { values: row, at: 1 } } }])).toMatch(/Oura/)
    expect(describeReportSources([{ row, sources: {} }])).toBeNull()
  })
})
