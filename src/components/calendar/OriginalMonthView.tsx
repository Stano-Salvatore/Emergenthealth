"use client"

import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  format, isToday, parseISO,
} from "date-fns"
import { displayEventTitle } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import { eventCoversDay, type CalendarEvent } from "@/lib/calendar-event-model"

export function OriginalMonthView({ currentMonth, events, onEventClick, onDayClick }: {
  currentMonth: Date
  events: CalendarEvent[]
  onEventClick: (e: CalendarEvent) => void
  onDayClick?: (day: Date) => void
}) {
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

  function eventsOnDay(day: Date) {
    return events.filter(e => eventCoversDay(e, day))
  }

  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  return (
    <div className="flex-1 overflow-auto rounded-xl border bg-card flex flex-col">
      <div className="grid grid-cols-7 border-b flex-shrink-0">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
          <div key={i} className={`py-2.5 text-center text-xs font-semibold uppercase tracking-wider
            ${i >= 5 ? "text-muted-foreground/50" : "text-muted-foreground/70"}`}>{d}</div>
        ))}
      </div>

      <div className="flex-1 grid" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }}>
        {weeks.map((week, wi) => (
          <div key={wi} className="grid grid-cols-7 border-b last:border-b-0">
            {week.map((day, di) => {
              const inMonth = day.getMonth() === currentMonth.getMonth()
              const today = isToday(day)
              const isWeekend = di >= 5
              const dayEvents = eventsOnDay(day)
              return (
                <div key={di}
                  onClick={onDayClick ? () => onDayClick(day) : undefined}
                  className={`border-r last:border-r-0 p-1.5 min-h-[90px] transition-colors
                  ${today ? "bg-primary/[0.05]" : isWeekend ? "bg-secondary/20" : ""}
                  ${!inMonth ? "opacity-35" : ""} ${onDayClick ? "cursor-pointer hover:bg-secondary/30" : ""}`}>
                  <div className={`w-7 h-7 flex items-center justify-center rounded-full mb-1 text-[13px] font-semibold select-none
                    ${today ? "bg-primary text-white shadow-sm shadow-primary/40" : isWeekend ? "text-muted-foreground/60" : "text-foreground/80"}`}>
                    {format(day, "d")}
                  </div>
                  <div className="space-y-0.5">
                    {dayEvents.slice(0, 3).map(evt => {
                      const v = eventVisual(evt, "chip", false)
                      return (
                        <button key={evt.id} onClick={e => { e.stopPropagation(); onEventClick(evt) }}
                          className={`w-full text-left text-[11px] font-medium px-1.5 py-[3px] rounded-[4px] truncate transition-all hover:brightness-110 ${v.className ?? "text-foreground/90"}`}
                          style={v.style}>
                          {!evt.isAllDay && evt.start && (
                            <span className="opacity-60 mr-1 font-normal">{format(parseISO(evt.start), "H:mm")}</span>
                          )}
                          {displayEventTitle(evt, false)}
                        </button>
                      )
                    })}
                    {dayEvents.length > 3 && (
                      <p className="text-[10px] text-muted-foreground pl-1">+{dayEvents.length - 3} more</p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
