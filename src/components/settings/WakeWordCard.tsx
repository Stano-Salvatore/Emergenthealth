"use client"

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Ear, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  type WakeStatus,
  wakeStatus, startWake, stopWake, setWakeChargingOnly, testWakeFire,
} from "@/lib/native/wake-word"
import { requestBatteryUnrestricted } from "@/lib/native/bubble"
import { InfoNote } from "@/components/ui/info-note"

/**
 * The wake word, and what it can honestly claim.
 *
 * Both halves exist now: the service (milestone one) and the sherpa-onnx
 * recogniser behind it (milestone two). hasDetector is whether this APK
 * carries the model — an install from before milestone two doesn't, and the
 * card still says so instead of implying a microphone that hears. "Try it"
 * fires the handoff by hand either way, because the chain after the ears is
 * worth testing on its own.
 */
export function WakeWordCard() {
  const [status, setStatus] = useState<WakeStatus | null | "loading">("loading")
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)

  const refresh = useCallback(async () => {
    setStatus(await wakeStatus().catch(() => null))
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  // Permissions and the charger both change outside the app, and coming back
  // is the first moment we can notice either.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void refresh() }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [refresh])

  /**
   * Ask for the microphone again, or start the loop again after it stopped.
   *
   * startWake is the same call the switch makes: it requests the permission if
   * it is missing, and the service's own sync reopens the mic if the loop had
   * ended. Two buttons rather than one because the two faults read completely
   * differently to whoever is holding the phone.
   */
  const grantMic = useCallback(async () => {
    setBusy(true)
    setRefused(false)
    try {
      const r = await startWake()
      if (r === "denied") setRefused(true)
      await refresh()
    } finally {
      setBusy(false)
    }
  }, [refresh])

  const retry = useCallback(async () => {
    setBusy(true)
    try {
      await startWake()
      await refresh()
    } finally {
      setBusy(false)
    }
  }, [refresh])

  const toggle = useCallback(async () => {
    setBusy(true)
    setRefused(false)
    try {
      if (status && status !== "loading" && status.keep) {
        await stopWake()
      } else {
        const r = await startWake()
        if (r === "denied") setRefused(true)
      }
      await refresh()
    } finally {
      setBusy(false)
    }
  }, [status, refresh])

  if (status === "loading") return null
  // Web, or an APK from before this existed. Nothing to offer and nothing to
  // explain — the location card's "grab a newer APK" line covers that story.
  if (status === null) return null

  const on = status.keep

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Wake word
        </p>

        {!status.hasDetector && (
          <p className="text-xs text-status-watch">
            This install predates the recogniser: the listening service is here, but the
            part that knows his name isn&apos;t in this build. Check Google Play for updates and it
            will be. Until then, turning it on proves the plumbing — it will not actually
            hear you — and &ldquo;Try it&rdquo; stands in for the real thing.
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Say <b>&ldquo;hey Emergy&rdquo;</b> and the chat opens already listening.
        </p>
        <InfoNote label="How the wake word works">
          <p>
            What you say next sends itself after six seconds of quiet. Recognition happens
            entirely on the phone — audio never leaves it.
          </p>
        </InfoNote>

        <Button
          onClick={toggle}
          disabled={busy}
          variant={on ? "outline" : "default"}
          size="sm"
          className="gap-2"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ear className="h-4 w-4" />}
          {on ? "Stop listening" : "Start listening"}
        </Button>

        {refused && (
          <p className="text-xs text-status-watch">
            Android didn&apos;t grant the microphone, so there is nothing to listen with.
          </p>
        )}

        {on && (
          <>
            <div className="flex items-center gap-2 text-xs">
              <span className={cn(
                "h-2 w-2 rounded-full",
                status.listening ? "bg-status-on" : "bg-status-watch",
              )} />
              <span className={status.listening ? "text-muted-foreground" : "text-status-watch"}>
                {status.listening
                  ? status.hasDetector
                    ? status.engine === "stub"
                      ? "Microphone open, but the recogniser failed to load"
                      : "Listening for his name"
                    : "Microphone open — nothing behind it in this build"
                  : status.chargingOnly && !status.pluggedIn
                    ? "Paused — only listens while charging"
                    // A service that is gone and a service that is up with the
                    // microphone shut are different faults with different
                    // fixes, and "should be listening but isn't" was the only
                    // thing said about either. `running` has been in the status
                    // object since the service existed; nothing ever rendered
                    // it. Android ending the service — which a Samsung does
                    // readily below about 15% battery — looked exactly like a
                    // microphone that refused to open.
                    : !status.running
                      ? "The listening service isn't running — Android ended it"
                      : status.error || "Should be listening but isn't"}
              </span>
            </div>

            {/*
              The microphone is the one fault the app can do something about
              from here, and it was the one the card never mentioned: without
              the permission nothing starts, and the only line shown was
              "should be listening but isn't", which points at nothing.
            */}
            {!status.microphone && (
              <div className="space-y-1">
                <p className="text-xs text-status-watch">
                  Android hasn&apos;t granted the microphone, so there is nothing to listen
                  with.
                </p>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { void grantMic() }}>
                  Ask again
                </Button>
                <p className="text-[10px] text-muted-foreground/60">
                  If no prompt appears, it was refused permanently: Android settings →
                  Emergenthealth → Permissions → Microphone.
                </p>
              </div>
            )}

            {status.microphone && !status.listening && !(status.chargingOnly && !status.pluggedIn) && (
              <div className="space-y-1">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { void retry() }}>
                  Try starting it again
                </Button>
                {!status.running && (
                  <p className="text-[10px] text-muted-foreground/60">
                    Starting it from here always works; the app is on screen, and Android
                    only refuses a microphone service started from the background. If it
                    keeps dying, that is battery optimisation rather than a fault.
                  </p>
                )}
              </div>
            )}

            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={status.chargingOnly}
                onChange={async e => { await setWakeChargingOnly(e.target.checked); await refresh() }}
                className="mt-0.5"
              />
              <span>
                Only while charging.
                {" "}
                <span className="text-muted-foreground/70">
                  Off by default — a wake word that only answers at a desk isn&apos;t much of
                  one. Turn it on if holding the microphone open all day costs you more
                  battery than it&apos;s worth.
                </span>
              </span>
            </label>

            {!status.batteryUnrestricted && (
              <div className="space-y-1">
                <p className="text-xs text-status-watch">
                  Battery optimisation still applies, which is how Samsung phones quietly
                  kill a listening service.
                </p>
                <Button variant="outline" size="sm"
                  onClick={() => { void requestBatteryUnrestricted().then(() => refresh()) }}>
                  Allow background
                </Button>
              </div>
            )}

            <Button variant="outline" size="sm"
              onClick={() => { void testWakeFire() }}>
              Try it — pretend you said it
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
