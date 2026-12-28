"use client"

import { format, parseISO } from "date-fns"
import { X } from "lucide-react"
import { displayEventTitle, cleanEventText } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import { parseEventDate, type CalendarEvent } from "@/lib/calendar-event-model"
import { EventGlyph } from "./EventGlyph"

export function OverflowSheet({
  title,
  events,
  crafted,
  onClose,
  onEventClick,
}: {
  title: string
  events: CalendarEvent[]
  crafted: boolean
  onClose: () => void
  onEventClick: (e: CalendarEvent) => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-4 pt-4 pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1.25rem))] sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-sm rounded-2xl border bg-card shadow-2xl shadow-black/40 p-4 space-y-2"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <h3 className="font-semibold text-sm">{title}</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-1 max-h-[60dvh] overflow-y-auto">
          {events.map(evt => {
            const v = eventVisual(evt, "chip", crafted)
            const start = evt.start ? parseEventDate(evt.start, evt.isAllDay) : null
            const end = evt.end && !evt.isAllDay ? parseISO(evt.end) : null
            return (
              <button
                key={evt.id}
                type="button"
                onClick={() => { onEventClick(evt); onClose() }}
                className={`w-full text-left rounded-lg px-2.5 py-2 ${v.className ?? ""}`}
                style={v.style}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {crafted && <EventGlyph event={evt} />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium truncate">{displayEventTitle(evt, crafted)}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {evt.isAllDay
                        ? "All day"
                        : start
                          ? `${format(start, "HH:mm")}${end ? ` – ${format(end, "HH:mm")}` : ""}`
                          : ""}
                      {evt.location ? ` · ${cleanEventText(evt.location)}` : ""}
                    </span>
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
