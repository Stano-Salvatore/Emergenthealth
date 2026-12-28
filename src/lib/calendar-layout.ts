// Timed-event layout for the day/week grid. Overlapping events used to share
// the column equally, so four meetings at 16:00 became four unreadable
// slivers. Cap the columns, keep a readable minimum width, and park the rest
// in a +N overflow chip.

import { parseISO } from "date-fns"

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
