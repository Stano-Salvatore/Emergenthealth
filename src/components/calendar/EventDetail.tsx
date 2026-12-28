"use client"

import { useState } from "react"
import { format, parseISO } from "date-fns"
import {
  MapPin, X, Clock, Link as LinkIcon, Smartphone, Pencil, Trash2,
  Repeat as RepeatIcon, Bell, Check,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { eventVisual } from "@/lib/calendar-colors"
import { cleanEventDescription, cleanEventText, detailEventTitle, isDailySummaryEvent } from "@/lib/calendar-event-label"
import { parseEventDate, type CalendarEvent } from "@/lib/calendar-event-model"
import { repeatLabel } from "@/lib/recurrence"
import { useIsCrafted } from "@/lib/ui-style"

export function EventDetail({ event, onClose, onEdit, onDelete, onChanged }: {
  event: CalendarEvent
  onClose: () => void
  onEdit: (e: CalendarEvent) => void
  onDelete: (e: CalendarEvent, scope: "occurrence" | "series") => Promise<void>
  onChanged: () => void
}) {
  const crafted = useIsCrafted()
  const v = eventVisual(event, "accent", crafted)
  const start = event.start ? (event.isAllDay ? parseEventDate(event.start, true) : parseISO(event.start)) : null
  const end = event.end ? (event.isAllDay ? parseEventDate(event.end, true) : parseISO(event.end)) : null
  const isAppEvent = event.source === "app" && event.kind === "event" && !!event.eventId
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const summary = isDailySummaryEvent(event)
  const description = cleanEventDescription(event.description)
  const location = cleanEventText(event.location)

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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-4 pt-4 pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1.25rem))] sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-2xl border bg-card shadow-2xl shadow-black/40 p-5 space-y-3"
        style={{ borderTop: "3px solid" }}
        onClick={e => e.stopPropagation()}
      >
        <div className={`absolute top-0 left-0 right-0 h-0.5 rounded-t-2xl ${v.className ?? ""}`} style={v.style} />
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className={`h-3 w-3 rounded-sm shrink-0 ${v.className ?? ""}`} style={v.style} />
            <h3 className="font-semibold text-base leading-snug">{detailEventTitle(event, crafted)}</h3>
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

        {location && (
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{location}</span>
          </div>
        )}

        {description && (
          <p className={`text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap ${summary ? "" : "line-clamp-4"}`}>
            {description}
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
