// Calendar chips used to print whatever the source stored as the title.
// Overlay rows prefix a raw emoji (`📍 Home`, `🔔 Bins`), and some phone
// calendars store a duration or a start time as the title with a calendar
// emoji in the middle (`13:06 📅 0:50`). Crafted strips those glyphs and
// draws a Lucide icon; Original keeps the stored title.
//
// Phone calendars and RescueTime also leak HTML (`&nbsp;`, `&amp;`) into
// titles, and RescueTime writes a long "Calendar Summary … RescueTime
// Summary …" digest. Decode and collapse before anything is shown; Crafted
// chips shorten the digest to "Daily summary" while the detail panel keeps
// the full decoded text.

const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu

const META_ONLY = /^[\d:.\s·–—-]+$/

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: "\u00a0",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
}

/** Decode named and numeric HTML entities without touching the DOM. */
export function decodeHtmlEntities(input: string): string {
  if (!input || input.indexOf("&") === -1) return input
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (full, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X"
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10)
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return full
      try {
        return String.fromCodePoint(code)
      } catch {
        return full
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? full
  })
}

/** Decode entities, turn leftover nbsp into spaces, and collapse whitespace. */
export function cleanEventText(input: string | null | undefined): string {
  if (!input) return ""
  return decodeHtmlEntities(input).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
}

export function stripEventEmoji(title: string): string {
  return cleanEventText(title).replace(EMOJI_RE, " ").replace(/\s+/g, " ").trim()
}

export function leadingEventEmoji(title: string): string | null {
  const m = cleanEventText(title).match(/^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/u)
  return m ? m[0] : null
}

/** True when the stored title is a clock, a duration, or empty after emoji. */
export function titleLooksLikeMeta(title: string): boolean {
  const stripped = stripEventEmoji(title)
  return stripped.length === 0 || META_ONLY.test(stripped)
}

/** RescueTime / phone-calendar digest rows, after entities are decoded. */
export function isDailySummaryTitle(title: string): boolean {
  const t = cleanEventText(title).toLowerCase()
  return t.includes("calendar summary") || t.includes("rescuetime summary")
}

/**
 * The words a chip should show. Prefer the stored title once emoji are gone;
 * if that leaves only a time or a duration, fall back to the first line of
 * the description, then the location, then the stripped title itself.
 */
export function readableEventTitle(event: {
  title: string
  description?: string | null
  location?: string | null
}): string {
  const stripped = stripEventEmoji(event.title)
  if (!titleLooksLikeMeta(event.title)) return stripped || cleanEventText(event.title) || "(No title)"
  const desc = cleanEventText(event.description?.replace(/<[^>]+>/g, " ")).split(/(?<=\.)\s|\n/)[0]
  if (desc) return desc
  const location = cleanEventText(event.location)
  if (location) return location
  return stripped || cleanEventText(event.title) || "(No title)"
}

/**
 * Chip / list label. Crafted shortens RescueTime digests to "Daily summary";
 * Original keeps the decoded stored title.
 */
export function displayEventTitle(
  event: { title: string; description?: string | null; location?: string | null },
  crafted: boolean,
): string {
  if (crafted && isDailySummaryTitle(event.title)) return "Daily summary"
  if (!crafted) return cleanEventText(event.title) || event.title.trim() || "(No title)"
  return readableEventTitle(event)
}

/** Full title for the detail panel — never shortened. */
export function detailEventTitle(
  event: { title: string; description?: string | null; location?: string | null },
  crafted: boolean,
): string {
  if (!crafted) return cleanEventText(event.title) || event.title.trim() || "(No title)"
  return readableEventTitle(event)
}

export function cleanEventDescription(description: string | null | undefined): string {
  if (!description) return ""
  return cleanEventText(description.replace(/<[^>]+>/g, " "))
}

export type EventGlyphKind =
  | "med" | "habit" | "reminder" | "workout" | "checkin" | "moment" | "focus" | "event"
  | string
  | undefined

export function eventGlyphName(kind: EventGlyphKind, title: string): "MapPin" | "Bell" | "Pill" | "Check" | "Dumbbell" | "Timer" | "Sparkles" | "Moon" | "Calendar" | "Clock" {
  if (kind === "checkin") return "MapPin"
  if (kind === "reminder") return "Bell"
  if (kind === "med") return "Pill"
  if (kind === "habit") return "Check"
  if (kind === "workout") return "Dumbbell"
  if (kind === "focus") return "Timer"
  if (kind === "moment") return "Sparkles"
  if (isDailySummaryTitle(title)) return "Calendar"
  const emoji = leadingEventEmoji(title)
  if (emoji === "📍" || emoji === "🏠" || emoji === "🏢") return "MapPin"
  if (emoji === "🔔") return "Bell"
  if (emoji === "💊") return "Pill"
  if (emoji === "✅") return "Check"
  if (emoji === "🏃" || emoji === "🚴") return "Dumbbell"
  if (emoji === "🎯") return "Timer"
  if (emoji === "😴" || emoji === "🌙" || emoji === "🛏️") return "Moon"
  if (titleLooksLikeMeta(title)) return "Clock"
  if (emoji === "📅" || emoji === "🗓️") return "Calendar"
  return "Calendar"
}
