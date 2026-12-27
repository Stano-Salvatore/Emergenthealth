// Calendar chips used to print whatever the source stored as the title.
// Overlay rows prefix a raw emoji (`📍 Home`, `🔔 Bins`), and some phone
// calendars store a duration or a start time as the title with a calendar
// emoji in the middle (`13:06 📅 0:50`). Crafted strips those glyphs and
// draws a Lucide icon; Original keeps the stored title.

const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu

const META_ONLY = /^[\d:.\s·–—-]+$/

export function stripEventEmoji(title: string): string {
  return title.replace(EMOJI_RE, " ").replace(/\s+/g, " ").trim()
}

export function leadingEventEmoji(title: string): string | null {
  const m = title.trim().match(/^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/u)
  return m ? m[0] : null
}

/** True when the stored title is a clock, a duration, or empty after emoji. */
export function titleLooksLikeMeta(title: string): boolean {
  const stripped = stripEventEmoji(title)
  return stripped.length === 0 || META_ONLY.test(stripped)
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
  if (!titleLooksLikeMeta(event.title)) return stripped || event.title.trim() || "(No title)"
  const desc = event.description?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(/(?<=\.)\s|\n/)[0]
  if (desc) return desc
  if (event.location?.trim()) return event.location.trim()
  return stripped || event.title.trim() || "(No title)"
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
