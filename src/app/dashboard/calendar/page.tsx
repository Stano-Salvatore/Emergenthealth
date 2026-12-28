"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from "react"
import {
  addDays, addWeeks, subWeeks, addMonths, subMonths,
  startOfWeek, startOfMonth, endOfMonth,
  format,
} from "date-fns"
import {
  ChevronLeft, ChevronRight, RefreshCw, Plus,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { AgendaView } from "@/components/calendar/AgendaView"
import { CalendarFab } from "@/components/calendar/CalendarFab"
import { CraftedCalendarHeader } from "@/components/calendar/CraftedCalendarHeader"
import { EventDetail } from "@/components/calendar/EventDetail"
import { MiniMonthPicker } from "@/components/calendar/MiniMonthPicker"
import { CraftedMonthGrid } from "@/components/calendar/CraftedMonthGrid"
import { NewEventSheet } from "@/components/calendar/NewEventSheet"
import { OriginalMonthView } from "@/components/calendar/OriginalMonthView"
import { TimelineView } from "@/components/calendar/TimelineView"
import { isNativeApp as isNativeCalendarApp } from "@/lib/native/device-calendar"
import { swipeAction, initialAnchorDate, anchorAfterViewChange, selectedDayForMonth, type CalendarViewMode } from "@/lib/calendar-nav"
import { parseEventDate, type CalendarEvent } from "@/lib/calendar-event-model"
import {
  DEFAULT_OVERLAY_FILTER, OVERLAY_FILTER_KEY, eventPassesOverlayFilter, parseOverlayFilter, type OverlayFilter,
} from "@/lib/calendar-overlay-filter"
import { useIsCrafted } from "@/lib/ui-style"
import { resyncNotifications } from "@/lib/native/notifications"

type ViewMode = CalendarViewMode

const VIEW_KEY = "calendar_view"
const DAY_COUNT: Record<string, number> = { day: 1, "3day": 3, week: 7 }
// Agenda runs a fortnight — long enough to plan around, short enough to scan.
const AGENDA_DAYS = 14
const VIEW_LABEL: Record<ViewMode, string> = { day: "Day", agenda: "Agenda", "3day": "3 days", week: "Week", month: "Month" }
// The order the toggle shows them in — shortest span first, like Google's.
const VIEW_ORDER: ViewMode[] = ["day", "3day", "week", "month", "agenda"]

export default function CalendarPage() {
  // Week stays the default everywhere; 3 days is an option for when seven
  // columns are too narrow to read. The choice is remembered.
  const crafted = useIsCrafted()
  const [view, setView] = useState<ViewMode>("week")
  // Inside the Android app the composer can also hand an event to the phone's
  // calendar; read the shell synchronously rather than awaiting the bridge.
  const [canUseDevice, setCanUseDevice] = useState(false)
  // When set, the event sheet is open on this day (and optionally hour), or
  // on an existing app event to edit.
  const [composeAt, setComposeAt] = useState<{ day: Date; hour?: number; initial?: CalendarEvent } | null>(null)
  // The mini month-picker that drops from the title.
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }))
  const [currentMonth, setCurrentMonth] = useState(() => new Date())
  const [selectedDay, setSelectedDay] = useState(() => new Date())
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(new Date())
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)
  const [overlayFilter, setOverlayFilter] = useState<OverlayFilter>(DEFAULT_OVERLAY_FILTER)

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let next: ViewMode = "week"
    try {
      const saved = localStorage.getItem(VIEW_KEY)
      if (VIEW_ORDER.includes(saved as ViewMode)) next = saved as ViewMode
      // First visit: seven columns are too tight to read on a phone, so a narrow
      // screen opens on three days — the same call Google and Samsung make.
      else if (typeof window !== "undefined" && window.innerWidth < 640) next = "3day"
    } catch {
      if (typeof window !== "undefined" && window.innerWidth < 640) next = "3day"
    }
    setView(next)
    // weekStart starts on Monday. Day-anchored views have to move onto today
    // or a Sunday open of 3-day lands on Mon–Wed of the same week.
    setWeekStart(initialAnchorDate(next, new Date()))
    try {
      setOverlayFilter(parseOverlayFilter(localStorage.getItem(OVERLAY_FILTER_KEY)))
    } catch { /* private mode */ }
  }, [])

  useEffect(() => { setCanUseDevice(isNativeCalendarApp()) }, [])

  const visibleEvents = useMemo(() => {
    if (!crafted) return events
    return events.filter(e => eventPassesOverlayFilter(e, overlayFilter))
  }, [crafted, events, overlayFilter])

  async function deleteAppEvent(e: CalendarEvent, scope: "occurrence" | "series") {
    if (!e.eventId) return
    const q = scope === "occurrence" && e.occurrence ? `?occurrence=${e.occurrence}` : ""
    await fetch(`/api/events/${e.eventId}${q}`, { method: "DELETE" }).catch(() => null)
    setSelectedEvent(null)
    resyncNotifications().catch(() => {})
    load(visibleFrom, visibleTo, true)
  }

  function chooseView(v: ViewMode) {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ }
    // Moving between 3-day and week keeps you on the same day rather than
    // jumping to an unrelated week. 3-day on the current week still has to
    // include today — Monday's window does not, on a Sunday.
    if (v === "week") setWeekStart(w => startOfWeek(w, { weekStartsOn: 1 }))
    else if (v !== "month") setWeekStart(w => anchorAfterViewChange(v, w, new Date()))
    if (v === "month") setCurrentMonth(selectedDay)
  }

  function saveOverlayFilter(next: OverlayFilter) {
    setOverlayFilter(next)
    try { localStorage.setItem(OVERLAY_FILTER_KEY, JSON.stringify(next)) } catch { /* private mode */ }
  }

  // Only the visible period plus a buffer is fetched, and only re-fetched when
  // you page outside what is already loaded. Pulling ±400 days on every visit
  // meant downloading up to 2500 events before anything could render, and
  // anything past that ceiling silently never arrived at all.
  const loadedRange = useRef<{ from: number; to: number } | null>(null)
  const BUFFER_DAYS = 45

  const load = useCallback(async (centreFrom: Date, centreTo: Date, force = false) => {
    const from = addDays(centreFrom, -BUFFER_DAYS)
    const to = addDays(centreTo, BUFFER_DAYS)
    const covered =
      !force &&
      loadedRange.current !== null &&
      loadedRange.current.from <= centreFrom.getTime() &&
      loadedRange.current.to >= centreTo.getTime()
    if (covered) return

    setLoading(true)
    setError(null)
    try {
      const range = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
      // Two sources, one timeline. The overlay is this app's own day —
      // doses, habit times, reminders, workouts, check-ins, moments — and a
      // failure to load it must not blank the calendar, so it settles
      // separately from the events themselves.
      const [res, overlayRes] = await Promise.all([
        fetch(`/api/sync/calendar?${range}`),
        fetch(`/api/calendar/overlay?${range}`).catch(() => null),
      ])
      if (!res.ok) throw new Error(String(res.status))
      const calendarEvents: CalendarEvent[] = await res.json()
      const overlay: CalendarEvent[] = overlayRes?.ok ? await overlayRes.json().catch(() => []) : []
      setEvents([...calendarEvents, ...overlay])
      loadedRange.current = { from: from.getTime(), to: to.getTime() }
    } catch {
      // The raw response body was being shown to the user — often a whole HTML
      // error page.
      setError("Couldn't load your calendar.")
    } finally {
      setLoading(false)
    }
  }, [])

  // Visible range drives what gets fetched.
  const visibleFrom = view === "month" ? startOfMonth(currentMonth) : weekStart
  const visibleTo =
    view === "month" ? endOfMonth(currentMonth)
      : view === "agenda" ? addDays(weekStart, AGENDA_DAYS - 1)
      : addDays(weekStart, (DAY_COUNT[view] ?? 7) - 1)

  useEffect(() => {
    load(visibleFrom, visibleTo)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleFrom.getTime(), visibleTo.getTime()])

  const dayCount = DAY_COUNT[view] ?? 7
  const spanEndDay = addDays(weekStart, (view === "agenda" ? AGENDA_DAYS : dayCount) - 1)
  const sameMonth = format(weekStart, "MMMM") === format(spanEndDay, "MMMM")
  // One label that reads right in every view — a single day names itself, a
  // span reads "d – d MMM", a whole week collapses to its month.
  const periodLabel =
    view === "month" ? format(currentMonth, "MMMM yyyy")
      : view === "day" ? format(weekStart, "EEE, d MMM yyyy")
      : view === "week" && sameMonth ? format(weekStart, "MMMM yyyy")
      : sameMonth ? `${format(weekStart, "d")} – ${format(spanEndDay, "d MMM yyyy")}`
      : crafted ? `${format(weekStart, "d MMM")} – ${format(spanEndDay, "d MMM")}`
      : `${format(weekStart, "d MMM")} – ${format(spanEndDay, "d MMM yyyy")}`

  function prevPeriod() {
    if (view === "month") {
      setCurrentMonth(m => {
        const next = subMonths(m, 1)
        setSelectedDay(d => selectedDayForMonth(next, d, new Date()))
        return next
      })
    }
    else if (view === "day") setWeekStart(w => addDays(w, -1))
    else if (view === "3day") setWeekStart(w => addDays(w, -3))
    else setWeekStart(w => subWeeks(w, 1))
  }
  function nextPeriod() {
    if (view === "month") {
      setCurrentMonth(m => {
        const next = addMonths(m, 1)
        setSelectedDay(d => selectedDayForMonth(next, d, new Date()))
        return next
      })
    }
    else if (view === "day") setWeekStart(w => addDays(w, 1))
    else if (view === "3day") setWeekStart(w => addDays(w, 3))
    else setWeekStart(w => addWeeks(w, 1))
  }
  function goToday() {
    const today = new Date()
    // Week snaps to its Monday; the day-anchored views (day, 3-day, agenda)
    // open on today itself.
    setWeekStart(view === "week" ? startOfWeek(today, { weekStartsOn: 1 }) : today)
    setCurrentMonth(today)
    setSelectedDay(today)
  }

  // Drill from a month cell or a day header straight into that single day.
  function openDay(day: Date) {
    setSelectedDay(day)
    setWeekStart(day)
    chooseView("day")
  }

  // The month grid already shows the neighbouring days, so a tap only moves
  // the outline (and the quick-add date). Paging the month is the arrows.
  function selectMonthDay(day: Date) {
    setSelectedDay(day)
  }

  // Jump the current view to contain a date picked in the mini month-picker,
  // without changing which view you're in — month moves month, the day-anchored
  // views move to that day (week snaps to its Monday).
  function goToDate(day: Date) {
    setSelectedDay(day)
    if (view === "month") setCurrentMonth(day)
    else setWeekStart(view === "week" ? startOfWeek(day, { weekStartsOn: 1 }) : day)
    setPickerOpen(false)
  }

  function composeDay(): Date {
    if (view === "month") return selectedDay
    if (view === "day") return weekStart
    return selectedDay
  }

  // Close the month-picker on any click outside the title + popover.
  useEffect(() => {
    if (!pickerOpen) return
    function onDown(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [pickerOpen])

  // Horizontal swipes page the calendar; the touch start is remembered so the
  // end can measure total travel (see swipeAction).
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  function onTouchStart(e: ReactTouchEvent) {
    const t = e.touches[0]
    touchStart.current = { x: t.clientX, y: t.clientY }
  }
  function onTouchEnd(e: ReactTouchEvent) {
    const s = touchStart.current
    touchStart.current = null
    if (!s) return
    const t = e.changedTouches[0]
    const action = swipeAction(t.clientX - s.x, t.clientY - s.y)
    if (action === "next") nextPeriod()
    else if (action === "prev") prevPeriod()
  }

  return (
    // 100dvh follows the visible viewport on phones, and the subtraction
    // matches the padding the dashboard shell actually reserves — with 100vh
    // the bottom of the grid ended up under the tab bar.
    <div className={`flex flex-col ${
      crafted && view === "month"
        ? "max-lg:-mx-3 max-lg:-mt-3 h-[calc(100dvh_-_8.25rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom)_+_0.75rem)] lg:h-[calc(100dvh_-_5.5rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))]"
        : "h-[calc(100dvh_-_8.25rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] lg:h-[calc(100dvh_-_5.5rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))]"
    }`}>
      {crafted ? (
        <CraftedCalendarHeader
          periodLabel={periodLabel}
          view={view}
          pickerOpen={pickerOpen}
          pickerInitial={view === "month" ? currentMonth : weekStart}
          pickerSelected={view === "month" ? selectedDay : weekStart}
          loading={loading}
          filter={overlayFilter}
          onToday={goToday}
          onPrev={prevPeriod}
          onNext={nextPeriod}
          onTogglePicker={() => setPickerOpen(o => !o)}
          onPickDate={goToDate}
          onChooseView={chooseView}
          onSync={() => load(visibleFrom, visibleTo, true)}
          onFilterChange={saveOverlayFilter}
          pickerRef={pickerRef}
          flush={view === "month"}
        />
      ) : (
        <div className="flex items-center justify-between mb-3 flex-shrink-0 gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={goToday}
              className="font-semibold text-xs h-8 px-3">
              Today
            </Button>
            <div className="flex rounded-lg border overflow-hidden">
              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-none border-r" onClick={prevPeriod}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-none" onClick={nextPeriod}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="relative" ref={pickerRef}>
              <button onClick={() => setPickerOpen(o => !o)}
                className="text-lg font-bold hover:text-primary transition-colors whitespace-nowrap"
                aria-label="Jump to a date">
                {periodLabel}
              </button>
              {pickerOpen && (
                <MiniMonthPicker
                  initial={view === "month" ? currentMonth : weekStart}
                  selected={view === "month" ? currentMonth : weekStart}
                  onPick={goToDate}
                />
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <div className="flex min-w-0 rounded-lg border bg-secondary/40 p-0.5 gap-0.5 overflow-x-auto scrollbar-thin max-w-full">
              {VIEW_ORDER.map(v => (
                <button key={v} onClick={() => chooseView(v)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all whitespace-nowrap
                    ${view === v ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setComposeAt({ day: view === "month" ? currentMonth : weekStart })} className="gap-1.5 h-8 text-xs text-muted-foreground hover:text-foreground">
              <Plus className="h-3.5 w-3.5" />
              New
            </Button>
            <Button size="sm" variant="ghost" onClick={() => load(visibleFrom, visibleTo, true)} disabled={loading} className="gap-1.5 h-8 text-xs text-muted-foreground hover:text-foreground">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Sync
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className={`text-sm text-red-400 mb-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 ${
          crafted && view === "month" ? "mx-3 px-3" : "px-3"
        }`}>
          {error} Check that Google Calendar is still connected in Settings, then try Sync.
        </p>
      )}

      {/* Swipe left/right anywhere on the grid to page — a vertical scroll
          through the day never counts (see swipeAction). */}
      <div
        className={`flex min-h-0 flex-1 flex-col scrollbar-thin ${
          crafted && view === "month"
            ? "overflow-hidden"
            : "overflow-y-auto overscroll-y-contain"
        } ${crafted && view === "agenda" ? "touch-pan-y pb-28" : crafted && view !== "month" ? "pb-16" : ""}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {view === "agenda" ? (
          <AgendaView from={weekStart} days={AGENDA_DAYS} events={visibleEvents} now={now} onEventClick={setSelectedEvent} crafted={crafted} />
        ) : view !== "month" ? (
          <TimelineView
            weekStart={weekStart} dayCount={dayCount} events={visibleEvents} now={now}
            crafted={crafted}
            onEventClick={setSelectedEvent}
            onDayClick={openDay}
            onSlotClick={(day, hour) => setComposeAt({ day, hour })}
          />
        ) : crafted ? (
          <CraftedMonthGrid
            currentMonth={currentMonth}
            selectedDay={selectedDay}
            events={visibleEvents}
            onSelectDay={selectMonthDay}
            onEventClick={setSelectedEvent}
            onAdd={() => setComposeAt({ day: selectedDay })}
          />
        ) : (
          <OriginalMonthView currentMonth={currentMonth} events={visibleEvents} onEventClick={setSelectedEvent} onDayClick={openDay} />
        )}
      </div>

      {crafted && view !== "month" && (
        <CalendarFab onClick={() => setComposeAt({ day: composeDay() })} />
      )}

      {composeAt && (
        <NewEventSheet
          day={composeAt.day}
          startHour={composeAt.hour}
          initial={composeAt.initial ?? null}
          canUseDevice={canUseDevice}
          onClose={() => setComposeAt(null)}
          onSaved={() => load(visibleFrom, visibleTo, true)}
        />
      )}

      {selectedEvent && (
        <EventDetail
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onEdit={e => { setSelectedEvent(null); setComposeAt({ day: e.start ? parseEventDate(e.start, e.isAllDay) : new Date(), initial: e }) }}
          onDelete={deleteAppEvent}
          onChanged={() => load(visibleFrom, visibleTo, true)}
        />
      )}
    </div>
  )
}
