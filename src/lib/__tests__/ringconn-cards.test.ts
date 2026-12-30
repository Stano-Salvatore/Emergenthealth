import { describe, it, expect } from "vitest"
import { judgeNights, summariseBreathing, breathingForModel, type BreathNight } from "@/lib/breathing-nights"
import { bloodPressureTrend } from "@/lib/bp-trend"
import { heartRateDayNight, type HrSample } from "@/lib/day-night"

const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)

function steadyNights(n: number): BreathNight[] {
  return Array.from({ length: n }, (_, i) => ({
    date: day(i),
    spo2: 96 + ((i % 3) - 1) * 0.4,
    breathingRate: 14.5 + ((i % 3) - 1) * 0.2,
    disturbance: 0,
    sleepMinutes: 420,
  }))
}

describe("rough breathing nights", () => {
  it("flags a clear oxygen dip and faster breathing against the user's own usual", () => {
    const rows = steadyNights(20)
    rows[15] = { ...rows[15], spo2: 92.5 }
    rows[17] = { ...rows[17], breathingRate: 17.2 }
    const judged = judgeNights(rows)
    expect(judged[15].reasons).toContain("oxygen")
    expect(judged[17].reasons).toContain("breathing")
    expect(judged.filter(n => n.rough)).toHaveLength(2)
  })

  it("does not flag anything before there is a week of history", () => {
    const rows = steadyNights(5)
    rows[3] = { ...rows[3], spo2: 93.2, breathingRate: 17 }
    expect(judgeNights(rows).some(n => n.rough)).toBe(false)
  })

  it("ignores impossible zero oxygen and very short nights", () => {
    const rows = steadyNights(20)
    rows[16] = { ...rows[16], spo2: 0 }
    rows[18] = { ...rows[18], spo2: 90, sleepMinutes: 60 }
    expect(judgeNights(rows).some(n => n.rough)).toBe(false)
  })

  it("only talks to Emergy when something is notable", () => {
    const calm = summariseBreathing(steadyNights(30), day(29))
    expect(calm.notable).toBe(false)
    expect(breathingForModel(calm)).toBeNull()
    const rows = steadyNights(30)
    rows[29] = { ...rows[29], spo2: 92.4 }
    const s = summariseBreathing(rows, day(29))
    expect(s.notable).toBe(true)
    expect(breathingForModel(s)).toContain("not a diagnosis")
  })
})

describe("blood pressure trend", () => {
  const now = new Date("2026-12-30T12:00:00Z")
  const at = (daysAgo: number, hour = 8) => new Date(now.getTime() - daysAgo * 86_400_000 + (hour - 12) * 3_600_000)
  const hour = (d: Date) => d.getUTCHours()

  it("calls a clear rise rising and small moves stable", () => {
    const pts = [
      ...[20, 25, 30, 35, 40].map(d => ({ at: at(d), systolic: 118, diastolic: 76 })),
      ...[1, 4, 7, 10].map(d => ({ at: at(d), systolic: 126, diastolic: 80 })),
    ]
    expect(bloodPressureTrend(pts, now, hour).trend).toBe("rising")
    const flat = pts.map(p => ({ ...p, systolic: 120, diastolic: 77 }))
    expect(bloodPressureTrend(flat, now, hour).trend).toBe("stable")
  })

  it("stays unknown with too few readings", () => {
    const pts = [
      { at: at(20), systolic: 118, diastolic: 76 },
      { at: at(2), systolic: 130, diastolic: 85 },
    ]
    expect(bloodPressureTrend(pts, now, hour).trend).toBe("unknown")
  })

  it("splits morning and evening only when both have readings", () => {
    const pts = [
      ...[1, 3, 5, 20, 25, 30].map(d => ({ at: at(d, 8), systolic: 120, diastolic: 78 })),
      ...[2, 4, 6].map(d => ({ at: at(d, 20), systolic: 126, diastolic: 80 })),
    ]
    const r = bloodPressureTrend(pts, now, hour)
    expect(r.morning?.count).toBe(6)
    expect(r.evening?.count).toBe(3)
    const onlyMorning = bloodPressureTrend(pts.filter(p => p.at.getUTCHours() === 8), now, hour)
    expect(onlyMorning.morning).toBeNull()
  })
})

describe("day vs night heart rate", () => {
  const start = Date.UTC(2026, 11, 29, 22) / 1000
  const end = Date.UTC(2026, 11, 30, 6) / 1000
  const windows = [{ start: new Date(start * 1000), end: new Date(end * 1000) }]

  it("averages sleep samples at night and awake samples by day", () => {
    const night: HrSample[] = Array.from({ length: 20 }, (_, i) => [start + i * 600, 55, "sleep"])
    const dayS: HrSample[] = Array.from({ length: 20 }, (_, i) => [end + 3600 + i * 600, 75, "awake"])
    const row = heartRateDayNight(night, dayS, windows)!
    expect(row.night).toBe(55)
    expect(row.day).toBe(75)
  })

  it("leaves day empty when there are no daytime samples", () => {
    const night: HrSample[] = Array.from({ length: 20 }, (_, i) => [start + i * 600, 55, "sleep"])
    const row = heartRateDayNight(night, [], windows)!
    expect(row.day).toBeNull()
    expect(row.night).toBe(55)
  })
})
