"use client"

import { useCallback, useEffect, useState } from "react"
import { Capacitor } from "@capacitor/core"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  activityStatus, headStatus, requestActivityPermission,
  requestBatteryUnrestricted, requestOverlayPermission,
} from "@/lib/native/bubble"
import { ensureNotificationPermission, getNotificationPermission } from "@/lib/native/notifications"
import { startBackgroundLocation } from "@/lib/native/background-location"
import { nativeLocationStatus, openAppSettings } from "@/lib/native/location-service"
import { InfoNote } from "@/components/ui/info-note"

/**
 * Optional Android permissions, each asked for on its own.
 *
 * A combined "Ask for N here" chain used to fire every prompt in a row,
 * including background location, before the disclosure Play requires. Each
 * feature now has its own Allow button, and location shows the collection
 * disclosure before the prompt.
 */

type Item = {
  id: string
  label: string
  why: string
  done: boolean
  kind: "prompt" | "settings"
  run: () => Promise<unknown>
}

export function PermissionSetup() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [showLocationDisclosure, setShowLocationDisclosure] = useState(false)

  const load = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return
    const [notif, svc, head, motion] = await Promise.all([
      getNotificationPermission().catch(() => "unavailable" as const),
      nativeLocationStatus().catch(() => null),
      headStatus().catch(() => null),
      activityStatus().catch(() => ({ available: false, permitted: false, tracking: false })),
    ])

    const next: Item[] = []

    next.push({
      id: "notif", label: "Notifications", kind: "prompt",
      why: "Reminders, nudges and anything Emergy wants to tell you.",
      done: notif === "granted",
      run: ensureNotificationPermission,
    })

    if (motion.available) {
      next.push({
        id: "motion", label: "Motion", kind: "prompt",
        why: "Recognises walking, so a day with no walk differs from a day not tracked.",
        done: motion.permitted,
        run: requestActivityPermission,
      })
    }

    if (svc) {
      next.push({
        id: "loc", label: "Location", kind: "prompt",
        why: "The places you spend time at, and where the night was spent — collected even when the app is closed or not in use.",
        done: svc.fine,
        run: startBackgroundLocation,
      })
      if (svc.fine) {
        next.push({
          id: "loc-bg", label: "Location: Allow all the time", kind: "settings",
          why: "Anything less and Android stops the updates the moment you leave the app.",
          done: svc.background,
          run: openAppSettings,
        })
      }
      next.push({
        id: "batt", label: "Allow background activity", kind: "settings",
        why: "Helps reminders and automatic check-ins work reliably.",
        done: svc.batteryUnrestricted,
        run: requestBatteryUnrestricted,
      })
    }

    if (head) {
      next.push({
        id: "overlay", label: "Draw over other apps", kind: "settings",
        why: "The chat head that survives closing the app.",
        done: head.granted,
        run: requestOverlayPermission,
      })
    }

    setItems(next)
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    void load()
    const onVisible = () => { if (document.visibilityState === "visible") void load() }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [load])

  if (!items || items.length === 0) return null

  const missing = items.filter(i => !i.done)
  if (missing.length === 0) return null

  const prompts = missing.filter(i => i.kind === "prompt")
  const trips = missing.filter(i => i.kind === "settings")

  async function runItem(item: Item) {
    if (item.id === "loc" && !showLocationDisclosure) {
      setShowLocationDisclosure(true)
      return
    }
    setBusy(item.id)
    try { await item.run() } catch { /* a refusal is an answer; the reload shows it */ }
    finally {
      await load()
      setBusy(null)
      if (item.id === "loc") setShowLocationDisclosure(false)
    }
  }

  return (
    <Card className="border-status-watch/30 bg-status-watch/5">
      <CardContent className="pt-4 pb-4 space-y-3">
        <div>
          <p className="text-sm font-medium">Optional permissions to unlock more features</p>
          <p className="text-xs text-muted-foreground mt-1">
            {missing.length} not granted. Allow each one when you want that feature — nothing here is required to use Emergenthealth.
          </p>
        </div>

        {prompts.length > 0 && (
          <div className="space-y-2">
            {prompts.map(p => (
              <div key={p.id} className="flex items-start justify-between gap-3 py-1.5 border-b border-border/40 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm leading-snug">{p.label}</p>
                  <p className="text-[11px] text-muted-foreground leading-snug">{p.why}</p>
                </div>
                <Button
                  variant="outline"
                  className="shrink-0 min-h-11"
                  disabled={busy !== null}
                  onClick={() => { void runItem(p) }}
                >
                  {busy === p.id ? "Asking…" : "Allow"}
                </Button>
              </div>
            ))}
          </div>
        )}

        {showLocationDisclosure && (
          <div className="rounded-xl border border-border bg-card px-3 py-3 space-y-2">
            <p className="text-sm font-medium">Background location</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              To log visits to places you save, <b>Emergenthealth collects location data even when the app is closed
              or not in use</b>, and keeps it in your account to build your places, journeys and
              location insights. It is never sold and never shared for advertising. Android
              shows a notification the whole time it&apos;s running, and you can stop it in Settings at
              any time.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={busy !== null}
                onClick={() => {
                  const loc = items.find(i => i.id === "loc")
                  if (loc) void runItem(loc)
                }}
              >
                Allow background activity
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy !== null}
                onClick={() => setShowLocationDisclosure(false)}
              >
                Not now
              </Button>
            </div>
          </div>
        )}

        {trips.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {trips.map(t => (
              <div key={t.id} className="flex items-start justify-between gap-3 py-1.5 border-b border-border/40 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm leading-snug">{t.label}</p>
                  <p className="text-[11px] text-muted-foreground leading-snug">{t.why}</p>
                </div>
                <Button
                  variant="outline" className="shrink-0 min-h-11"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(t.id)
                    try { await t.run() } catch { /* nothing to say if the OS won't open its own screen */ }
                    finally { setBusy(null) }
                  }}
                >
                  Open
                </Button>
              </div>
            ))}
          </div>
        )}

        <p className="original-only text-[11px] text-muted-foreground/80 pt-1 leading-snug">
          <span className="text-foreground/80">One more, by hand:</span>{" "}Battery → Background usage limits →
          Never sleeping apps → add Emergenthealth. That is Samsung&apos;s own layer on top of the exemption above, it
          has no API, and it is usually what explains a service that dies overnight — so nothing here can tick
          it off for you or even check it.
        </p>
        <div className="crafted-only pt-1">
          <InfoNote label="Samsung sleeping-apps step">
            <p>
              <span className="text-foreground/80">One more, by hand:</span>{" "}Battery → Background usage limits →
              Never sleeping apps → add Emergenthealth. That is Samsung&apos;s own layer on top of the exemption above, it
              has no API, and it is usually what explains a service that dies overnight — so nothing here can tick
              it off for you or even check it.
            </p>
          </InfoNote>
        </div>
      </CardContent>
    </Card>
  )
}
