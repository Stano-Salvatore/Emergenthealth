import { describe, it, expect } from "vitest"
import {
  stripEventEmoji, readableEventTitle, titleLooksLikeMeta, eventGlyphName,
  decodeHtmlEntities, cleanEventText, isDailySummaryTitle, displayEventTitle,
  detailEventTitle, cleanEventDescription,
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

describe("HTML entities in calendar titles", () => {
  it("decodes named entities used by phone calendars and RescueTime", () => {
    expect(decodeHtmlEntities("&nbsp;&nbsp;Calendar Summary")).toBe("\u00a0\u00a0Calendar Summary")
    expect(decodeHtmlEntities("Tea &amp; toast")).toBe("Tea & toast")
    expect(decodeHtmlEntities("a &lt;b&gt; c")).toBe("a <b> c")
    expect(decodeHtmlEntities("&quot;quoted&quot;")).toBe("\"quoted\"")
    expect(decodeHtmlEntities("it&#39;s")).toBe("it's")
    expect(decodeHtmlEntities("pad&#160;here")).toBe("pad\u00a0here")
  })

  it("decodes numeric and hex entities and leaves unknown ones alone", () => {
    expect(decodeHtmlEntities("&#160;")).toBe("\u00a0")
    expect(decodeHtmlEntities("&#xA0;")).toBe("\u00a0")
    expect(decodeHtmlEntities("&unknown;")).toBe("&unknown;")
  })

  it("collapses decoded whitespace so chips never print raw &nbsp;", () => {
    expect(cleanEventText("&nbsp;&nbsp;Calendar Summary You have no meetings")).toBe(
      "Calendar Summary You have no meetings",
    )
    expect(stripEventEmoji("&nbsp;📍&nbsp;Home")).toBe("Home")
    expect(readableEventTitle({ title: "&nbsp;&nbsp;Standup" })).toBe("Standup")
  })

  it("cleans descriptions the same way", () => {
    expect(cleanEventDescription("Line&nbsp;one<br>Line &amp; two")).toBe("Line one Line & two")
  })
})

describe("Daily summary digests", () => {
  const digest = {
    title: "&nbsp;&nbsp;Calendar Summary You have no meetings. RescueTime Summary: 2h productive",
    description: "You have no meetings today.",
  }

  it("detects Calendar Summary and RescueTime Summary after decoding", () => {
    expect(isDailySummaryTitle(digest.title)).toBe(true)
    expect(isDailySummaryTitle("RescueTime Summary — focus")).toBe(true)
    expect(isDailySummaryTitle("Standup")).toBe(false)
  })

  it("shortens Crafted chips to Daily summary and keeps the full title in detail", () => {
    expect(displayEventTitle(digest, true)).toBe("Daily summary")
    expect(detailEventTitle(digest, true)).toBe(
      "Calendar Summary You have no meetings. RescueTime Summary: 2h productive",
    )
  })

  it("leaves Original chips on the decoded stored title", () => {
    expect(displayEventTitle(digest, false)).toBe(
      "Calendar Summary You have no meetings. RescueTime Summary: 2h productive",
    )
  })

  it("shortens every Calendar Summary, including a 50m one that still has a calendar emoji", () => {
    const titled = { title: "🗓️ Calendar Summary You have 50m of meetings" }
    expect(isDailySummaryTitle(titled.title)).toBe(true)
    expect(isDailySummaryTitle("RescueTime&nbsp;Summary You have 50m")).toBe(true)
    expect(isDailySummaryTitle("Calendar<br>Summary You have 50m")).toBe(true)
    expect(readableEventTitle(titled)).toBe("Daily summary")
    expect(displayEventTitle(titled, true)).toBe("Daily summary")
    expect(detailEventTitle(titled, true)).toBe("Calendar Summary You have 50m of meetings")
    expect(displayEventTitle(titled, false)).toBe("🗓️ Calendar Summary You have 50m of meetings")
    expect(eventGlyphName(undefined, titled.title)).toBe("Calendar")
  })

  it("shortens a digest stored in the notes when the title is only a clock", () => {
    const event = {
      title: "📅 0:50",
      description: "🗓️ Calendar Summary You have 50m of meetings today. Bring notes.",
    }
    expect(isDailySummaryTitle(event.title)).toBe(false)
    expect(readableEventTitle(event)).toBe("Daily summary")
    expect(displayEventTitle(event, true)).toBe("Daily summary")
    expect(detailEventTitle(event, true)).toBe("Calendar Summary You have 50m of meetings today.")
    expect(eventGlyphName(undefined, event.title, event.description)).toBe("Calendar")
  })
})
