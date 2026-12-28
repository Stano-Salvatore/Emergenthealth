"use client"

import { format, parseISO } from "date-fns"
import { Plus } from "lucide-react"
import { displayEventTitle, cleanEventText } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import { eventsOnDay, parseEventDate, type CalendarEvent } from "@/lib/calendar-event-model"
import { EventGlyph } from "./EventGlyph"

export function DayAgendaList({
  day,
  events,
  crafted,
  onEventClick,
  onAdd,
}: {
  day: Date
  events: CalendarEvent[]
  crafted: boolean
  onEventClick: (e: CalendarEvent) => void
  onAdd: () => void
}) {
  const items = eventsOnDay(events, day)

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-border/60">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {format(day, "EEEE")}
          </p>
          <p className="text-sm font-semibold">{format(day, "d MMMM")}</p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/50"
        >
          <Plus className="h-3.5 w-3.5" />
          Add event
        </button>
      </div>
      {items.length === 0 ? (
        <p className="px-3 py-4 text-sm text-muted-foreground">Nothing scheduled</p>
      ) : (
        <ul className="divide-y divide-border/50">
          {items.map(evt => {
            const v = eventVisual(evt, "accent", crafted)
            const start = evt.start ? parseEventDate(evt.start, evt.isAllDay) : null
            const end = evt.end && !evt.isAllDay ? parseISO(evt.end) : null
            const location = cleanEventText(evt.location)
            return (
              <li key={evt.id}>
                <button
                  type="button"
                  onClick={() => onEventClick(evt)}
                  className="w-full text-left flex items-stretch gap-2.5 px-3 py-2.5 hover:bg-secondary/40 transition-colors"
                >
                  <span className={`w-1 rounded-full shrink-0 ${v.className ?? ""}`} style={v.style} />
                  <span className="w-16 shrink-0 whitespace-nowrap pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {evt.isAllDay ? "All day" : start ? format(start, "HH:mm") : ""}
                    {!evt.isAllDay && end && (
                      <span className="block text-[10px] opacity-70">{format(end, "HH:mm")}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 min-w-0">
                      {crafted && <EventGlyph event={evt} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                      <span className="text-sm font-medium truncate">{displayEventTitle(evt, crafted)}</span>
                    </span>
                    {location && (
                      <span className="block text-[11px] text-muted-foreground truncate mt-0.5">{location}</span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
