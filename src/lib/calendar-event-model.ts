import { addDays, parseISO } from "date-fns"
import type { Repeat } from "@/lib/recurrence"

export interface CalendarEvent {
  id: string
  title: string
  description: string | null
  location: string | null
  start: string | null
  end: string | null
  isAllDay: boolean
  url: string | null
  color?: string | null
  source?: "google" | "device" | "app"
  /** Set on overlay items — what part of the app produced this. */
  kind?: string
  /** App-owned events: enough to edit or delete from the detail panel. */
  eventId?: string
  occurrence?: string
  repeat?: Repeat | null
  repeatUntil?: string | null
  alertMinutes?: number | null
  /** Overlay reminders: the row, so the panel can tick it. */
  reminderId?: string
}

export function parseEventDate(dateStr: string, isAllDay: boolean): Date {
  // Take only the date part so both "2026-07-25" and a full ISO string
  // ("2026-07-25T00:00:00.000Z", as device all-day events used to send) parse
  // to local midnight rather than an Invalid Date.
  if (isAllDay) return new Date(dateStr.slice(0, 10) + "T00:00:00")
  return parseISO(dateStr)
}

function dayKey(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Whether a (possibly multi-day) event covers the given day. */
export function eventCoversDay(e: CalendarEvent, day: Date): boolean {
  if (!e.start) return false
  const start = parseEventDate(e.start, e.isAllDay)
  const d = dayKey(day)
  if (!e.end) return dayKey(start) === d
  let end = parseEventDate(e.end, e.isAllDay)
  // All-day end is exclusive (midnight after the last day), so step back one.
  if (e.isAllDay) end = addDays(end, -1)
  return d >= dayKey(start) && d <= dayKey(end)
}

export function eventsOnDay(events: CalendarEvent[], day: Date): CalendarEvent[] {
  return events
    .filter(e => eventCoversDay(e, day))
    .sort((a, b) => {
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1
      return (a.start ?? "").localeCompare(b.start ?? "")
    })
}
