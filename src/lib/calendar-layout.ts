// Timed-event layout for the day/week grid. Overlapping events used to share
// the column equally, so four meetings at 16:00 became four unreadable
// slivers. Cap the columns, keep a readable minimum width, and park the rest
// in a +N overflow chip.

import { addDays, differenceInCalendarDays, parseISO, startOfDay } from "date-fns"
import { parseEventDate } from "@/lib/calendar-event-model"

export const HOUR_HEIGHT = 56
export const MIN_EVENT_MS = 15 * 60 * 1000

export type TimelineSpan = "day" | "3day" | "week"

export interface TimedEventLike {
  id: string
  start: string | null
  end: string | null
}

export interface PositionedEvent<T extends TimedEventLike> {
  evt: T
  top: number
  height: number
  leftPct: number
  widthPct: number
}

export interface OverflowSlot<T extends TimedEventLike> {
  events: T[]
  top: number
  height: number
  leftPct: number
  widthPct: number
}

export interface DayLayout<T extends TimedEventLike> {
  placed: PositionedEvent<T>[]
  overflow: OverflowSlot<T>[]
}

/** Side-by-side columns that still leave a readable title on a phone. */
export function maxOverlapColumns(view: TimelineSpan, narrow = true): number {
  if (!narrow) {
    if (view === "week") return 3
    if (view === "3day") return 4
    return 5
  }
  // A 390px week column is ~42px wide. Two side-by-side chips become
  // one-letter slivers, so week keeps a single readable block and parks
  // the rest in +N. 3-day and day have room for two or three.
  if (view === "week") return 1
  if (view === "3day") return 2
  return 3
}

function spanOnDay(event: TimedEventLike, dayStart: number, dayEnd: number): { start: number; end: number } | null {
  if (!event.start) return null
  const rawStart = parseISO(event.start).getTime()
  const rawEnd = event.end ? parseISO(event.end).getTime() : rawStart + 60 * 60 * 1000
  if (Number.isNaN(rawStart) || Number.isNaN(rawEnd)) return null
  const start = Math.max(rawStart, dayStart)
  const end = Math.min(Math.max(rawEnd, start + MIN_EVENT_MS), dayEnd)
  if (end <= dayStart || start >= dayEnd) return null
  return { start, end }
}

/**
 * Place a day's timed events. Clusters of overlapping blocks share columns;
 * when a cluster needs more columns than `maxCols`, the last column becomes
 * a +N overflow holding every event that would have been crushed.
 */
export function layoutDayEvents<T extends TimedEventLike>(
  events: T[],
  day: Date,
  maxCols = Number.POSITIVE_INFINITY,
): DayLayout<T> {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  const dayEnd = dayStart + 24 * 60 * 60 * 1000

  const spans = events
    .flatMap(evt => {
      const span = spanOnDay(evt, dayStart, dayEnd)
      return span ? [{ evt, ...span }] : []
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const placed: PositionedEvent<T>[] = []
  const overflow: OverflowSlot<T>[] = []
  let cluster: typeof spans = []
  let clusterEnd = -Infinity

  const flush = () => {
    if (!cluster.length) return
    const columnEnds: number[] = []
    const columnOf = new Map<(typeof cluster)[number], number>()
    for (const item of cluster) {
      let col = columnEnds.findIndex(end => end <= item.start)
      if (col === -1) { col = columnEnds.length; columnEnds.push(0) }
      columnEnds[col] = item.end
      columnOf.set(item, col)
    }
    const cols = columnEnds.length
    const cap = Number.isFinite(maxCols) ? Math.max(1, Math.floor(maxCols)) : cols
    const overflowNeeded = cols > cap
    // cap === 1: keep the visible event full width; the +N chip is drawn as a
    // badge by the timeline rather than stealing half the column.
    const visibleCols = overflowNeeded ? Math.max(1, cap === 1 ? 1 : cap - 1) : cols
    const layoutCols = overflowNeeded ? (cap === 1 ? 1 : cap) : cols
    const hidden: T[] = []
    let hiddenStart = Infinity
    let hiddenEnd = -Infinity

    for (const item of cluster) {
      const col = columnOf.get(item) ?? 0
      const top = ((item.start - dayStart) / 3600000) * HOUR_HEIGHT
      const height = Math.max(22, ((item.end - item.start) / 3600000) * HOUR_HEIGHT)
      if (overflowNeeded && col >= visibleCols) {
        hidden.push(item.evt)
        hiddenStart = Math.min(hiddenStart, item.start)
        hiddenEnd = Math.max(hiddenEnd, item.end)
        continue
      }
      placed.push({
        evt: item.evt,
        top,
        height,
        leftPct: layoutCols === 1 ? 0 : (col / layoutCols) * 100,
        widthPct: 100 / layoutCols,
      })
    }

    if (hidden.length) {
      overflow.push({
        events: hidden,
        top: ((hiddenStart - dayStart) / 3600000) * HOUR_HEIGHT,
        height: Math.max(22, ((hiddenEnd - hiddenStart) / 3600000) * HOUR_HEIGHT),
        leftPct: layoutCols === 1 ? 0 : (visibleCols / layoutCols) * 100,
        widthPct: layoutCols === 1 ? 100 : 100 / layoutCols,
      })
    }

    cluster = []
    clusterEnd = -Infinity
  }

  for (const item of spans) {
    if (cluster.length && item.start >= clusterEnd) flush()
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  flush()

  return { placed, overflow }
}

// --- Month grid: Samsung-style week rows ------------------------------------
// Multi-day events (Adrianka, Častá, Stay at Erika) are one bar per week row,
// not a copy in every cell. Single-day events stay in their column, under
// those lanes, and wrap to two lines while the cell has the room.

export const MONTH_DAY_NUM_PX = 20
export const MONTH_LANE_PX = 16
export const MONTH_LANE_GAP_PX = 2
export const MONTH_CELL_PAD_PX = 4
export const MONTH_PILL_LINE_PX = 15
export const MONTH_PILL_WRAP_PX = 28
export const MONTH_MORE_PX = 12

export interface WeekSpanEvent {
  id: string
  start: string | null
  end: string | null
  isAllDay: boolean
  title?: string
}

export interface WeekSpanSegment<T> {
  event: T
  /** 0 = Monday … 6 = Sunday, matching the month grid. */
  startCol: number
  spanCols: number
  lane: number
  /** Round the left end — the event actually starts on this segment. */
  starts: boolean
  /** Round the right end — the event actually finishes on this segment. */
  ends: boolean
}

export interface WeekRowLayout<T> {
  spans: WeekSpanSegment<T>[]
  /** Single-day events per column, all-day first, then by start. */
  singles: T[][]
}

export interface PillBudget {
  shown: number
  extra: number
  /** 2 when every visible pill can wrap; 1 when the cell is crowded. */
  lines: 1 | 2
}

export function monthLaneBlockPx(laneCount: number): number {
  if (laneCount <= 0) return 0
  return laneCount * MONTH_LANE_PX + (laneCount - 1) * MONTH_LANE_GAP_PX
}

/**
 * How many spanning-bar lanes actually cover this column. A day with no
 * multi-day events (Dec 1 while Dec 3–6 are packed) returns 0, so its
 * single-day pills start right under the date instead of waiting for the
 * week's tallest stack. Empty lanes in the middle still count: bars stay
 * on the week-wide lane so a stay remains one continuous strip.
 */
export function columnLaneCount<T>(spans: WeekSpanSegment<T>[], col: number): number {
  let max = 0
  for (const span of spans) {
    if (col >= span.startCol && col < span.startCol + span.spanCols) {
      max = Math.max(max, span.lane + 1)
    }
  }
  return max
}

/** Pixels left under the day number and the multi-day lanes on this column. */
export function monthCellRoom(rowHeight: number, laneCount: number): number {
  return rowHeight - MONTH_DAY_NUM_PX - monthLaneBlockPx(laneCount) - MONTH_CELL_PAD_PX
}

/**
 * How many single-day titles fit in a week-row cell. Wrapped (2-line) pills
 * when the whole day fits that way; otherwise one line each, and a +N when
 * something still doesn't fit. +N keeps a short line of its own.
 */
export function pillBudget(rowHeight: number, laneCount: number, eventCount: number): PillBudget {
  if (eventCount <= 0) return { shown: 0, extra: 0, lines: 1 }
  const room = monthCellRoom(rowHeight, laneCount)
  if (room < MONTH_PILL_LINE_PX) return { shown: 0, extra: eventCount, lines: 1 }

  const twoFit = Math.floor(room / MONTH_PILL_WRAP_PX)
  if (twoFit >= eventCount) return { shown: eventCount, extra: 0, lines: 2 }

  const oneFit = Math.floor(room / MONTH_PILL_LINE_PX)
  if (oneFit >= eventCount) return { shown: eventCount, extra: 0, lines: 1 }

  const withMore = Math.floor((room - MONTH_MORE_PX) / MONTH_PILL_LINE_PX)
  if (withMore >= 1) return { shown: withMore, extra: eventCount - withMore, lines: 1 }
  return { shown: 1, extra: eventCount - 1, lines: 1 }
}

function boundKey(value: string | null, isAllDay: boolean): string {
  if (!value) return ""
  if (isAllDay || !value.includes("T")) return value.slice(0, 10)
  // One instant, however its offset is spelled.
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? value : String(Math.floor(ms / 60_000))
}

/**
 * Drop copies that share a title and the same start/end. Google and the
 * phone sometimes both keep "Stay at Erika" for the same nights; drawing
 * both wastes a spanning lane and pushes every other bar down.
 */
export function dedupeIdenticalMonthEvents<T extends {
  title: string
  start: string | null
  end: string | null
  isAllDay?: boolean
}>(events: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const event of events) {
    const allDay = Boolean(event.isAllDay)
    const key = `${event.title.trim().toLowerCase()}|${boundKey(event.start, allDay)}|${boundKey(event.end, allDay)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(event)
  }
  return out
}

function inclusiveRange(event: WeekSpanEvent): { start: Date; end: Date } | null {
  if (!event.start) return null
  const start = startOfDay(parseEventDate(event.start, event.isAllDay))
  if (Number.isNaN(start.getTime())) return null
  if (!event.end) return { start, end: start }
  let end = startOfDay(parseEventDate(event.end, event.isAllDay))
  if (Number.isNaN(end.getTime())) return { start, end: start }
  // All-day end is exclusive (midnight after the last day), same as eventCoversDay.
  if (event.isAllDay) end = addDays(end, -1)
  if (end.getTime() < start.getTime()) end = start
  return { start, end }
}

/**
 * Lay out one Monday–Sunday row. An event that covers two or more calendar
 * days becomes a single segment (`startCol` / `spanCols` / `lane`); `starts`
 * and `ends` say which caps are rounded. Everything else stays in `singles`.
 */
export function layoutWeekRow<T extends WeekSpanEvent>(events: T[], weekStart: Date): WeekRowLayout<T> {
  const week = startOfDay(weekStart)
  const weekEnd = addDays(week, 6)
  const pending: Omit<WeekSpanSegment<T>, "lane">[] = []
  const singles: T[][] = Array.from({ length: 7 }, () => [])

  for (const event of events) {
    const range = inclusiveRange(event)
    if (!range) continue
    const multi = differenceInCalendarDays(range.end, range.start) >= 1
    if (!multi) {
      const col = differenceInCalendarDays(range.start, week)
      if (col >= 0 && col <= 6) singles[col].push(event)
      continue
    }
    if (range.end < week || range.start > weekEnd) continue
    const first = range.start > week ? range.start : week
    const last = range.end < weekEnd ? range.end : weekEnd
    const startCol = differenceInCalendarDays(first, week)
    const spanCols = differenceInCalendarDays(last, first) + 1
    if (startCol < 0 || spanCols < 1 || startCol > 6) continue
    pending.push({
      event,
      startCol,
      spanCols: Math.min(spanCols, 7 - startCol),
      starts: differenceInCalendarDays(range.start, week) >= 0,
      ends: differenceInCalendarDays(range.end, weekEnd) <= 0,
    })
  }

  pending.sort((a, b) => a.startCol - b.startCol || b.spanCols - a.spanCols || a.event.id.localeCompare(b.event.id))
  const laneEnds: number[] = []
  const spans: WeekSpanSegment<T>[] = []
  for (const span of pending) {
    const endCol = span.startCol + span.spanCols
    let lane = laneEnds.findIndex(end => end <= span.startCol)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(endCol)
    } else {
      laneEnds[lane] = endCol
    }
    spans.push({ ...span, lane })
  }

  for (const col of singles) {
    col.sort((a, b) => {
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1
      return (a.start ?? "").localeCompare(b.start ?? "")
    })
  }

  return { spans, singles }
}
