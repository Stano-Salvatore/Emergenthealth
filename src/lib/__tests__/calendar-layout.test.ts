import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import {
  columnLaneCount, dedupeIdenticalMonthEvents, layoutDayEvents, layoutWeekRow,
  maxOverlapColumns, pillBudget,
} from "@/lib/calendar-layout"

const day = new Date(2026, 11, 27)

function ev(id: string, start: string, end: string) {
  return { id, start, end }
}

describe("maxOverlapColumns", () => {
  it("caps phone timelines so titles stay readable", () => {
    expect(maxOverlapColumns("week", true)).toBe(1)
    expect(maxOverlapColumns("3day", true)).toBe(2)
    expect(maxOverlapColumns("day", true)).toBe(3)
  })
})

describe("layoutDayEvents overflow", () => {
  it("places two overlapping events side by side when two columns are allowed", () => {
    const { placed, overflow } = layoutDayEvents([
      ev("a", "2026-12-27T16:00:00", "2026-12-27T17:00:00"),
      ev("b", "2026-12-27T16:15:00", "2026-12-27T17:15:00"),
    ], day, 2)
    expect(placed).toHaveLength(2)
    expect(overflow).toHaveLength(0)
    expect(placed[0].widthPct).toBe(50)
    expect(placed[1].widthPct).toBe(50)
  })

  it("keeps one readable week chip and parks the rest in +N", () => {
    const { placed, overflow } = layoutDayEvents([
      ev("a", "2026-12-27T16:00:00", "2026-12-27T18:00:00"),
      ev("b", "2026-12-27T16:10:00", "2026-12-27T17:00:00"),
      ev("c", "2026-12-27T16:20:00", "2026-12-27T17:30:00"),
    ], day, 1)
    expect(placed).toHaveLength(1)
    expect(overflow).toHaveLength(1)
    expect(overflow[0].events.map(e => e.id).sort()).toEqual(["b", "c"])
    expect(placed[0].widthPct).toBe(100)
  })

  it("parks extra overlapping events in a +N overflow chip", () => {
    const { placed, overflow } = layoutDayEvents([
      ev("a", "2026-12-27T16:00:00", "2026-12-27T18:00:00"),
      ev("b", "2026-12-27T16:10:00", "2026-12-27T17:00:00"),
      ev("c", "2026-12-27T16:20:00", "2026-12-27T17:30:00"),
      ev("d", "2026-12-27T16:30:00", "2026-12-27T17:10:00"),
    ], day, 2)
    expect(placed).toHaveLength(1)
    expect(overflow).toHaveLength(1)
    expect(overflow[0].events.map(e => e.id).sort()).toEqual(["b", "c", "d"])
    expect(placed[0].widthPct).toBe(50)
    expect(overflow[0].widthPct).toBe(50)
  })

  it("still lays out non-overlapping events full width", () => {
    const { placed, overflow } = layoutDayEvents([
      ev("a", "2026-12-27T09:00:00", "2026-12-27T10:00:00"),
      ev("b", "2026-12-27T11:00:00", "2026-12-27T12:00:00"),
    ], day, 2)
    expect(placed).toHaveLength(2)
    expect(overflow).toHaveLength(0)
    expect(placed.every(p => p.widthPct === 100)).toBe(true)
  })
})

function allday(id: string, start: string, end: string) {
  return { id, start, end, isAllDay: true }
}

describe("layoutWeekRow multi-day bars", () => {
  // Monday 28 Dec 2026 through Sunday 3 Jan 2027.
  const week = new Date(2026, 11, 28)

  it("draws one continuous bar for a stay that runs through the whole week", () => {
    const { spans, singles } = layoutWeekRow([
      allday("adrianka", "2026-12-22", "2027-01-05"),
    ], week)
    expect(singles.every(col => col.length === 0)).toBe(true)
    expect(spans).toHaveLength(1)
    expect(spans[0]).toMatchObject({
      startCol: 0, spanCols: 7, lane: 0, starts: false, ends: false,
    })
  })

  it("stacks an overlapping trip on the next lane and keeps a birthday in its day", () => {
    const { spans, singles } = layoutWeekRow([
      allday("adrianka", "2026-12-22", "2027-01-05"),
      allday("casta", "2026-12-31", "2027-01-02"),
      allday("fio", "2026-12-28", "2026-12-29"),
    ], week)
    const byId = Object.fromEntries(spans.map(s => [s.event.id, s]))
    expect(byId.adrianka).toMatchObject({ startCol: 0, spanCols: 7, lane: 0, starts: false, ends: false })
    // Thu 31 Dec + Fri 1 Jan, both ends rounded.
    expect(byId.casta).toMatchObject({ startCol: 3, spanCols: 2, lane: 1, starts: true, ends: true })
    expect(singles[0].map(e => e.id)).toEqual(["fio"])
    expect(singles.slice(1).every(col => col.length === 0)).toBe(true)
  })

  it("shares a lane when two trips don't overlap, and rounds only the real ends", () => {
    const { spans } = layoutWeekRow([
      allday("mon", "2026-12-28", "2026-12-30"),
      allday("fri", "2027-01-01", "2027-01-03"),
    ], week)
    expect(spans.map(s => s.lane)).toEqual([0, 0])
    expect(spans[0]).toMatchObject({ startCol: 0, spanCols: 2, starts: true, ends: true })
    expect(spans[1]).toMatchObject({ startCol: 4, spanCols: 2, starts: true, ends: true })
  })

  it("splits a weekend stay across the week boundary with square caps on the cut", () => {
    const prev = new Date(2026, 11, 21)
    const event = allday("stay", "2026-12-27", "2026-12-29")
    const before = layoutWeekRow([event], prev).spans[0]
    const after = layoutWeekRow([event], week).spans[0]
    expect(before).toMatchObject({ startCol: 6, spanCols: 1, starts: true, ends: false })
    expect(after).toMatchObject({ startCol: 0, spanCols: 1, starts: false, ends: true })
  })
})

describe("per-day month slot packing", () => {
  // Monday 30 Nov 2026 through Sunday 6 Dec 2026 — the row in the bug report.
  const week = new Date(2026, 10, 30)

  it("lets a day with no spanning bars keep its own pills under the date", () => {
    const { spans, singles } = layoutWeekRow([
      allday("stay-a", "2026-12-03", "2026-12-05"),
      allday("adrianka", "2026-12-03", "2026-12-05"),
      allday("stay-b", "2026-12-03", "2026-12-05"),
      allday("casta", "2026-12-04", "2026-12-07"),
      { id: "fio", title: "Fio's birthday", start: "2026-12-01", end: "2026-12-02", isAllDay: true },
      { id: "lamac", title: "Doučovanie - Lamač", start: "2026-12-01T16:00:00", end: "2026-12-01T17:00:00", isAllDay: false },
    ], week)
    // Tue 1 Dec is column 1; Thu 3 Dec is column 3.
    expect(columnLaneCount(spans, 1)).toBe(0)
    expect(columnLaneCount(spans, 2)).toBe(0)
    expect(columnLaneCount(spans, 3)).toBeGreaterThanOrEqual(3)
    expect(singles[1].map(e => e.id)).toEqual(["fio", "lamac"])
    // A short row that used to hide Dec 1 behind the week's four lanes still
    // has room for those two titles once the day packs on its own.
    expect(pillBudget(72, columnLaneCount(spans, 1), singles[1].length).shown).toBe(2)
    expect(pillBudget(72, 4, singles[1].length)).toEqual({ shown: 0, extra: 2, lines: 1 })
  })

  it("starts singles under the lowest bar that actually covers that column", () => {
    const { spans } = layoutWeekRow([
      allday("adrianka", "2026-12-03", "2026-12-05"),
      allday("casta", "2026-12-05", "2026-12-07"),
    ], week)
    expect(columnLaneCount(spans, 3)).toBe(1) // Thu 3 Dec: Adrianka only
    expect(columnLaneCount(spans, 5)).toBe(1) // Sat 5 Dec: Častá shares the free lane
    expect(columnLaneCount(spans, 0)).toBe(0)
  })
})

describe("dedupeIdenticalMonthEvents", () => {
  it("keeps one copy when the same title and exact start/end arrive twice", () => {
    const kept = dedupeIdenticalMonthEvents([
      { id: "g", title: "Stay at Erika", start: "2026-12-03", end: "2026-12-05", isAllDay: true },
      { id: "d", title: "Stay at Erika", start: "2026-12-03", end: "2026-12-05", isAllDay: true },
      { id: "other", title: "Adrianka", start: "2026-12-03", end: "2026-12-05", isAllDay: true },
    ])
    expect(kept.map(e => e.id)).toEqual(["g", "other"])
  })

  it("does not collapse two stays that share a title but not the dates", () => {
    const kept = dedupeIdenticalMonthEvents([
      { id: "a", title: "Stay at Erika", start: "2026-12-03", end: "2026-12-05", isAllDay: true },
      { id: "b", title: "Stay at Erika", start: "2026-12-10", end: "2026-12-12", isAllDay: true },
    ])
    expect(kept).toHaveLength(2)
  })
})

describe("pillBudget", () => {
  it("wraps pills to two lines when the cell can hold every event that way", () => {
    expect(pillBudget(100, 0, 2)).toEqual({ shown: 2, extra: 0, lines: 2 })
  })

  it("drops to one line before it hides a title, then reports +N", () => {
    expect(pillBudget(100, 0, 5)).toEqual({ shown: 5, extra: 0, lines: 1 })
    expect(pillBudget(100, 0, 8)).toEqual({ shown: 4, extra: 4, lines: 1 })
  })

  it("shows nothing but +N when the lanes already fill the row", () => {
    expect(pillBudget(48, 1, 3)).toEqual({ shown: 0, extra: 3, lines: 1 })
  })
})

describe("Crafted month grid overflow chip", () => {
  it("never draws +N beside the date number", () => {
    const src = readFileSync("src/components/calendar/CraftedMonthGrid.tsx", "utf8")
    expect(src).not.toMatch(/budget\.shown === 0/)
    expect(src).toMatch(/columnLaneCount/)
    expect(src).toMatch(/\+\{budget\.extra\}/)
  })
})

describe("Crafted calendar mobile chrome", () => {
  it("insets the month grid and draws left and right borders on a phone", () => {
    const src = readFileSync("src/components/calendar/CraftedMonthGrid.tsx", "utf8")
    expect(src).toMatch(/mx-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/)
    expect(src).not.toMatch(/lg:rounded-xl lg:border lg:border-border/)
  })

  it("keeps calendar sheets above the Android system bar", () => {
    const pad = /max\(1\.75rem,\s*calc\(env\(safe-area-inset-bottom\)\s*\+\s*1\.25rem\)\)/
    expect(readFileSync("src/components/calendar/EventDetail.tsx", "utf8")).toMatch(pad)
    expect(readFileSync("src/components/calendar/DaySheet.tsx", "utf8")).toMatch(pad)
    expect(readFileSync("src/components/calendar/NewEventSheet.tsx", "utf8")).toMatch(pad)
    expect(readFileSync("src/components/calendar/OverflowSheet.tsx", "utf8")).toMatch(pad)
  })
})
