import { describe, it, expect } from "vitest"
import {
  DEFAULT_OVERLAY_FILTER, parseOverlayFilter, overlayFilterActive, eventPassesOverlayFilter,
  eventsForMonthGridCells,
} from "@/lib/calendar-overlay-filter"

describe("calendar overlay filter", () => {
  it("hides location check-ins by default and keeps reminders and daily summaries", () => {
    expect(DEFAULT_OVERLAY_FILTER).toEqual({ checkins: false, reminders: true, summaries: true })
    expect(overlayFilterActive(DEFAULT_OVERLAY_FILTER)).toBe(false)
    expect(eventPassesOverlayFilter({ kind: "checkin", title: "Home" }, DEFAULT_OVERLAY_FILTER)).toBe(false)
    expect(eventPassesOverlayFilter({ kind: "reminder", title: "Bins" }, DEFAULT_OVERLAY_FILTER)).toBe(true)
    expect(eventPassesOverlayFilter({ title: "Calendar Summary You have 50m" }, DEFAULT_OVERLAY_FILTER)).toBe(true)
  })

  it("fills missing keys from the defaults, and unknown JSON as the defaults", () => {
    expect(parseOverlayFilter(null)).toEqual(DEFAULT_OVERLAY_FILTER)
    expect(parseOverlayFilter("{")).toEqual(DEFAULT_OVERLAY_FILTER)
    expect(parseOverlayFilter(JSON.stringify({ reminders: false }))).toEqual({
      checkins: false, reminders: false, summaries: true,
    })
    expect(parseOverlayFilter(JSON.stringify({ checkins: true }))).toEqual({
      checkins: true, reminders: true, summaries: true,
    })
  })

  it("hides a kind only when its toggle is off", () => {
    const filter = { checkins: false, reminders: true, summaries: false }
    expect(overlayFilterActive(filter)).toBe(true)
    expect(overlayFilterActive({ checkins: true, reminders: true, summaries: true })).toBe(true)
    expect(eventPassesOverlayFilter({ kind: "checkin", title: "Home" }, filter)).toBe(false)
    expect(eventPassesOverlayFilter({ kind: "reminder", title: "Bins" }, filter)).toBe(true)
    expect(eventPassesOverlayFilter({ title: "Calendar Summary You have no meetings" }, filter)).toBe(false)
    expect(eventPassesOverlayFilter({
      title: "📅 0:50",
      description: "Calendar Summary You have 50m of meetings",
    }, filter)).toBe(false)
    expect(eventPassesOverlayFilter({ title: "Standup" }, filter)).toBe(true)
  })
})

describe("month grid digest filtering", () => {
  it("hides Daily summary rows from month cells and keeps the real events", () => {
    const kept = eventsForMonthGridCells([
      { title: "Calendar Summary You have 50m of meetings" },
      { title: "🗓️ Calendar Summary You have no meetings", description: null },
      { title: "Doučovanie - Lamač" },
      { title: "REX 1877" },
    ])
    expect(kept.map(e => e.title)).toEqual(["Doučovanie - Lamač", "REX 1877"])
  })

  it("still hides a digest whose title is only a clock and the notes carry the summary", () => {
    const kept = eventsForMonthGridCells([
      { title: "📅 0:50", description: "Calendar Summary You have 50m of meetings" },
      { title: "Pohovor Best Nanny" },
    ])
    expect(kept.map(e => e.title)).toEqual(["Pohovor Best Nanny"])
  })
})
