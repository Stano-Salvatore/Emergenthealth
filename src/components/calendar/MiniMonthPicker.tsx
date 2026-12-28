"use client"

import { useState } from "react"
import {
  addMonths, subMonths, startOfMonth, startOfWeek, endOfMonth, endOfWeek,
  eachDayOfInterval, format, isToday, isSameDay, isSameMonth,
} from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"

export function MiniMonthPicker({ initial, selected, onPick }: {
  initial: Date
  selected: Date
  onPick: (day: Date) => void
}) {
  const [month, setMonth] = useState(() => startOfMonth(initial))
  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
  const gridEnd = endOfWeek(endOfMonth(month), { weekStartsOn: 1 })
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

  return (
    <div className="absolute left-0 top-full mt-2 z-40 w-64 rounded-2xl border border-border bg-background shadow-xl shadow-black/30 p-3">
      <div className="flex items-center justify-between mb-2">
        <button onClick={() => setMonth(m => subMonths(m, 1))} aria-label="Previous month"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-semibold">{format(month, "MMMM yyyy")}</span>
        <button onClick={() => setMonth(m => addMonths(m, 1))} aria-label="Next month"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 mb-1">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <div key={i} className="text-center text-[10px] font-semibold text-muted-foreground/60 select-none">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map(day => {
          const inMonth = isSameMonth(day, month)
          const today = isToday(day)
          const sel = isSameDay(day, selected)
          return (
            <button key={day.toISOString()} onClick={() => onPick(day)}
              className={`h-8 rounded-lg text-xs font-medium transition-colors
                ${sel ? "bg-primary text-primary-foreground"
                  : today ? "text-primary font-bold hover:bg-secondary"
                  : inMonth ? "hover:bg-secondary"
                  : "text-muted-foreground/40 hover:bg-secondary/50"}`}>
              {format(day, "d")}
            </button>
          )
        })}
      </div>
    </div>
  )
}
