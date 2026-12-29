"use client"

import { useCallback, useEffect, useState } from "react"
import { Capacitor } from "@capacitor/core"
import { headStatus, activityStatus } from "@/lib/native/bubble"
import { getNotificationPermission } from "@/lib/native/notifications"
import { readBackgroundLocationEnabled, startBackgroundLocation } from "@/lib/native/background-location"
import { getLastLocationStartFailure, nativeLocationStatus } from "@/lib/native/location-service"
import { getAutoSpeak, speechSupported } from "@/lib/voice"
import { settingsAnchorFor, statusNeedsLook, type StatusRow } from "@/lib/status-rows"
import { jumpToSettings } from "@/lib/settings-jump"
import { ChevronRight } from "lucide-react"

type DeviceRow = StatusRow & { action?: { label: string; run: () => Promise<unknown> } }

export function DeviceStatusChips({ showAll = false }: { showAll?: boolean }) {
  const [rows, setRows] = useState<DeviceRow[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return
    const [notif, head, loc, svc, motion] = await Promise.all([
      getNotificationPermission().catch(() => "unavailable" as const),
      headStatus().catch(() => null),
      readBackgroundLocationEnabled().catch(() => ({ enabled: false, failure: null })),
      nativeLocationStatus().catch(() => null),
      activityStatus().catch(() => ({ available: false, permitted: false, tracking: false })),
    ])
    const out: DeviceRow[] = []
    out.push(notif === "granted"
      ? { id: "d-notif", group: "Notifications", label: "This phone", tone: "ok", value: "notifications allowed" }
      : { id: "d-notif", group: "Notifications", label: "This phone", tone: "warn", value: notif === "denied" ? "notifications blocked" : "notifications not allowed yet" })
    if (head) {
      out.push(!head.granted
        ? { id: "d-head", group: "Emergy", label: "Chat head", tone: "off", value: "overlay permission off" }
        : head.running
          ? { id: "d-head", group: "Emergy", label: "Chat head", tone: "ok", value: head.keep ? "floating, stays after close" : "floating" }
          : { id: "d-head", group: "Emergy", label: "Chat head", tone: head.keep ? "warn" : "off", value: head.keep ? "should be floating but isn't" : "put away" })
      if (head.batteryUnrestricted === false) {
        out.push({ id: "d-batt", group: "Emergy", label: "Battery", tone: "warn", value: "Battery optimised — Android may pause background sync", detail: "Settings → Emergy floating → Allow background" })
      }
    }
    if (!loc.enabled) {
      out.push(loc.failure
        ? { id: "d-loc", group: "Data", label: "Background location", tone: "warn",
            value: "couldn't read the switch", detail: loc.failure }
        : { id: "d-loc", group: "Data", label: "Background location", tone: "off", value: "off" })
    } else if (svc) {
      out.push(svc.running
        ? { id: "d-loc", group: "Data", label: "Background location", tone: "ok", value: "tracking, survives closing the app" }
        : {
            id: "d-loc", group: "Data", label: "Background location", tone: "warn",
            value: "should be tracking but isn't",
            detail: svc.lastFault
              || svc.restartFault
              || getLastLocationStartFailure()
              || (!svc.keep ? "the phone's tracking flag is off — the service gave up rather than being stopped" : undefined)
              || (svc.background && svc.batteryUnrestricted ? "permissions are fine — it just stopped" : undefined),
            action: { label: "Start now", run: startBackgroundLocation },
          })
      if (svc.uploadFault) {
        const stuck = svc.queued ?? 0
        out.push({
          id: "d-loc-upload", group: "Data", label: "Location uploads", tone: "warn",
          value: stuck > 0 ? `${stuck} update${stuck === 1 ? "" : "s"} waiting to sync` : "not getting through",
          detail: svc.uploadFault,
        })
      }
      if (svc.fine && !svc.background) {
        out.push({ id: "d-loc-bg", group: "Data", label: "Location permission", tone: "warn", value: "only while using the app", detail: "Set it to Allow all the time" })
      }
      if (!svc.batteryUnrestricted && !out.some(r => r.id === "d-batt")) {
        out.push({ id: "d-batt", group: "Data", label: "Battery", tone: "warn", value: "Battery optimised — Android may pause tracking", detail: "Settings → Automatic place check-ins → Allow background" })
      }
    } else {
      out.push({ id: "d-loc", group: "Data", label: "Background location", tone: loc.failure ? "warn" : "ok", value: loc.failure ? loc.failure : "tracking while the app is open" })
    }
    if (speechSupported()) {
      out.push(getAutoSpeak()
        ? { id: "d-voice", group: "Emergy", label: "Voice", tone: "ok", value: "reads replies aloud" }
        : { id: "d-voice", group: "Emergy", label: "Voice", tone: "off", value: "silent", detail: "Settings → Voice → Read replies aloud" })
    }
    if (motion.available) {
      out.push({ id: "d-motion", group: "Data", label: "Motion", tone: motion.tracking ? "ok" : "off", value: motion.tracking ? "tracking" : motion.permitted ? "off" : "no permission" })
    }
    setRows(out)
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    void (async () => { await load() })()
    const onVisible = () => { if (document.visibilityState === "visible") void load() }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [load])

  if (!rows || rows.length === 0) return null
  const visible = rows.filter(r => showAll || statusNeedsLook(r))
  if (visible.length === 0) return null
  return (
    <div className="pt-1 sm:col-span-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 pt-1">This phone</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
        {visible.map(r => {
          const href = settingsAnchorFor(r.id)
          const toneDot = r.tone === "ok" ? "bg-status-on" : r.tone === "warn" ? "bg-status-watch" : r.tone === "bad" ? "bg-status-off" : "bg-muted-foreground/40"
          const toneText = r.tone === "warn" ? "text-status-watch" : r.tone === "bad" ? "text-status-off" : r.tone === "off" ? "text-muted-foreground" : "text-foreground"
          const inner = (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-2 w-2 rounded-full shrink-0 ${toneDot}`} aria-hidden />
                <span className="text-sm leading-snug truncate">{r.label}</span>
              </div>
              <div className="text-right shrink-0 max-w-[55%]">
                <span className="inline-flex items-start justify-end gap-1">
                  <p className={`text-xs leading-snug ${toneText}`}>{r.value}</p>
                  {href && <ChevronRight className="h-3.5 w-3.5 mt-0.5 text-muted-foreground shrink-0" aria-hidden />}
                </span>
                {r.detail && <p className="text-[10px] text-muted-foreground leading-snug break-words">{r.detail}</p>}
              </div>
            </>
          )
          return (
          <div key={r.id} className="border-b border-border/40">
            {href ? (
              <a
                href={href}
                onClick={e => {
                  e.preventDefault()
                  jumpToSettings(href)
                }}
                className="flex items-start justify-between gap-3 py-1.5 min-h-11 hover:bg-secondary/40 -mx-1 px-1 rounded-md transition-colors"
              >
                {inner}
              </a>
            ) : (
              <div className="flex items-start justify-between gap-3 py-1.5">{inner}</div>
            )}
              {r.action && (
                <button
                  onClick={async () => {
                    const run = r.action?.run
                    if (!run) return
                    setBusy(r.id)
                    try { await run() } catch { /* the reload reports it */ }
                    finally { await load(); setBusy(null) }
                  }}
                  disabled={busy === r.id}
                  className="mb-2 inline-flex items-center min-h-11 px-3 rounded-lg border border-border text-sm font-medium hover:bg-muted/40 disabled:opacity-50"
                >
                  {busy === r.id ? "Starting…" : r.action.label}
                </button>
              )}
          </div>
          )
        })}
      </div>
    </div>
  )
}
