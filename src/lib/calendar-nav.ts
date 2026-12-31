// Pure helpers behind the calendar's touch navigation. Kept out of the page
// component so the gesture maths is testable without a browser or a phone.

export type SwipeAction = "next" | "prev" | null

/**
 * Decide whether a touch drag should page the calendar forward, back, or do
 * nothing. `dx`/`dy` are the total travel from touch-start to touch-end in CSS
 * pixels (dx > 0 means the finger moved right).
 *
 * A swipe only counts when it is decisively horizontal — past `threshold` px
 * across AND at least `ratio`× longer horizontally than vertically — so that a
 * vertical scroll through the day grid, or a lazy diagonal, never yanks you to
 * another week. Moving the finger right (dx > 0) reveals the period to the
 * left, i.e. goes to the previous period, matching every native calendar.
 */
export function swipeAction(
  dx: number,
  dy: number,
  threshold = 56,
  ratio = 1.5,
): SwipeAction {
  if (Math.abs(dx) < threshold) return null
  if (Math.abs(dx) < Math.abs(dy) * ratio) return null
  return dx < 0 ? "next" : "prev"
}

export type CalendarViewMode = "day" | "agenda" | "3day" | "week" | "month"

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Monday of the week that contains `d`, matching the calendar's weekStartsOn: 1. */
export function startOfCalendarWeek(d: Date): Date {
  const day = startOfLocalDay(d)
  const weekday = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - weekday)
  return day
}

function addLocalDays(d: Date, n: number): Date {
  const next = startOfLocalDay(d)
  next.setDate(next.getDate() + n)
  return next
}

function windowContains(start: Date, dayCount: number, day: Date): boolean {
  const s = startOfLocalDay(start).getTime()
  const t = startOfLocalDay(day).getTime()
  const end = addLocalDays(start, dayCount - 1).getTime()
  return t >= s && t <= end
}

/**
 * Where a view should sit. Week opens on Monday; day, 3-day and agenda open
 * on today so a Sunday visit is not stranded on Monday–Wednesday.
 */
export function initialAnchorDate(view: CalendarViewMode, now: Date): Date {
  if (view === "week") return startOfCalendarWeek(now)
  return startOfLocalDay(now)
}

/**
 * After a view change, keep the day the user was looking at — except when
 * switching onto 3-day during the current week, which must include today.
 * Opening 3-day on Sunday while `weekStart` is still Monday would otherwise
 * show 21–23 Dec on the 27th.
 */
export function anchorAfterViewChange(
  nextView: CalendarViewMode,
  currentAnchor: Date,
  now: Date,
): Date {
  if (nextView === "week") return startOfCalendarWeek(currentAnchor)
  if (nextView === "month") return currentAnchor
  const today = startOfLocalDay(now)
  const anchor = startOfLocalDay(currentAnchor)
  if (nextView === "3day") {
    if (windowContains(anchor, 3, today)) return anchor
    const currentWeek = startOfCalendarWeek(today).getTime() === startOfCalendarWeek(anchor).getTime()
    if (currentWeek) return today
    return anchor
  }
  return anchor
}

/**
 * Hour the timeline should open on. Today: one hour before now so the
 * current-time line has context above it. Any other window: 07:00, the
 * start of a typical day, rather than midnight.
 */
export function timelineScrollHour(now: Date, viewingToday: boolean, firstEventHour?: number | null): number {
  if (typeof firstEventHour === "number") {
    return Math.max(0, Math.min(8, Math.floor(firstEventHour) - 1))
  }
  if (firstEventHour === null) {
    return viewingToday ? Math.min(Math.max(0, now.getHours() - 1), 8) : 7
  }
  if (!viewingToday) return 7
  return Math.max(0, now.getHours() - 1)
}

/** Pixel offset for `timelineScrollHour`, matching the grid's hour height. */
export function timelineScrollTop(
  now: Date,
  viewingToday: boolean,
  hourHeight: number,
  firstEventHour?: number | null,
): number {
  return timelineScrollHour(now, viewingToday, firstEventHour) * hourHeight
}

/**
 * After paging the month grid, keep the selected day when it still belongs
 * to that month; otherwise land on today (if this is the current month) or
 * the 1st.
 */
export function selectedDayForMonth(month: Date, selected: Date, today: Date): Date {
  const sameMonth = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
  if (sameMonth(selected, month)) return startOfLocalDay(selected)
  if (sameMonth(today, month)) return startOfLocalDay(today)
  return new Date(month.getFullYear(), month.getMonth(), 1)
}
