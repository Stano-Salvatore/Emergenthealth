// Overlay rows (check-ins, reminders, RescueTime digests) sit on the same
// timeline as meetings. The Crafted calendar lets each kind be hidden; the
// choice is remembered so a quiet month stays quiet.

import { isDailySummaryTitle } from "@/lib/calendar-event-label"

export const OVERLAY_FILTER_KEY = "calendar_overlay_filter"

export type OverlayFilter = {
  checkins: boolean
  reminders: boolean
  summaries: boolean
}

export const DEFAULT_OVERLAY_FILTER: OverlayFilter = {
  checkins: true,
  reminders: true,
  summaries: true,
}

export function parseOverlayFilter(raw: string | null | undefined): OverlayFilter {
  if (!raw) return { ...DEFAULT_OVERLAY_FILTER }
  try {
    const parsed = JSON.parse(raw) as Partial<OverlayFilter>
    return {
      checkins: parsed.checkins !== false,
      reminders: parsed.reminders !== false,
      summaries: parsed.summaries !== false,
    }
  } catch {
    return { ...DEFAULT_OVERLAY_FILTER }
  }
}

export function overlayFilterActive(filter: OverlayFilter): boolean {
  return !filter.checkins || !filter.reminders || !filter.summaries
}

export function eventPassesOverlayFilter(
  event: { kind?: string; title: string },
  filter: OverlayFilter,
): boolean {
  if (!filter.checkins && event.kind === "checkin") return false
  if (!filter.reminders && event.kind === "reminder") return false
  if (!filter.summaries && isDailySummaryTitle(event.title)) return false
  return true
}
