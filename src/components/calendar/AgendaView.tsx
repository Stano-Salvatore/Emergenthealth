"use client"

import { addDays, format, isToday } from "date-fns"
import { displayEventTitle } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import { eventCoversDay, parseEventDate, type CalendarEvent } from "@/lib/calendar-event-model"
import { EventGlyph } from "./EventGlyph"

export function AgendaView({ from, days, events, now, onEventClick, crafted }: {
  from: Date
  days: number
  events: CalendarEvent[]
  now: Date
  onEventClick: (e: CalendarEvent) => void
  crafted: boolean
}) {
  const dayList = Array.from({ length: days }, (_, i) => addDays(from, i))
  const nowMs = now.getTime()

  return (
    // shrink-0: this card used to be a column-flex child with overflow-hidden,
    // which let it shrink to the viewport and clip the rest of the fortnight
    // (the parent then had nothing left to scroll). Keep the radius clip, but
    // hold the content height so the page scroller can move through every day.
    <div className="w-full shrink-0 divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
      {dayList.map(day => {
        const items = events
          .filter(e => eventCoversDay(e, day))
          .sort((a, b) => {
            if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1
            return (a.start ?? "").localeCompare(b.start ?? "")
          })
        const today = isToday(day)
        return (
          <div key={day.toISOString()} className={`flex gap-3 px-3 py-2.5 ${today ? "bg-primary/5" : ""}`}>
            <div className="w-12 shrink-0 pt-0.5">
              <p className={`text-[10px] uppercase tracking-wide ${today ? "text-primary" : "text-muted-foreground"}`}>
                {format(day, "EEE")}
              </p>
              <p className={`text-lg leading-none font-semibold ${today ? "text-primary" : ""}`}>{format(day, "d")}</p>
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              {items.length === 0 ? (
                <p className="text-xs text-muted-foreground/60 pt-1">Nothing scheduled</p>
              ) : items.map(e => {
                const start = e.start ? parseEventDate(e.start, e.isAllDay) : null
                const past = start ? start.getTime() < nowMs : false
                return (
                  <button
                    key={e.id}
                    onClick={() => onEventClick(e)}
                    className={`w-full text-left flex items-baseline gap-2 rounded-lg px-2 py-1.5 hover:bg-secondary/60 transition-colors ${past ? "opacity-55" : ""}`}
                  >
                    {(() => {
                      const v = eventVisual(e, "accent", crafted)
                      return <span className={`w-1 self-stretch rounded-full shrink-0 ${v.className ?? ""}`} style={v.style} />
                    })()}
                    <span className="w-16 shrink-0 whitespace-nowrap text-[11px] font-mono text-muted-foreground">
                      {e.isAllDay ? "all day" : start ? format(start, "HH:mm") : ""}
                    </span>
                    <span className="text-sm min-w-0 flex-1 truncate">
                      {crafted ? (
                        <span className="flex items-center gap-1 min-w-0">
                          <EventGlyph event={e} />
                          <span className="truncate">{displayEventTitle(e, true)}</span>
                        </span>
                      ) : displayEventTitle(e, false)}
                    </span>
                    {e.source === "app" && (
                      <span className="text-[9px] uppercase tracking-wide text-muted-foreground/70 shrink-0">app</span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
