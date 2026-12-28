import { describe, it, expect } from "vitest"
import { layoutDayEvents, maxOverlapColumns } from "@/lib/calendar-layout"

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
