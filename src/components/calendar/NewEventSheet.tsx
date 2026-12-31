"use client"

import { useState } from "react"
import { format, parseISO } from "date-fns"
import { X } from "lucide-react"
import { EuroDateInput } from "@/components/ui/EuroDateInput"
import { Button } from "@/components/ui/button"
import { createDeviceEvent } from "@/lib/native/device-calendar"
import { resyncNotifications } from "@/lib/native/notifications"
import { REPEAT_OPTIONS, type Repeat } from "@/lib/recurrence"
import type { CalendarEvent } from "@/lib/calendar-event-model"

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
export function NewEventSheet({ day, startHour, initial, canUseDevice, onClose, onSaved }: {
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
        style={{ paddingBottom: "max(1.75rem, calc(env(safe-area-inset-bottom) + 1.25rem))" }}
        onClick={e => e.stopPropagation()}
      >
        <p className="text-sm font-medium">{editing ? (initial?.repeat ? "Edit series" : "Edit event") : "New event"}</p>
        <input className={field} placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} autoFocus />
        <EuroDateInput className={field} value={date} onChange={setDate} />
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
                  <EuroDateInput className={field} value={repeatUntil} min={date} onChange={setRepeatUntil} ariaLabel="Repeat until (DD/MM/YYYY)" />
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
