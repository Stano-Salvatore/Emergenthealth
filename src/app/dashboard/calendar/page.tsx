"use client"

import { useCallback, useEffect, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from "react"
import {
  addDays, addWeeks, subWeeks, addMonths, subMonths,
  startOfWeek, endOfWeek, startOfMonth, endOfMonth,
  format, isToday, isSameDay, isSameMonth, parseISO,
  eachDayOfInterval,
} from "date-fns"
import {
  ChevronLeft, ChevronRight, RefreshCw, MapPin, X, Clock, Link as LinkIcon, Smartphone,
  Plus, Pencil, Trash2, Repeat as RepeatIcon, Bell, Check, Calendar, Pill, Dumbbell, Timer, Sparkles, Moon,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { createDeviceEvent, isNativeApp as isNativeCalendarApp } from "@/lib/native/device-calendar"
import { swipeAction, initialAnchorDate, anchorAfterViewChange } from "@/lib/calendar-nav"
import { readableEventTitle, eventGlyphName } from "@/lib/calendar-event-label"
import { useIsCrafted } from "@/lib/ui-style"
import { REPEAT_OPTIONS, repeatLabel, type Repeat } from "@/lib/recurrence"
import { resyncNotifications } from "@/lib/native/notifications"

interface CalendarEvent {
  id: string
  title: string
  description: string | null
  location: string | null
  start: string | null
  end: string | null
  isAllDay: boolean
  url: string | null
  color?: string | null
  source?: "google" | "device" | "app"
  /** Set on overlay items — what part of the app produced this. */
  kind?: string
  /** App-owned events: enough to edit or delete from the detail panel. */
  eventId?: string
  occurrence?: string
  repeat?: Repeat | null
  repeatUntil?: string | null
  alertMinutes?: number | null
  /** Overlay reminders: the row, so the panel can tick it. */
  reminderId?: string
}

type ViewMode = "day" | "agenda" | "3day" | "week" | "month"

const VIEW_KEY = "calendar_view"
const DAY_COUNT: Record<string, number> = { day: 1, "3day": 3, week: 7 }
// Agenda runs a fortnight — long enough to plan around, short enough to scan.
const AGENDA_DAYS = 14
const VIEW_LABEL: Record<ViewMode, string> = { day: "Day", agenda: "Agenda", "3day": "3 days", week: "Week", month: "Month" }
// The order the toggle shows them in — shortest span first, like Google's.
const VIEW_ORDER: ViewMode[] = ["day", "3day", "week", "month", "agenda"]

const HOUR_HEIGHT = 56
const HOURS = Array.from({ length: 24 }, (_, i) => i)

// Solid vivid colors — Google Calendar style
const PALETTE = [
  { solid: "bg-blue-600",    light: "bg-blue-500/15 border-l-2 border-blue-500",    dot: "bg-blue-500",    chip: "bg-blue-500/20 text-blue-300 border-l-2 border-blue-500" },
  { solid: "bg-violet-600",  light: "bg-violet-500/15 border-l-2 border-violet-500",  dot: "bg-violet-500",  chip: "bg-violet-500/20 text-violet-300 border-l-2 border-violet-500" },
  { solid: "bg-emerald-600", light: "bg-emerald-500/15 border-l-2 border-emerald-500", dot: "bg-emerald-500", chip: "bg-emerald-500/20 text-emerald-300 border-l-2 border-emerald-500" },
  { solid: "bg-orange-500",  light: "bg-orange-500/15 border-l-2 border-orange-500",  dot: "bg-orange-500",  chip: "bg-orange-500/20 text-orange-300 border-l-2 border-orange-500" },
  { solid: "bg-rose-600",    light: "bg-rose-500/15 border-l-2 border-rose-500",    dot: "bg-rose-500",    chip: "bg-rose-500/20 text-rose-300 border-l-2 border-rose-500" },
  { solid: "bg-cyan-600",    light: "bg-cyan-500/15 border-l-2 border-cyan-500",    dot: "bg-cyan-500",    chip: "bg-cyan-500/20 text-cyan-300 border-l-2 border-cyan-500" },
]

function colorFor(title: string) {
  let h = 0
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

function normHex(color?: string | null): string | null {
  if (!color) return null
  const s = color.trim()
  return /^#?[0-9a-fA-F]{6}$/.test(s) ? (s.startsWith("#") ? s : `#${s}`) : null
}

// Visual for an event chip/block: the phone-calendar colour when the event
// carries one (so it matches Samsung), otherwise the hashed palette.
//  - "chip"/"block": a soft tinted fill with a coloured left bar (Samsung-style
//    pastel look) rather than a fully-saturated block.
//  - "accent": the full solid colour, for the small bar/dot in the detail panel.
function eventVisual(
  event: CalendarEvent,
  variant: "chip" | "block" | "accent",
): { className?: string; style?: CSSProperties } {
  const hex = normHex(event.color)
  if (!hex) {
    const c = colorFor(event.title)
    return { className: variant === "chip" ? c.chip : c.solid }
  }
  if (variant === "accent") return { style: { backgroundColor: hex } }
  return { style: { backgroundColor: `${hex}33`, borderLeft: `3px solid ${hex}` } }
}

// Local-midnight timestamp, for whole-day range comparisons.
function dayKey(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

// Whether a (possibly multi-day) event covers the given day, so multi-day
// events render across every day they span instead of only their start.
function eventCoversDay(e: CalendarEvent, day: Date): boolean {
  if (!e.start) return false
  const start = parseEventDate(e.start, e.isAllDay)
  const d = dayKey(day)
  if (!e.end) return dayKey(start) === d
  let end = parseEventDate(e.end, e.isAllDay)
  // All-day end is exclusive (midnight after the last day), so step back one.
  if (e.isAllDay) end = addDays(end, -1)
  return d >= dayKey(start) && d <= dayKey(end)
}

const EVENT_GLYPH: Record<ReturnType<typeof eventGlyphName>, LucideIcon> = {
  MapPin, Bell, Pill, Check, Dumbbell, Timer, Sparkles, Moon, Calendar, Clock,
}

function EventChipLabel({ event, crafted }: { event: CalendarEvent; crafted: boolean }) {
  if (!crafted) return <>{event.title}</>
  const Icon = EVENT_GLYPH[eventGlyphName(event.kind, event.title)]
  return (
    <span className="flex items-center gap-1 min-w-0">
      <Icon className="h-3 w-3 shrink-0 opacity-90" aria-hidden />
      <span className="truncate">{readableEventTitle(event)}</span>
    </span>
  )
}

function parseEventDate(dateStr: string, isAllDay: boolean): Date {
  // Take only the date part so both "2026-07-25" and a full ISO string
  // ("2026-07-25T00:00:00.000Z", as device all-day events used to send) parse
  // to local midnight rather than an Invalid Date.
  if (isAllDay) return new Date(dateStr.slice(0, 10) + "T00:00:00")
  return parseISO(dateStr)
}

// Places a day's timed events so overlapping ones sit side by side. Every
// block used to be drawn the full width of its column, which meant two events
// at the same time landed exactly on top of each other and the one underneath
// was invisible.
//
// Events are grouped into clusters of mutually-overlapping blocks; within a
// cluster each event takes the first column that is free by the time it
// starts, and the cluster is divided into as many columns as it needed.
interface PositionedEvent {
  evt: CalendarEvent
  top: number
  height: number
  leftPct: number
  widthPct: number
}

const MIN_EVENT_MS = 15 * 60 * 1000

function layoutDayEvents(events: CalendarEvent[], day: Date): PositionedEvent[] {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  const dayEnd = dayStart + 24 * 60 * 60 * 1000

  const spans = events
    .flatMap(e => {
      if (!e.start) return []
      const rawStart = parseISO(e.start).getTime()
      const rawEnd = e.end ? parseISO(e.end).getTime() : rawStart + 60 * 60 * 1000
      if (Number.isNaN(rawStart) || Number.isNaN(rawEnd)) return []
      // Clamp to this day so an event running past midnight shows on both days
      // rather than only the one it started on.
      const start = Math.max(rawStart, dayStart)
      const end = Math.min(Math.max(rawEnd, start + MIN_EVENT_MS), dayEnd)
      if (end <= dayStart || start >= dayEnd) return []
      return [{ evt: e, start, end }]
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const out: PositionedEvent[] = []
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
    for (const item of cluster) {
      const col = columnOf.get(item) ?? 0
      out.push({
        evt: item.evt,
        top: ((item.start - dayStart) / 3600000) * HOUR_HEIGHT,
        height: Math.max(22, ((item.end - item.start) / 3600000) * HOUR_HEIGHT),
        leftPct: (col / cols) * 100,
        widthPct: 100 / cols,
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

  return out
}


// ── Event Detail Panel ────────────────────────────────────────────────────────

function EventDetail({ event, onClose, onEdit, onDelete, onChanged }: {
  event: CalendarEvent
  onClose: () => void
  onEdit: (e: CalendarEvent) => void
  onDelete: (e: CalendarEvent, scope: "occurrence" | "series") => Promise<void>
  onChanged: () => void
}) {
  const crafted = useIsCrafted()
  const v = eventVisual(event, "accent")
  const start = event.start ? (event.isAllDay ? parseEventDate(event.start, true) : parseISO(event.start)) : null
  const end = event.end ? (event.isAllDay ? parseEventDate(event.end, true) : parseISO(event.end)) : null
  const isAppEvent = event.source === "app" && event.kind === "event" && !!event.eventId
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  async function tickReminder() {
    if (!event.reminderId) return
    setBusy(true)
    await fetch(`/api/reminders/${event.reminderId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isCompleted: true }),
    }).catch(() => null)
    setBusy(false)
    onChanged()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-sm rounded-2xl border bg-card shadow-2xl shadow-black/40 p-5 space-y-3"
        style={{ borderTop: "3px solid" }}
        onClick={e => e.stopPropagation()}
      >
        <div className={`absolute top-0 left-0 right-0 h-0.5 rounded-t-2xl ${v.className ?? ""}`} style={v.style} />
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className={`h-3 w-3 rounded-sm shrink-0 ${v.className ?? ""}`} style={v.style} />
            <h3 className="font-semibold text-base leading-snug">{crafted ? readableEventTitle(event) : event.title}</h3>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground shrink-0 mt-0.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        {start && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {event.isAllDay
              ? format(start, "EEEE, MMMM d")
              : `${format(start, "EEE, MMM d · HH:mm")}${end ? ` – ${format(end, "HH:mm")}` : ""}`}
          </div>
        )}

        {event.location && (
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{event.location}</span>
          </div>
        )}

        {event.description && (
          <p className="text-sm text-muted-foreground leading-relaxed line-clamp-4 whitespace-pre-wrap">
            {event.description.replace(/<[^>]+>/g, "")}
          </p>
        )}

        {event.url && (
          <a href={event.url} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-primary hover:underline">
            <LinkIcon className="h-3 w-3" /> Open in Google Calendar
          </a>
        )}

        {event.source === "device" && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Smartphone className="h-3 w-3 shrink-0" /> From your phone calendar
          </div>
        )}

        {isAppEvent && (event.repeat || event.alertMinutes != null) && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {event.repeat && (
              <span className="inline-flex items-center gap-1"><RepeatIcon className="h-3 w-3" /> {repeatLabel(event.repeat, event.occurrence ?? null)}{event.repeatUntil ? ` until ${event.repeatUntil}` : ""}</span>
            )}
            {event.alertMinutes != null && (
              <span className="inline-flex items-center gap-1"><Bell className="h-3 w-3" /> {event.alertMinutes === 0 ? "at start" : `${event.alertMinutes} min before`}</span>
            )}
          </div>
        )}

        {/* Only the app's own rows can be changed here; Google's and the
            phone's belong to their apps, and the overlay's other kinds
            (doses, habits) are edited where they live. */}
        {isAppEvent && (
          <div className="flex items-center gap-2 pt-1 border-t border-border/60">
            <Button size="sm" variant="outline" className="gap-1.5 h-8 text-xs" onClick={() => onEdit(event)}>
              <Pencil className="h-3 w-3" /> Edit{event.repeat ? " series" : ""}
            </Button>
            {!confirm ? (
              <Button size="sm" variant="ghost" className="gap-1.5 h-8 text-xs text-muted-foreground hover:text-destructive" onClick={() => setConfirm(true)}>
                <Trash2 className="h-3 w-3" /> Delete
              </Button>
            ) : event.repeat ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button size="sm" variant="destructive" className="h-8 text-xs" disabled={busy} onClick={async () => { setBusy(true); await onDelete(event, "occurrence"); setBusy(false) }}>This day</Button>
                <Button size="sm" variant="destructive" className="h-8 text-xs" disabled={busy} onClick={async () => { setBusy(true); await onDelete(event, "series"); setBusy(false) }}>Whole series</Button>
                <button onClick={() => setConfirm(false)} className="text-xs text-muted-foreground">Cancel</button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="destructive" className="h-8 text-xs" disabled={busy} onClick={async () => { setBusy(true); await onDelete(event, "series"); setBusy(false) }}>Confirm delete</Button>
                <button onClick={() => setConfirm(false)} className="text-xs text-muted-foreground">Cancel</button>
              </div>
            )}
          </div>
        )}

        {event.kind === "reminder" && event.reminderId && (
          <div className="flex items-center gap-2 pt-1 border-t border-border/60">
            <Button size="sm" variant="outline" className="gap-1.5 h-8 text-xs" disabled={busy} onClick={tickReminder}>
              <Check className="h-3 w-3" /> Mark done
            </Button>
            <a href="/dashboard/reminders" className="text-xs text-primary hover:underline">Open reminders</a>
          </div>
        )}
        {event.source === "app" && event.kind !== "event" && event.kind !== "reminder" && event.url && (
          <a href={event.url} className="flex items-center gap-1.5 text-xs text-primary hover:underline">
            <LinkIcon className="h-3 w-3" /> Open in the app
          </a>
        )}
      </div>
    </div>
  )
}

// ── Month View ────────────────────────────────────────────────────────────────


// A plain reading of the next fortnight: one row per day, each day's items in
// time order, days with nothing on them collapsed to a line. The grid views
// answer "when am I free"; this answers "what is today", which is the question
// a phone gets asked far more often — and the one the overlay makes worth
// asking, now that doses and habits sit beside the meetings.

const ALERT_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "No alert" },
  { value: 0, label: "At start" },
  { value: 10, label: "10 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
  { value: 24 * 60, label: "1 day" },
]

// The composer writes the app's own events, so it works on the web and with
// nothing connected. Inside the Android app it can instead hand the event to
// the phone's calendar (which syncs on to Google itself) — an option, not
// the default, because an event the app owns is one it can edit, repeat and
// alert about; a phone-calendar event it can only read back.
function NewEventSheet({ day, startHour, initial, canUseDevice, onClose, onSaved }: {
  day: Date
  /** Hour tapped in a grid view, so the composer opens on that slot. */
  startHour?: number
  /** An app event being edited — the whole series when it repeats. */
  initial?: CalendarEvent | null
  canUseDevice: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const hh = (h: number) => `${String(Math.max(0, Math.min(23, h))).padStart(2, "0")}:00`
  const initStart = initial?.start && !initial.isAllDay ? parseISO(initial.start) : null
  const initEnd = initial?.end && !initial.isAllDay ? parseISO(initial.end) : null
  const [title, setTitle] = useState(initial?.title ?? "")
  const [date, setDate] = useState(initial?.occurrence ?? (initial?.start ? initial.start.slice(0, 10) : format(day, "yyyy-MM-dd")))
  const [startTime, setStartTime] = useState(initStart ? format(initStart, "HH:mm") : startHour != null ? hh(startHour) : "09:00")
  const [endTime, setEndTime] = useState(initEnd ? format(initEnd, "HH:mm") : startHour != null ? hh(startHour + 1) : "10:00")
  const [allDay, setAllDay] = useState(initial?.isAllDay ?? false)
  const [location, setLocation] = useState(initial?.location ?? "")
  const [description, setDescription] = useState(initial?.description ?? "")
  const [repeat, setRepeat] = useState<Repeat | null>(initial?.repeat ?? null)
  const [repeatUntil, setRepeatUntil] = useState(initial?.repeatUntil ?? "")
  const [alert, setAlert] = useState<number | null>(initial?.alertMinutes ?? null)
  const [where, setWhere] = useState<"app" | "device">("app")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = !!initial?.eventId

  async function save() {
    if (!title.trim()) { setError("Give it a title"); return }
    if (!allDay && endTime <= startTime) { setError("The end is before the start"); return }
    setSaving(true)
    setError(null)

    if (where === "device" && !editing) {
      const [y, mo, d] = date.split("-").map(Number)
      const mk = (hhmm: string) => {
        const [h, m] = hhmm.split(":").map(Number)
        return new Date(y, mo - 1, d, h || 0, m || 0)
      }
      const res = await createDeviceEvent({
        title: title.trim(),
        start: allDay ? new Date(y, mo - 1, d) : mk(startTime),
        end: allDay ? new Date(y, mo - 1, d, 23, 59) : mk(endTime),
        isAllDay: allDay,
        location: location.trim() || null,
        description: description.trim() || null,
      })
      setSaving(false)
      if (!res.ok) { setError(res.reason); return }
      onSaved()
      onClose()
      return
    }

    const body = {
      title: title.trim(),
      description: description.trim() || null,
      location: location.trim() || null,
      isAllDay: allDay,
      // Local wall-clock strings; the server reads them in the user's zone.
      start: allDay ? date : `${date}T${startTime}`,
      end: allDay ? null : `${date}T${endTime}`,
      repeat,
      repeatUntil: repeat && repeatUntil ? repeatUntil : null,
      alertMinutes: alert,
    }
    const res = await fetch(editing ? `/api/events/${initial!.eventId}` : "/api/events", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null)
    setSaving(false)
    if (!res || !res.ok) {
      const err = await res?.json().catch(() => null) as { error?: string } | null
      setError(err?.error ?? "Couldn't save the event.")
      return
    }
    resyncNotifications().catch(() => {})
    onSaved()
    onClose()
  }

  const field = "w-full rounded-lg bg-secondary/60 border border-border px-3 py-2 text-sm"
  const chip = (on: boolean) => `text-xs px-2.5 py-1 rounded-full border transition-colors ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-muted-foreground"}`

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-sm max-h-[92dvh] overflow-y-auto bg-background border border-border rounded-t-2xl sm:rounded-2xl p-4 space-y-3"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
        onClick={e => e.stopPropagation()}
      >
        <p className="text-sm font-medium">{editing ? (initial?.repeat ? "Edit series" : "Edit event") : "New event"}</p>
        <input className={field} placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
        <input className={field} type="date" value={date} onChange={e => setDate(e.target.value)} />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} />
          All day
        </label>
        {!allDay && (
          <div className="flex gap-2">
            <input className={field} type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
            <input className={field} type="time" value={endTime} onChange={e => setEndTime(e.target.value)} />
          </div>
        )}
        <input className={field} placeholder="Place (optional)" value={location} onChange={e => setLocation(e.target.value)} />
        <input className={field} placeholder="Notes (optional)" value={description} onChange={e => setDescription(e.target.value)} />

        {where === "app" && (
          <>
            <div>
              <p className="text-[11px] text-muted-foreground mb-1.5">Repeat</p>
              <div className="flex flex-wrap gap-1.5">
                {REPEAT_OPTIONS.map(o => (
                  <button key={o.label} type="button" onClick={() => setRepeat(o.value)} className={chip(repeat === o.value)}>{o.label}</button>
                ))}
              </div>
              {repeat && (
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-[11px] text-muted-foreground shrink-0">Until</span>
                  <input className={field} type="date" value={repeatUntil} min={date} onChange={e => setRepeatUntil(e.target.value)} />
                  {repeatUntil && <button type="button" onClick={() => setRepeatUntil("")} className="text-muted-foreground" aria-label="No end"><X className="h-3 w-3" /></button>}
                </div>
              )}
            </div>
            {!allDay && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-1.5">Alert</p>
                <div className="flex flex-wrap gap-1.5">
                  {ALERT_OPTIONS.map(o => (
                    <button key={o.label} type="button" onClick={() => setAlert(o.value)} className={chip(alert === o.value)}>{o.label}</button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {canUseDevice && !editing && (
          <div>
            <p className="text-[11px] text-muted-foreground mb-1.5">Save to</p>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => setWhere("app")} className={chip(where === "app")}>This app</button>
              <button type="button" onClick={() => setWhere("device")} className={chip(where === "device")}>Phone calendar</button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">
              {where === "app"
                ? "Editable here, can repeat and alert, works offline."
                : "Goes to the phone's calendar, which syncs it on to Google. Read-only here afterwards."}
            </p>
          </div>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2 pt-1">
          <Button size="sm" variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button size="sm" className="flex-1" onClick={save} disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Save"}</Button>
        </div>
      </div>
    </div>
  )
}

function AgendaView({ from, days, events, now, onEventClick, crafted }: {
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
    <div className="rounded-xl border border-border overflow-hidden divide-y divide-border/60">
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
                      // Same colour rules the grid views use, so an event
                      // doesn't change colour when the view changes.
                      const v = eventVisual(e, "accent")
                      return <span className={`w-1 self-stretch rounded-full shrink-0 ${v.className ?? ""}`} style={v.style} />
                    })()}
                    <span className="text-[11px] font-mono text-muted-foreground w-11 shrink-0">
                      {e.isAllDay ? "all day" : start ? format(start, "HH:mm") : ""}
                    </span>
                    <span className="text-sm min-w-0 flex-1 truncate"><EventChipLabel event={e} crafted={crafted} /></span>
                    {e.source === "app" && (
                      // Says plainly that this line came from the app rather
                      // than a calendar the user keeps elsewhere.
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

function MonthView({ currentMonth, events, onEventClick, onDayClick, crafted }: {
  currentMonth: Date
  events: CalendarEvent[]
  onEventClick: (e: CalendarEvent) => void
  /** Tap a day cell to open just that day. */
  onDayClick?: (day: Date) => void
  crafted: boolean
}) {
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  // Exactly the weeks this month touches. It always drew six rows, so most
  // months carried a whole row of empty cells — costly on a phone.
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
      {/* day-of-week header */}
      <div className="grid grid-cols-7 border-b flex-shrink-0">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
          <div key={i} className={`py-2.5 text-center text-xs font-semibold uppercase tracking-wider
            ${i >= 5 ? "text-muted-foreground/50" : "text-muted-foreground/70"}`}>{d}</div>
        ))}
      </div>

      {/* grid */}
      <div className="flex-1 grid" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }}>
        {weeks.map((week, wi) => (
          <div key={wi} className="grid grid-cols-7 border-b last:border-b-0">
            {week.map((day, di) => {
              const inMonth = day.getMonth() === currentMonth.getMonth()
              const today = isToday(day)
              const isWeekend = di >= 5
              const dayEvents = eventsOnDay(day)
              return (
                // The cell drills into that day; the event chips inside stop the
                // click so they open the event instead. "+N more" also drills in.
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
                      const v = eventVisual(evt, "chip")
                      return (
                        <button key={evt.id} onClick={e => { e.stopPropagation(); onEventClick(evt) }}
                          className={`w-full text-left text-[11px] font-medium px-1.5 py-[3px] rounded-[4px] truncate transition-all hover:brightness-110 ${v.className ?? "text-foreground/90"}`}
                          style={v.style}>
                          {!evt.isAllDay && evt.start && (
                            <span className="opacity-60 mr-1 font-normal">{format(parseISO(evt.start), "H:mm")}</span>
                          )}
                          {crafted ? readableEventTitle(evt) : evt.title}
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

// ── Week View ─────────────────────────────────────────────────────────────────

function WeekView({ weekStart, dayCount, events, now, onEventClick, onDayClick, onSlotClick, crafted }: {
  weekStart: Date
  dayCount: number
  events: CalendarEvent[]
  now: Date
  onEventClick: (e: CalendarEvent) => void
  /** Tap a day's header to open just that day, like Google/Samsung. */
  onDayClick?: (day: Date) => void
  /** Tap an empty hour to start a new event there (native only). */
  onSlotClick?: (day: Date, hour: number) => void
  crafted: boolean
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const days = Array.from({ length: dayCount }, (_, i) => addDays(weekStart, i))
  const nowTop = (now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_HEIGHT
  const todayInWeek = days.some(d => isToday(d))

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.scrollTop = Math.max(0, now.getHours() - 2) * HOUR_HEIGHT
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function timedEventsFor(day: Date) {
    // eventCoversDay rather than a start-day match, so an event running across
    // midnight appears on both days (clamped to each by layoutDayEvents).
    return events.filter(e => !e.isAllDay && e.start && eventCoversDay(e, day))
  }
  function allDayEventsFor(day: Date) {
    return events.filter(e => e.isAllDay && eventCoversDay(e, day))
  }

  return (
    <div className="flex-1 overflow-hidden rounded-xl border bg-card flex flex-col">
      {/* day headers */}
      <div className="flex flex-shrink-0 border-b bg-card">
        <div className="w-14 shrink-0 border-r" />
        {days.map((day, i) => {
          const today = isToday(day)
          const isWeekend = dayCount === 7 && i >= 5
          // Single-day view has nowhere narrower to drill into, so its header
          // isn't a button; the multi-day views open the tapped day.
          const drillable = dayCount > 1 && onDayClick
          return (
            <button
              key={i}
              type="button"
              disabled={!drillable}
              onClick={drillable ? () => onDayClick!(day) : undefined}
              className={`flex-1 flex flex-col items-center py-2.5 border-r last:border-r-0 select-none
                ${today ? "bg-primary/5" : ""} ${drillable ? "cursor-pointer hover:bg-secondary/40 transition-colors" : ""}`}>
              <span className={`text-[10px] font-bold uppercase tracking-widest
                ${today ? "text-primary" : isWeekend ? "text-muted-foreground/50" : "text-muted-foreground/70"}`}>
                {format(day, dayCount <= 3 ? "EEEE" : "EEE")}
              </span>
              <span className={`mt-1 h-8 w-8 flex items-center justify-center rounded-full text-sm font-bold
                ${today ? "bg-primary text-white shadow-sm shadow-primary/40" : isWeekend ? "text-muted-foreground/60" : "text-foreground"}`}>
                {format(day, "d")}
              </span>
            </button>
          )
        })}
      </div>

      {/* all-day row */}
      {days.some(d => allDayEventsFor(d).length > 0) && (
        <div className="flex flex-shrink-0 border-b min-h-[2rem]">
          <div className="w-14 shrink-0 border-r flex items-start justify-end pr-2 pt-1.5">
            <span className="text-[9px] text-muted-foreground/50 uppercase tracking-wide">all day</span>
          </div>
          {days.map((day, i) => {
            const evts = allDayEventsFor(day)
            return (
              <div key={i} className={`flex-1 border-r last:border-r-0 px-0.5 py-0.5 space-y-0.5 ${isToday(day) ? "bg-primary/5" : ""}`}>
                {evts.map(evt => {
                  const v = eventVisual(evt, "block")
                  return (
                    <button key={evt.id} onClick={() => onEventClick(evt)}
                      className={`w-full text-[11px] font-semibold px-1.5 py-[3px] rounded-[4px] truncate text-left text-white transition-all hover:brightness-110 ${v.className ?? ""}`}
                      style={v.style}>
                      <EventChipLabel event={evt} crafted={crafted} />
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}

      {/* scrollable time grid */}
      <div ref={gridRef} className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="flex relative" style={{ height: 24 * HOUR_HEIGHT }}>
          {/* time labels */}
          <div className="w-14 shrink-0 relative pointer-events-none border-r border-border/30">
            {HOURS.map(h => (
              <div key={h} className="absolute right-2 text-[10px] text-muted-foreground/50 select-none tabular-nums"
                style={{ top: h * HOUR_HEIGHT - 7, lineHeight: 1 }}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>

          {days.map((day, dayIdx) => {
            const today = isToday(day)
            const isWeekend = dayCount === 7 && dayIdx >= 5
            const dayEvents = timedEventsFor(day)
            return (
              <div key={dayIdx} className={`flex-1 relative border-r last:border-r-0
                ${today ? "bg-primary/[0.03]" : isWeekend ? "bg-secondary/10" : ""}`}>
                {/* hour lines */}
                {HOURS.map(h => (
                  <div key={h} className="absolute left-0 right-0 border-t border-border/20" style={{ top: h * HOUR_HEIGHT }} />
                ))}
                {/* half-hour lines */}
                {HOURS.map(h => (
                  <div key={`h${h}`} className="absolute left-0 right-0 border-t border-border/8" style={{ top: h * HOUR_HEIGHT + HOUR_HEIGHT / 2 }} />
                ))}

                {/* tap an empty hour to start an event there. These sit beneath
                    the event blocks (z-0 vs z-10), so tapping an event still
                    opens it and only bare grid starts a new one. */}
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

                {/* current time indicator */}
                {today && todayInWeek && (
                  <div className="absolute left-0 right-0 z-20 flex items-center pointer-events-none" style={{ top: nowTop }}>
                    <div className="h-2.5 w-2.5 rounded-full bg-red-500 -ml-[5px] shrink-0 shadow shadow-red-500/50" />
                    <div className="flex-1 h-px bg-red-500 opacity-80" />
                  </div>
                )}

                {/* events — laid out so overlaps sit side by side */}
                {layoutDayEvents(dayEvents, day).map(({ evt, top, height, leftPct, widthPct }) => {
                  if (!evt.start) return null
                  const v = eventVisual(evt, "block")
                  return (
                    <button key={`${evt.id}-${day.toDateString()}`} onClick={() => onEventClick(evt)}
                      className={`absolute rounded-[5px] px-1.5 overflow-hidden
                        hover:brightness-110 active:scale-[0.98] transition-all z-10 text-left text-white ${v.className ?? ""}`}
                      style={{
                        top: top + 1,
                        height: height - 2,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        ...v.style,
                      }}>
                      <p className="text-[11px] font-semibold leading-tight truncate"><EventChipLabel event={evt} crafted={crafted} /></p>
                      {height > 28 && (
                        <p className="text-[10px] leading-tight opacity-80 truncate">
                          {format(parseISO(evt.start), "HH:mm")}{evt.end ? ` – ${format(parseISO(evt.end), "HH:mm")}` : ""}
                        </p>
                      )}
                      {height > 52 && evt.location && (
                        <p className="text-[10px] leading-tight opacity-70 flex items-center gap-0.5 mt-0.5">
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">{evt.location}</span>
                        </p>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ── Mini month picker ─────────────────────────────────────────────────────────

// The little calendar that drops from the title, the way Google's and Samsung's
// do: page through months, tap a day to jump the current view straight to it.
function MiniMonthPicker({ initial, selected, onPick }: {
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
                ${sel ? "bg-primary text-white"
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

// ── Main Page ─────────────────────────────────────────────────────────────────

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
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(new Date())
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)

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
  }, [])

  useEffect(() => { setCanUseDevice(isNativeCalendarApp()) }, [])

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
      : `${format(weekStart, "d MMM")} – ${format(spanEndDay, "d MMM yyyy")}`

  function prevPeriod() {
    if (view === "month") setCurrentMonth(m => subMonths(m, 1))
    else if (view === "day") setWeekStart(w => addDays(w, -1))
    else if (view === "3day") setWeekStart(w => addDays(w, -3))
    else setWeekStart(w => subWeeks(w, 1))
  }
  function nextPeriod() {
    if (view === "month") setCurrentMonth(m => addMonths(m, 1))
    else if (view === "day") setWeekStart(w => addDays(w, 1))
    else if (view === "3day") setWeekStart(w => addDays(w, 3))
    else setWeekStart(w => addWeeks(w, 1))
  }
  function goToday() {
    // Week snaps to its Monday; the day-anchored views (day, 3-day, agenda)
    // open on today itself.
    setWeekStart(view === "week" ? startOfWeek(new Date(), { weekStartsOn: 1 }) : new Date())
    setCurrentMonth(new Date())
  }

  // Drill from a month cell or a day header straight into that single day.
  function openDay(day: Date) {
    setWeekStart(day)
    chooseView("day")
  }

  // Jump the current view to contain a date picked in the mini month-picker,
  // without changing which view you're in — month moves month, the day-anchored
  // views move to that day (week snaps to its Monday).
  function goToDate(day: Date) {
    if (view === "month") setCurrentMonth(day)
    else setWeekStart(view === "week" ? startOfWeek(day, { weekStartsOn: 1 }) : day)
    setPickerOpen(false)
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
    <div className="flex flex-col h-[calc(100dvh_-_8.25rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] lg:h-[calc(100dvh_-_5.5rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))]">
      <div className="crafted-only mb-3 shrink-0">
        <CraftedHeader />
      </div>
      {/* ── toolbar ── */}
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

        {/* min-w-0 down the chain: a flex child never shrinks below its
            content otherwise, so the toggle's own scroll never engaged and
            the row ran off a 390px phone instead. */}
        <div className="flex items-center gap-2 min-w-0 max-w-full">
          {/* view toggle — pill style. Scrolls sideways rather than wrapping
              when five options are too wide for a narrow phone. */}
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

      {error && (
        <p className="text-sm text-red-400 mb-3 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20">
          {error} Check that Google Calendar is still connected in Settings, then try Sync.
        </p>
      )}

      {/* Swipe left/right anywhere on the grid to page — a vertical scroll
          through the day never counts (see swipeAction). */}
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto scrollbar-thin" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {view === "agenda" ? (
          <AgendaView from={weekStart} days={AGENDA_DAYS} events={events} now={now} onEventClick={setSelectedEvent} crafted={crafted} />
        ) : view !== "month" ? (
          <WeekView
            weekStart={weekStart} dayCount={dayCount} events={events} now={now}
            onEventClick={setSelectedEvent}
            onDayClick={openDay}
            onSlotClick={(day, hour) => setComposeAt({ day, hour })}
            crafted={crafted}
          />
        ) : (
          <MonthView currentMonth={currentMonth} events={events} onEventClick={setSelectedEvent} onDayClick={openDay} crafted={crafted} />
        )}
      </div>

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
