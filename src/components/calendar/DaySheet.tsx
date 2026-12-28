"use client"

import { DayAgendaList } from "./DayAgendaList"
import type { CalendarEvent } from "@/lib/calendar-event-model"

/** The day's full agenda, so the month grid can stay full height. */
export function DaySheet({
  day,
  events,
  crafted,
  onClose,
  onEventClick,
  onAdd,
}: {
  day: Date
  events: CalendarEvent[]
  crafted: boolean
  onClose: () => void
  onEventClick: (e: CalendarEvent) => void
  onAdd: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div
        role="dialog"
        aria-label="Day agenda"
        className="relative flex max-h-[78dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border bg-background shadow-2xl"
        style={{ paddingBottom: "max(1.75rem, calc(env(safe-area-inset-bottom) + 1.25rem))" }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2 pb-1">
          <div className="h-1 w-10 rounded-full bg-border" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <DayAgendaList
            day={day}
            events={events}
            crafted={crafted}
            onEventClick={onEventClick}
            onAdd={onAdd}
          />
        </div>
      </div>
    </div>
  )
}
