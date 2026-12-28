"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  format, isToday, isSameDay, isSameMonth,
} from "date-fns"
import { Plus } from "lucide-react"
import { displayEventTitle } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import type { CalendarEvent } from "@/lib/calendar-event-model"
import {
  MONTH_DAY_NUM_PX, MONTH_LANE_GAP_PX, MONTH_LANE_PX,
  columnLaneCount, dedupeIdenticalMonthEvents, layoutWeekRow, monthLaneBlockPx, pillBudget,
  type WeekSpanSegment,
} from "@/lib/calendar-layout"
import { eventsForMonthGridCells } from "@/lib/calendar-overlay-filter"
import { DaySheet } from "./DaySheet"

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const

function barRadius(starts: boolean, ends: boolean): string {
  const left = starts ? "4px" : "0px"
  const right = ends ? "4px" : "0px"
  return `${left} ${right} ${right} ${left}`
}

export function CraftedMonthGrid({
  currentMonth,
  selectedDay,
  events,
  onSelectDay,
  onEventClick,
  onAdd,
}: {
  currentMonth: Date
  selectedDay: Date
  events: CalendarEvent[]
  onSelectDay: (day: Date) => void
  onEventClick: (e: CalendarEvent) => void
  onAdd: () => void
}) {
  const [sheetDay, setSheetDay] = useState<Date | null>(null)
  const monthKey = `${currentMonth.getFullYear()}-${currentMonth.getMonth()}`
  const [sheetMonth, setSheetMonth] = useState(monthKey)
  const openSheet = sheetDay && sheetMonth === monthKey ? sheetDay : null
  const monthStart = startOfMonth(currentMonth)
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 })
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd })
  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  // Digests stay in `events` so the tap-a-day sheet can still list them.
  const gridEvents = useMemo(
    () => dedupeIdenticalMonthEvents(eventsForMonthGridCells(events)),
    [events],
  )

  function showDay(day: Date) {
    setSheetMonth(monthKey)
    setSheetDay(day)
  }

  function tapDay(day: Date) {
    if (isSameDay(day, selectedDay)) showDay(day)
    else onSelectDay(day)
  }

  function openDay(day: Date) {
    if (!isSameDay(day, selectedDay)) onSelectDay(day)
    showDay(day)
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="mx-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card lg:mx-0">
        <div className="grid shrink-0 grid-cols-7 border-b border-border/60">
          {WEEKDAYS.map((label, i) => (
            <div
              key={label}
              className={`py-1 text-center text-[10px] font-semibold tracking-wide ${
                i === 6 ? "text-primary" : "text-muted-foreground"
              }`}
            >
              {label}
            </div>
          ))}
        </div>
        <div
          className="grid min-h-0 flex-1"
          style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}
        >
          {weeks.map(week => (
            <WeekRow
              key={week[0].toISOString()}
              week={week}
              currentMonth={currentMonth}
              selectedDay={selectedDay}
              events={gridEvents}
              onTapDay={tapDay}
              onOpenDay={openDay}
              onEventClick={onEventClick}
              onSelectDay={onSelectDay}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onAdd}
        aria-label={`Add event on ${format(selectedDay, "MMMM d")}`}
        className="mx-2 mt-1.5 mb-0.5 flex shrink-0 items-center justify-between gap-6 rounded-full border border-border bg-background px-5 py-2 shadow-lg shadow-black/10 lg:mx-3"
      >
        <span className="text-sm text-muted-foreground">Add on {format(selectedDay, "MMM d")}</span>
        <Plus className="h-5 w-5 text-foreground" />
      </button>

      {openSheet && (
        <DaySheet
          day={openSheet}
          events={events}
          crafted
          onClose={() => setSheetDay(null)}
          onEventClick={onEventClick}
          onAdd={onAdd}
        />
      )}
    </div>
  )
}

function WeekRow({
  week,
  currentMonth,
  selectedDay,
  events,
  onTapDay,
  onOpenDay,
  onEventClick,
  onSelectDay,
}: {
  week: Date[]
  currentMonth: Date
  selectedDay: Date
  events: CalendarEvent[]
  onTapDay: (day: Date) => void
  onOpenDay: (day: Date) => void
  onEventClick: (e: CalendarEvent) => void
  onSelectDay: (day: Date) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  const layout = layoutWeekRow(events, week[0])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className="relative grid h-full min-h-0 grid-cols-7 overflow-hidden border-b border-border/50 last:border-b-0">
      {week.map((day, index) => {
        const singles = layout.singles[index] ?? []
        const colLanes = columnLaneCount(layout.spans, index)
        const budget = pillBudget(height || 120, colLanes, singles.length)
        const shown = singles.slice(0, budget.shown)
        const inMonth = isSameMonth(day, currentMonth)
        const today = isToday(day)
        const selected = isSameDay(day, selectedDay)
        const sunday = index === 6
        const numberClass = today
          ? "bg-foreground text-background"
          : !inMonth
            ? "text-muted-foreground/45"
            : sunday
              ? "text-primary"
              : "text-foreground"
        return (
          <div
            key={day.toISOString()}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-label={format(day, "EEEE d MMMM")}
            onClick={() => onTapDay(day)}
            onKeyDown={e => {
              if (e.target !== e.currentTarget) return
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onTapDay(day)
              }
            }}
            className={`flex h-full min-h-0 cursor-pointer flex-col border-r border-border/40 outline-none last:border-r-0 ${
              sunday && inMonth ? "bg-primary/[0.045]" : ""
            } ${selected ? "z-[1] shadow-[inset_0_0_0_1.5px_var(--foreground)]" : ""}`}
          >
            <div className="flex h-5 shrink-0 items-center justify-center">
              <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular-nums ${numberClass}`}>
                {format(day, "d")}
              </span>
            </div>
            <div className="shrink-0" style={{ height: monthLaneBlockPx(colLanes) }} />
            <div className="flex min-h-0 flex-1 flex-col gap-px overflow-hidden px-0.5 pb-0.5">
              {shown.map(evt => {
                const visual = eventVisual(evt, "pill", true)
                return (
                  <button
                    key={evt.id}
                    type="button"
                    title={displayEventTitle(evt, true)}
                    onClick={e => {
                      e.stopPropagation()
                      if (!isSameDay(day, selectedDay)) onSelectDay(day)
                      onEventClick(evt)
                    }}
                    className={`min-w-0 w-full max-w-full overflow-hidden rounded-[3px] border-0 px-0.5 text-left font-medium ${
                      budget.lines === 2
                        ? "line-clamp-2 text-[10.5px] leading-[1.15]"
                        : "truncate text-[10px] leading-[15px]"
                    }`}
                    style={visual.style}
                  >
                    {displayEventTitle(evt, true)}
                  </button>
                )
              })}
              {budget.extra > 0 && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation()
                    onOpenDay(day)
                  }}
                  className="mt-auto text-left text-[10px] font-semibold leading-3 text-muted-foreground"
                >
                  +{budget.extra}
                </button>
              )}
            </div>
          </div>
        )
      })}
      {layout.spans.map(span => (
        <SpanBar
          key={span.event.id}
          span={span}
          onClick={() => {
            const day = week[span.startCol]
            if (day && !isSameDay(day, selectedDay)) onSelectDay(day)
            onEventClick(span.event)
          }}
        />
      ))}
    </div>
  )
}

function SpanBar({
  span,
  onClick,
}: {
  span: WeekSpanSegment<CalendarEvent>
  onClick: () => void
}) {
  const title = displayEventTitle(span.event, true)
  const visual = eventVisual(span.event, "bar", true)
  const leftInset = span.starts ? 2 : 0
  const rightInset = span.ends ? 2 : 0
  return (
    <button
      type="button"
      title={title}
      onClick={e => {
        e.stopPropagation()
        onClick()
      }}
      className="absolute z-10 overflow-hidden text-ellipsis whitespace-nowrap border-0 px-1 text-left text-[10px] font-medium"
      style={{
        top: MONTH_DAY_NUM_PX + span.lane * (MONTH_LANE_PX + MONTH_LANE_GAP_PX),
        height: MONTH_LANE_PX,
        lineHeight: `${MONTH_LANE_PX}px`,
        left: `calc(${span.startCol} * 100% / 7 + ${leftInset}px)`,
        width: `calc(${span.spanCols} * 100% / 7 - ${leftInset + rightInset}px)`,
        borderRadius: barRadius(span.starts, span.ends),
        ...visual.style,
      }}
    >
      {title}
    </button>
  )
}
