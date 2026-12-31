import { describe, it, expect } from "vitest"
import {
  swipeAction, initialAnchorDate, anchorAfterViewChange,
  timelineScrollHour, timelineScrollTop, selectedDayForMonth,
} from "@/lib/calendar-nav"

describe("swipeAction", () => {
  it("pages forward on a decisive left swipe", () => {
    expect(swipeAction(-120, 10)).toBe("next")
  })

  it("pages back on a decisive right swipe", () => {
    expect(swipeAction(120, -10)).toBe("prev")
  })

  it("ignores a drag that doesn't clear the distance threshold", () => {
    expect(swipeAction(-40, 0)).toBeNull()
    expect(swipeAction(55, 0)).toBeNull()
  })

  it("ignores a mostly-vertical drag — that's a scroll, not a page turn", () => {
    // Long horizontal travel, but the finger moved even further down.
    expect(swipeAction(-80, 200)).toBeNull()
    expect(swipeAction(70, -120)).toBeNull()
  })

  it("still fires on a gentle diagonal that stays clearly horizontal", () => {
    // 100 across, 40 down: past threshold and > 1.5× the vertical travel.
    expect(swipeAction(-100, 40)).toBe("next")
  })

  it("honours a custom threshold", () => {
    expect(swipeAction(-70, 0, 100)).toBeNull()
    expect(swipeAction(-120, 0, 100)).toBe("next")
  })
})

describe("3-day calendar anchor", () => {
  // Sunday 27 Dec 2026: the week starts Monday 21 Dec. Opening 3-day on
  // Monday–Wednesday hid today, which is the bug the phone screenshot caught.
  const sunday = new Date(2026, 11, 27, 9, 0, 0)
  const monday = new Date(2026, 11, 21)

  it("opens 3-day on today, not on Monday of the week", () => {
    const anchor = initialAnchorDate("3day", sunday)
    expect(anchor.getFullYear()).toBe(2026)
    expect(anchor.getMonth()).toBe(11)
    expect(anchor.getDate()).toBe(27)
  })

  it("still opens week view on Monday", () => {
    const anchor = initialAnchorDate("week", sunday)
    expect(anchor.getDate()).toBe(21)
  })

  it("moves a Monday 3-day window onto today when today is later that week", () => {
    const next = anchorAfterViewChange("3day", monday, sunday)
    expect(next.getDate()).toBe(27)
  })

  it("leaves a 3-day window that already includes today", () => {
    const friday = new Date(2026, 11, 25)
    const next = anchorAfterViewChange("3day", friday, sunday)
    expect(next.getDate()).toBe(25)
  })
})

describe("timeline scroll and month selection", () => {
  it("opens today one hour before now so the current-time line has context", () => {
    const now = new Date(2026, 11, 27, 16, 20, 0)
    expect(timelineScrollHour(now, true)).toBe(15)
    expect(timelineScrollTop(now, true, 56)).toBe(15 * 56)
  })

  it("does not scroll above midnight", () => {
    expect(timelineScrollHour(new Date(2026, 11, 27, 0, 10, 0), true)).toBe(0)
  })

  it("opens a non-today window at 07:00", () => {
    const now = new Date(2026, 11, 27, 16, 20, 0)
    expect(timelineScrollHour(now, false)).toBe(7)
  })

  it("opens above the first timed event or at working hours so morning events are never clipped", () => {
    const evening = new Date(2026, 11, 31, 19, 0, 0)
    expect(timelineScrollHour(evening, true, 9.5)).toBe(8)
    expect(timelineScrollHour(evening, true, 6.5)).toBe(5)
    expect(timelineScrollHour(evening, true, null)).toBe(8)
  })

  it("keeps the selected day when paging within the same month", () => {
    const month = new Date(2026, 11, 1)
    const selected = new Date(2026, 11, 27)
    const today = new Date(2026, 11, 28)
    expect(selectedDayForMonth(month, selected, today).getDate()).toBe(27)
  })

  it("lands on today when paging back to the current month", () => {
    const month = new Date(2026, 11, 1)
    const selected = new Date(2026, 10, 12)
    const today = new Date(2026, 11, 28)
    expect(selectedDayForMonth(month, selected, today).getDate()).toBe(28)
  })

  it("lands on the 1st when paging to a month that is not today", () => {
    const month = new Date(2027, 0, 1)
    const selected = new Date(2026, 11, 27)
    const today = new Date(2026, 11, 28)
    const next = selectedDayForMonth(month, selected, today)
    expect(next.getFullYear()).toBe(2027)
    expect(next.getMonth()).toBe(0)
    expect(next.getDate()).toBe(1)
  })
})
