import { describe, it, expect } from "vitest"
import {
  DEFAULT_OVERLAY_FILTER, parseOverlayFilter, overlayFilterActive, eventPassesOverlayFilter,
} from "@/lib/calendar-overlay-filter"

describe("calendar overlay filter", () => {
  it("keeps check-ins, reminders and daily summaries visible by default", () => {
    expect(DEFAULT_OVERLAY_FILTER).toEqual({ checkins: true, reminders: true, summaries: true })
    expect(overlayFilterActive(DEFAULT_OVERLAY_FILTER)).toBe(false)
  })

  it("treats missing keys as on, and unknown JSON as the defaults", () => {
    expect(parseOverlayFilter(null)).toEqual(DEFAULT_OVERLAY_FILTER)
    expect(parseOverlayFilter("{")).toEqual(DEFAULT_OVERLAY_FILTER)
    expect(parseOverlayFilter(JSON.stringify({ reminders: false }))).toEqual({
      checkins: true, reminders: false, summaries: true,
    })
  })

  it("hides a kind only when its toggle is off", () => {
    const filter = { checkins: false, reminders: true, summaries: false }
    expect(overlayFilterActive(filter)).toBe(true)
    expect(eventPassesOverlayFilter({ kind: "checkin", title: "Home" }, filter)).toBe(false)
    expect(eventPassesOverlayFilter({ kind: "reminder", title: "Bins" }, filter)).toBe(true)
    expect(eventPassesOverlayFilter({ title: "Calendar Summary You have no meetings" }, filter)).toBe(false)
    expect(eventPassesOverlayFilter({ title: "Standup" }, filter)).toBe(true)
  })
})
