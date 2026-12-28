// Overlay rows (check-ins, reminders, RescueTime digests) sit on the same
// timeline as meetings. The Crafted calendar lets each kind be hidden; the
// choice is remembered so a quiet month stays quiet. Location check-ins start
// off — a Samsung-style month is titles, not a dot for every place ping.

import { isDailySummaryEvent } from "@/lib/calendar-event-label"

// v2 so a phone that already saved the previous defaults (check-ins on)
// picks up the quiet Samsung-style month instead of keeping the old choice.
export const OVERLAY_FILTER_KEY = "calendar_overlay_filter_v2"

export type OverlayFilter = {
  checkins: boolean
  reminders: boolean
  summaries: boolean
}

export const DEFAULT_OVERLAY_FILTER: OverlayFilter = {
  checkins: false,
  reminders: true,
  summaries: true,
}

export function parseOverlayFilter(raw: string | null | undefined): OverlayFilter {
  if (!raw) return { ...DEFAULT_OVERLAY_FILTER }
  try {
    const parsed = JSON.parse(raw) as Partial<OverlayFilter>
    return {
      checkins: typeof parsed.checkins === "boolean" ? parsed.checkins : DEFAULT_OVERLAY_FILTER.checkins,
      reminders: typeof parsed.reminders === "boolean" ? parsed.reminders : DEFAULT_OVERLAY_FILTER.reminders,
      summaries: typeof parsed.summaries === "boolean" ? parsed.summaries : DEFAULT_OVERLAY_FILTER.summaries,
    }
  } catch {
    return { ...DEFAULT_OVERLAY_FILTER }
  }
}

/** True when the saved choice differs from the default, so the header dot means "you changed this". */
export function overlayFilterActive(filter: OverlayFilter): boolean {
  return filter.checkins !== DEFAULT_OVERLAY_FILTER.checkins
    || filter.reminders !== DEFAULT_OVERLAY_FILTER.reminders
    || filter.summaries !== DEFAULT_OVERLAY_FILTER.summaries
}

export function eventPassesOverlayFilter(
  event: { kind?: string; title: string; description?: string | null },
  filter: OverlayFilter,
): boolean {
  if (!filter.checkins && event.kind === "checkin") return false
  if (!filter.reminders && event.kind === "reminder") return false
  if (!filter.summaries && isDailySummaryEvent(event)) return false
  return true
}

/**
 * Month cells stay readable by leaving RescueTime / Calendar Summary
 * digests out of the grid. Day, 3-day, Week, Agenda, and the tap-a-day
 * sheet still show them unless the overlay toggle is off.
 */
export function eventsForMonthGridCells<T extends { title: string; description?: string | null }>(
  events: T[],
): T[] {
  return events.filter(event => !isDailySummaryEvent(event))
}
