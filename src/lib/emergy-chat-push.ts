/**
 * Which notifications are Emergy talking, and so arrive on Android as a
 * conversation you can answer. Shared by the server (push) and the phone
 * (scheduled nudges).
 */

/** These crons write their own line into the chat once the push is delivered. */
const SAVED_TAGS = new Set([
  "anomaly-watch", "correlation-watch", "cycle-heads-up", "weekly-review",
  "med-followup", "monthly-drift", "quiet-source", "wind-down",
])

/** Reminders with their own one-tap actions stay ordinary notifications. */
const NOT_CHAT = /^(med-reminder|habit-|reminder-)/

/** Drops leading and trailing emoji from a notification line. */
export function stripEmoji(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function chatLine(title: string, body: string, keepTitle: boolean): string {
  const t = stripEmoji(title)
  const b = stripEmoji(body)
  if (!b) return t
  if (!keepTitle || !t || /^emergy$/i.test(t)) return b
  return /[.?:]$/.test(t) ? `${t} ${b}` : `${t}: ${b}`
}

export function chatPush(p: { title: string; body: string; tag?: string; url?: string }): { chat: string; saved: boolean } | null {
  const tag = p.tag ?? ""
  if (NOT_CHAT.test(tag)) return null
  const saved = SAVED_TAGS.has(tag) || stripEmoji(p.title).toLowerCase() === "emergy"
  // The evening prompt is sometimes saved by its cron; the bubble route checks.
  const chat = chatLine(p.title, p.body, !saved && tag !== "evening-reflection")
  return chat ? { chat, saved } : null
}
