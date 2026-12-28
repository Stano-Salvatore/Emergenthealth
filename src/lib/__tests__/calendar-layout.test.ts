import { describe, it, expect } from "vitest"
import {
  layoutDayEvents, layoutWeekRow, maxOverlapColumns, pillBudget,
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
