"use client"

import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  format, isToday, isSameDay, isSameMonth,
} from "date-fns"
import { eventVisual } from "@/lib/calendar-colors"
import { eventsOnDay, type CalendarEvent } from "@/lib/calendar-event-model"
import { DayAgendaList } from "./DayAgendaList"

const MAX_MARKS = 4

export function MonthSplitView({
  currentMonth,
  selectedDay,
  events,
  crafted,
  onSelectDay,
  onEventClick,
  onAdd,
}: {
  currentMonth: Date
  selectedDay: Date
  events: CalendarEvent[]
  crafted: boolean
  onSelectDay: (day: Date) => void
  onEventClick: (e: CalendarEvent) => void
  onAdd: () => void
}) {
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd })
  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="grid grid-cols-7 border-b">
          {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d, i) => (
            <div
              key={d}
              className={`py-2 text-center text-[10px] font-semibold uppercase tracking-wider
                ${i >= 5 ? "text-muted-foreground/50" : "text-muted-foreground/70"}`}
            >
              {d}
            </div>
          ))}
        </div>
        <div>
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7 border-b last:border-b-0">
              {week.map(day => {
                const inMonth = isSameMonth(day, currentMonth)
                const today = isToday(day)
                const selected = isSameDay(day, selectedDay)
                const dayEvents = eventsOnDay(events, day)
                const marks = dayEvents.slice(0, MAX_MARKS)
                const extra = dayEvents.length - marks.length
                return (
                  <button
                    key={day.toISOString()}
                    type="button"
                    onClick={() => onSelectDay(day)}
                    className={`min-h-[52px] px-0.5 py-1.5 flex flex-col items-center gap-1 transition-colors
                      ${!inMonth ? "opacity-35" : ""}
                      ${selected ? "bg-primary/10" : "hover:bg-secondary/30"}`}
                  >
                    <span
                      className={`h-8 w-8 flex items-center justify-center rounded-full text-[13px] font-semibold select-none
                        ${today && selected ? "bg-primary text-primary-foreground ring-2 ring-primary/40"
                          : today ? "ring-2 ring-primary text-primary"
                          : selected ? "bg-primary text-primary-foreground"
                          : "text-foreground/85"}`}
                    >
                      {format(day, "d")}
                    </span>
                    <span className="flex items-center justify-center gap-0.5 min-h-[8px]">
                      {marks.map(evt => {
                        const v = eventVisual(evt, "dot", crafted)
                        return (
                          <span
                            key={evt.id}
                            className={`h-1.5 w-1.5 rounded-full ${v.className ?? ""}`}
                            style={v.style}
                          />
                        )
                      })}
                      {extra > 0 && (
                        <span className="text-[9px] leading-none text-muted-foreground tabular-nums">+{extra}</span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <DayAgendaList
        day={selectedDay}
        events={events}
        crafted={crafted}
        onEventClick={onEventClick}
        onAdd={onAdd}
      />
    </div>
  )
}
