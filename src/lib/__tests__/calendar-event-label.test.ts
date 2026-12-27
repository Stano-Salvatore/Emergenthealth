import { describe, it, expect } from "vitest"
import {
  stripEventEmoji, readableEventTitle, titleLooksLikeMeta, eventGlyphName,
} from "@/lib/calendar-event-label"

describe("calendar event labels", () => {
  it("strips overlay and inline emoji so the chip can show the words", () => {
    expect(stripEventEmoji("📍 Home")).toBe("Home")
    expect(stripEventEmoji("13:06 📅 0:50")).toBe("13:06 0:50")
    expect(stripEventEmoji("🔔 Bins")).toBe("Bins")
  })

  it("treats a duration or a clock as meta, not as a title", () => {
    expect(titleLooksLikeMeta("🕐 8:55")).toBe(true)
    expect(titleLooksLikeMeta("13:06 📅 0:50")).toBe(true)
    expect(titleLooksLikeMeta("Standup")).toBe(false)
  })

  it("falls back to the description when the title is only a time", () => {
    expect(readableEventTitle({
      title: "13:06 📅 0:50",
      description: "Adriatic ferry",
    })).toBe("Adriatic ferry")
    expect(readableEventTitle({ title: "📍 Home" })).toBe("Home")
  })

  it("picks a Lucide glyph from the overlay kind or the leftover emoji", () => {
    expect(eventGlyphName("checkin", "📍 Home")).toBe("MapPin")
    expect(eventGlyphName(undefined, "13:06 📅 0:50")).toBe("Clock")
    expect(eventGlyphName("reminder", "🔔 Bins")).toBe("Bell")
  })
})
