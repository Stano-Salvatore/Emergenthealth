"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { addDays, format, isToday, parseISO } from "date-fns"
import { MapPin } from "lucide-react"
import { displayEventTitle, cleanEventText } from "@/lib/calendar-event-label"
import { eventVisual } from "@/lib/calendar-colors"
import { eventCoversDay, type CalendarEvent } from "@/lib/calendar-event-model"
import { HOUR_HEIGHT, layoutDayEvents, maxOverlapColumns, type TimelineSpan } from "@/lib/calendar-layout"
import { timelineScrollTop } from "@/lib/calendar-nav"
import { EventGlyph } from "./EventGlyph"
import { OverflowSheet } from "./OverflowSheet"

const HOURS = Array.from({ length: 24 }, (_, i) => i)

export function TimelineView({
  weekStart,
  dayCount,
  events,
  now,
  crafted,
  onEventClick,
  onDayClick,
  onSlotClick,
}: {
  weekStart: Date
  dayCount: number
  events: CalendarEvent[]
  now: Date
  crafted: boolean
  onEventClick: (e: CalendarEvent) => void
  onDayClick?: (day: Date) => void
  onSlotClick?: (day: Date, hour: number) => void
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const days = Array.from({ length: dayCount }, (_, i) => addDays(weekStart, i))
  const nowTop = (now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_HEIGHT
  const todayInWeek = days.some(d => isToday(d))
  const span: TimelineSpan = dayCount === 1 ? "day" : dayCount === 3 ? "3day" : "week"
  const [narrow, setNarrow] = useState(true)
  const maxCols = maxOverlapColumns(span, narrow)
  const [allDayOpen, setAllDayOpen] = useState<string | null>(null)
  const [overflow, setOverflow] = useState<{ title: string; events: CalendarEvent[] } | null>(null)

  useEffect(() => {
    const update = () => setNarrow(window.innerWidth < 640)
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  const firstEventHour = useMemo(() => {
    let earliest: number | null = null
    for (const day of days) {
      for (const e of events) {
        if (e.isAllDay || !e.start || !eventCoversDay(e, day)) continue
        const d = parseISO(e.start)
        const h = d.getHours() + d.getMinutes() / 60
        if (earliest === null || h < earliest) earliest = h
      }
    }
    return earliest
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, weekStart.getTime(), dayCount])

  useEffect(() => {
    setAllDayOpen(null)
    if (gridRef.current) {
      gridRef.current.scrollTop = timelineScrollTop(now, todayInWeek, HOUR_HEIGHT, firstEventHour)
    }
  // Open at working hours or just above the first event so nothing is clipped by the header.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart.getTime(), dayCount, firstEventHour])

  function timedEventsFor(day: Date) {
    return events.filter(e => !e.isAllDay && e.start && eventCoversDay(e, day))
  }
  function allDayEventsFor(day: Date) {
    return events.filter(e => e.isAllDay && eventCoversDay(e, day))
  }

  const layouts = useMemo(() => {
    const map = new Map<string, ReturnType<typeof layoutDayEvents<CalendarEvent>>>()
    for (const day of days) {
      map.set(day.toDateString(), layoutDayEvents(timedEventsFor(day), day, maxCols))
    }
    return map
  // days is derived from weekStart/dayCount; events/maxCols are the real inputs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, weekStart.getTime(), dayCount, maxCols])

  return (
    <div className={`flex-1 overflow-hidden rounded-xl border bg-card flex flex-col min-h-[28rem] ${crafted ? "border-border" : ""}`}>
      <div className="flex flex-shrink-0 border-b bg-card">
        <div className="w-12 shrink-0 border-r" />
        {days.map((day, i) => {
          const today = isToday(day)
          const isWeekend = dayCount === 7 && i >= 5
          const drillable = dayCount > 1 && onDayClick
          return (
            <button
              key={i}
              type="button"
              disabled={!drillable}
              onClick={drillable ? () => onDayClick!(day) : undefined}
              className={`flex-1 flex flex-col items-center py-2 border-r last:border-r-0 select-none
                ${today ? "bg-primary/5" : ""} ${drillable ? "cursor-pointer hover:bg-secondary/40 transition-colors" : ""}`}
            >
              <span className={`text-[10px] font-bold uppercase tracking-widest
                ${today ? "text-primary" : isWeekend ? "text-muted-foreground/50" : "text-muted-foreground/70"}`}>
                {format(day, dayCount <= 3 ? "EEE" : "EEE")}
              </span>
              <span className={`mt-1 h-8 w-8 flex items-center justify-center rounded-full text-sm font-bold
                ${today ? "bg-primary text-primary-foreground shadow-sm shadow-primary/40" : isWeekend ? "text-muted-foreground/60" : "text-foreground"}`}>
                {format(day, "d")}
              </span>
            </button>
          )
        })}
      </div>

      {days.some(d => allDayEventsFor(d).length > 0) && (
        <div className="flex flex-shrink-0 border-b min-h-[2rem]">
          <div className="w-12 shrink-0 border-r flex items-start justify-end pr-1.5 pt-1.5">
            <span className="text-[9px] text-muted-foreground/50 uppercase tracking-wide">all day</span>
          </div>
          {days.map((day, i) => {
            const evts = allDayEventsFor(day)
            const key = day.toDateString()
            const expanded = allDayOpen === key
            const shown = expanded || evts.length <= 1 ? evts : evts.slice(0, 1)
            const hidden = expanded ? 0 : Math.max(0, evts.length - 1)
            return (
              <div key={i} className={`flex-1 min-w-0 border-r last:border-r-0 px-0.5 py-0.5 space-y-0.5 ${isToday(day) ? "bg-primary/5" : ""}`}>
                {shown.map(evt => {
                  const v = eventVisual(evt, crafted ? "chip" : "block", crafted)
                  return (
                    <button
                      key={evt.id}
                      onClick={() => onEventClick(evt)}
                      className={`w-full text-[11px] font-semibold px-1 py-[3px] rounded-[4px] truncate text-left transition-all hover:brightness-110
                        ${crafted ? "" : "text-white"} ${v.className ?? ""}`}
                      style={v.style}
                    >
                      {crafted ? (
                        <span className="flex items-center gap-0.5 min-w-0">
                          {dayCount < 7 && <EventGlyph event={evt} className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{displayEventTitle(evt, true)}</span>
                        </span>
                      ) : displayEventTitle(evt, false)}
                    </button>
                  )
                })}
                {hidden > 0 && (
                  <button
                    type="button"
                    onClick={() => setAllDayOpen(key)}
                    className="w-full text-[10px] font-semibold px-1 py-[2px] rounded-[4px] bg-secondary/70 text-muted-foreground"
                  >
                    +{hidden}
                  </button>
                )}
                {expanded && evts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAllDayOpen(null)}
                    className="w-full text-[10px] text-muted-foreground"
                  >
                    Show less
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div ref={gridRef} className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="flex relative" style={{ height: 24 * HOUR_HEIGHT }}>
          <div className="w-12 shrink-0 relative pointer-events-none border-r border-border/30">
            {HOURS.map(h => (
              <div key={h} className="absolute right-1.5 text-[10px] text-muted-foreground/50 select-none tabular-nums"
                style={{ top: h * HOUR_HEIGHT - 7, lineHeight: 1 }}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>

          {days.map((day, dayIdx) => {
            const today = isToday(day)
            const isWeekend = dayCount === 7 && dayIdx >= 5
            const layout = layouts.get(day.toDateString()) ?? { placed: [], overflow: [] }
            return (
              <div key={dayIdx} className={`flex-1 min-w-0 relative border-r last:border-r-0
                ${today ? "bg-primary/[0.03]" : isWeekend ? "bg-secondary/10" : ""}`}>
                {HOURS.map(h => (
                  <div key={h} className="absolute left-0 right-0 border-t border-border/20" style={{ top: h * HOUR_HEIGHT }} />
                ))}
                {HOURS.map(h => (
                  <div key={`h${h}`} className="absolute left-0 right-0 border-t border-border/8" style={{ top: h * HOUR_HEIGHT + HOUR_HEIGHT / 2 }} />
                ))}

                {onSlotClick && HOURS.map(h => (
                  <button
                    key={`slot${h}`}
                    type="button"
                    aria-label={`New event at ${String(h).padStart(2, "0")}:00`}
                    onClick={() => onSlotClick(day, h)}
                    className="absolute left-0 right-0 z-0 hover:bg-primary/[0.04] transition-colors"
                    style={{ top: h * HOUR_HEIGHT, height: HOUR_HEIGHT }}
                  />
                ))}

                {today && todayInWeek && (
                  <div className="absolute left-0 right-0 z-20 flex items-center pointer-events-none" style={{ top: nowTop }}>
                    <div className="h-2.5 w-2.5 rounded-full bg-red-500 -ml-[5px] shrink-0 shadow shadow-red-500/50" />
                    <div className="flex-1 h-px bg-red-500 opacity-80" />
                  </div>
                )}

                {layout.placed.map(({ evt, top, height, leftPct, widthPct }) => {
                  if (!evt.start) return null
                  const v = eventVisual(evt, "block", crafted)
                  const location = cleanEventText(evt.location)
                  return (
                    <button
                      key={`${evt.id}-${day.toDateString()}`}
                      onClick={() => onEventClick(evt)}
                      className={`absolute rounded-[5px] px-1 overflow-hidden
                        hover:brightness-110 active:scale-[0.98] transition-all z-10 text-left
                        ${crafted ? "" : "text-white"} ${v.className ?? ""}`}
                      style={{
                        top: top + 1,
                        height: height - 2,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        ...v.style,
                      }}
                    >
                      <p className="text-[11px] font-semibold leading-tight truncate">
                        {crafted ? (
                          <span className="flex items-center gap-0.5 min-w-0">
                            {dayCount < 7 && <EventGlyph event={evt} />}
                            <span className="truncate">{displayEventTitle(evt, true)}</span>
                          </span>
                        ) : displayEventTitle(evt, false)}
                      </p>
                      {height > 28 && (
                        <p className="text-[10px] leading-tight opacity-80 truncate">
                          {format(parseISO(evt.start), "HH:mm")}{evt.end ? ` – ${format(parseISO(evt.end), "HH:mm")}` : ""}
                        </p>
                      )}
                      {height > 52 && location && (
                        <p className="text-[10px] leading-tight opacity-70 flex items-center gap-0.5 mt-0.5">
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">{location}</span>
                        </p>
                      )}
                    </button>
                  )
                })}

                {layout.overflow.map((slot, idx) => {
                  const badge = dayCount === 7
                  return (
                    <button
                      key={`ov-${day.toDateString()}-${idx}`}
                      type="button"
                      onClick={() => setOverflow({
                        title: `${format(day, "EEE d MMM")} · overlapping`,
                        events: slot.events,
                      })}
                      className={`absolute z-20 font-semibold flex items-center justify-center
                        ${badge
                          ? "right-0.5 h-4 min-w-4 px-1 rounded-full bg-secondary text-foreground text-[10px] shadow"
                          : "rounded-[5px] bg-secondary text-foreground text-[11px]"}`}
                      style={badge ? {
                        top: slot.top + Math.max(4, slot.height - 18),
                      } : {
                        top: slot.top + 1,
                        height: Math.max(22, slot.height - 2),
                        left: `calc(${slot.leftPct}% + 2px)`,
                        width: `calc(${slot.widthPct}% - 4px)`,
                      }}
                    >
                      +{slot.events.length}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>

      {overflow && (
        <OverflowSheet
          title={overflow.title}
          events={overflow.events}
          crafted={crafted}
          onClose={() => setOverflow(null)}
          onEventClick={onEventClick}
        />
      )}
    </div>
  )
}
