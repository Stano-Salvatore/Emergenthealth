"use client"

/**
 * Wires native phone capabilities into the app when running inside the
 * Capacitor Android WebView. No-ops in the browser.
 *
 * Currently: keeps the device's scheduled local notifications in sync with
 * the user's upcoming reminders, so reminders actually buzz the phone even
 * when the app is closed. Re-syncs on foreground, throttled to every 30 min.
 */

import { useEffect } from "react"
import { drainActionOutbox, registerNotificationActionHandler, resyncNotifications } from "@/lib/native/notifications"
import { syncScreenTime } from "@/lib/native/screen-time"
import { registerNativePush, reviveHead, takePendingSay } from "@/lib/native/bubble"
import { chatBubbleStatus } from "@/lib/native/chat-bubbles"
import { takePendingWake } from "@/lib/native/wake-word"
import { drainPhone as drainPhoneBuffers } from "@/lib/native/phone-uploads"

const THROTTLE_MS = 30 * 60 * 1000
const LS_KEY = "native_reminder_sync_at"

export function NativeBridge() {
  useEffect(() => {
    async function sync() {
      if (document.visibilityState !== "visible") return

      // The first open after updating to chat bubbles moves the nudges over now.
      if (!localStorage.getItem("chat_nudges_moved") && await chatBubbleStatus()) {
        localStorage.setItem("chat_nudges_moved", "1")
        localStorage.removeItem(LS_KEY)
      }
      const last = localStorage.getItem(LS_KEY)
      if (last && Date.now() - parseInt(last) < THROTTLE_MS) return

      try {
        // Reschedule reminders + daily nudges as native notifications (no-ops on web)
        const scheduled = await resyncNotifications()
        // Pull today's screen time from the device and persist it (no-ops on web)
        await syncScreenTime()
        // Register for native push. Cheap, idempotent, and the token changes
        // on reinstall — so it is re-sent rather than assumed still good.
        await registerNativePush()
        // A rebuild that could not load (no signal, expired session) is
        // retried on the next foreground, not half an hour later.
        if (scheduled !== null) localStorage.setItem(LS_KEY, String(Date.now()))
      } catch {
        // Non-critical — ignore
      }
    }

    // Not throttled with the sync below: the listener must exist every app
    // session, or button taps made while the app was closed are lost.
    registerNotificationActionHandler().catch(() => {})

    // Whatever the chat head said while the app was shut. Turning it into a
    // real conversation and opening that is what makes a tapped nudge land on
    // the sentence you tapped, rather than on an empty chat.
    //
    // Not throttled either, and checked on every foreground: the pop that
    // matters is the one that just happened.
    async function collectPendingSay() {
      if (document.visibilityState !== "visible") return
      const message = await takePendingSay().catch(() => null)
      if (!message) return
      const res = await fetch("/api/emergy/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      }).catch(() => null)
      const data = res?.ok ? await res.json().catch(() => null) : null
      if (!data?.conversationId) return
      window.location.assign(`/dashboard/chat?conversation=${encodeURIComponent(data.conversationId)}`)
    }
    // Heard his name while the app was shut.
    //
    // ?listen=1 is the widget's route into an already-listening chat, and it
    // is exactly what a wake word wants too — arriving listening, with the
    // six-second silence backstop to send it. Nothing new to build: the wake
    // word only supplies the trigger.
    async function collectPendingWake() {
      if (document.visibilityState !== "visible") return
      if (!(await takePendingWake().catch(() => false))) return
      window.location.assign("/dashboard/chat?listen=1")
    }

    // What the phone recorded while the app was shut: light, pressure,
    // screen moments, the Sleep API's nights, the travel modes. Not
    // throttled, because the buffers are capped and the oldest rows leave
    // first; and here rather than only on the Settings cards, because a
    // night the ring was off is answered from these rows and Settings is a
    // screen most people open once.
    const drainPhone = () => {
      if (document.visibilityState !== "visible") return
      drainPhoneBuffers().catch(() => {})
    }

    collectPendingSay().catch(() => {})
    collectPendingWake().catch(() => {})
    // If he was asked to stay floating and Android killed the process
    // meanwhile, this is where he comes back.
    reviveHead().catch(() => {})
    drainPhone()
    // Notification button taps that could not be saved when pressed.
    drainActionOutbox().catch(() => {})

    sync()
    const onVisible = () => {
      sync()
      collectPendingSay().catch(() => {})
      collectPendingWake().catch(() => {})
      reviveHead().catch(() => {})
      drainPhone()
      if (document.visibilityState === "visible") drainActionOutbox().catch(() => {})
    }
    const onOnline = () => { drainActionOutbox().catch(() => {}) }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("online", onOnline)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("online", onOnline)
    }
  }, [])

  return null
}
