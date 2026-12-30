import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import {
  formatWorkoutLog, isLogKind, logTotals, matchWorkout, sumFoodKcal,
  workoutPeriodRange, workoutPeriodTotals, workoutTotals, type WorkoutRow,
} from "@/lib/log-readback"

const runs: WorkoutRow[] = Array.from({ length: 9 }, (_, i) => ({
  day: "2026-12-" + String(i + 1).padStart(2, "0"),
  type: "Run", name: "Run", distanceM: 5000, movingTimeSec: 1800,
}))
const workouts: WorkoutRow[] = [
  ...runs,
  { day: "2026-12-29", type: "WeightTraining", name: "Strength", distanceM: null, movingTimeSec: 2700 },
  { day: "2026-12-30", type: "Run", name: "Overlap run", distanceM: null, movingTimeSec: 600 },
]
const month = { from: "2026-12-01", to: "2026-12-30" }

describe("exact totals for Emergy", () => {
  it("counts workouts by type and adds up duration and recorded distance", () => {
    const out = workoutTotals(workouts, month)
    expect(out).toContain("11 sessions, 325 min, 45 km (distance recorded for 9 of 11)")
    expect(out).toContain("Run: 10 sessions, 280 min, 45 km (distance recorded for 9 of 10)")
    expect(out).toContain("Strength: 1 session, 45 min, distance not recorded")
    expect(formatWorkoutLog(workouts, month)).toContain("2026-12-30: Overlap run [Run] (10min)")
  })

  it("separates this month and this week from older sessions", () => {
    const rows = [
      ...workouts,
      { day: "2026-11-30", type: "Swim", name: "Swim", distanceM: 1000, movingTimeSec: 1200 },
    ]
    const out = workoutPeriodTotals(rows, "2026-12-30")
    expect(out).toContain("This month — Exact totals, 2026-12-01 to 2026-12-30: 11 sessions")
    expect(out).toContain("This week (Monday to today) — Exact totals, 2026-12-28 to 2026-12-30: 2 sessions")
    expect(out).not.toContain("Swim")
    expect(workoutPeriodRange("2027-01-01").earliest).toBe("2026-12-28")
    expect(workoutPeriodRange("2026-12-27").week.from).toBe("2026-12-21")
  })

  it("filters workouts by type or name and handles no matches", () => {
    expect(workouts.filter(w => matchWorkout(w, "runs"))).toHaveLength(10)
    expect(workouts.filter(w => matchWorkout(w, "gym"))).toHaveLength(1)
    expect(workouts.filter(w => matchWorkout(w, ""))).toHaveLength(11)
    expect(formatWorkoutLog([], month)).toContain("No workouts logged")
    expect(isLogKind("workout")).toBe(true)
  })

  it("totals meals by meal type and symptoms regardless of capitalisation", () => {
    const at = new Date("2026-12-29T08:00:00Z")
    const food = [
      { name: "Oats", calories: 350, mealType: "breakfast", loggedAt: at },
      { name: "Toast", calories: 200, mealType: "breakfast", loggedAt: at },
      { name: "Salad", calories: 450, mealType: "lunch", loggedAt: at },
    ]
    expect(logTotals(food, month, r => r.mealType, sumFoodKcal(food)))
      .toBe("Exact totals, 2026-12-01 to 2026-12-30: 3 entries; by type: breakfast: 2, lunch: 1; total ≈1,000 kcal.")
    expect(logTotals(["Headache", "headache", "Nausea"], month, x => x))
      .toContain("3 entries; by type: Headache: 2, Nausea: 1")
  })

  it("reads workouts only for the asking user", () => {
    const src = readFileSync("src/lib/claude.ts", "utf8")
    const h = src.slice(src.indexOf('if (name === "get_logs")'), src.indexOf('if (name === "delete_log")'))
    expect(h).toContain("where: { userId, day: { gte: range.from, lte: range.to } }")
    expect(h).toContain("workoutTotals(rows, range)")
  })
})
