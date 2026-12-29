"use client"

import { useEffect, useState } from "react"
import { MessagesSquare, Settings2 } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { InfoNote } from "@/components/ui/info-note"
import { bubbleAvailability, bubbleOutcome, openBubbleSettings, showBubble, type BubbleAvailability } from "@/lib/native/bubble"
import { chatBubbleStatus, setChatBubblesEnabled, type ChatBubbleStatus } from "@/lib/native/chat-bubbles"
import { ensureNotificationPermission, resyncNotifications } from "@/lib/native/notifications"

/** Emergy's messages as an Android conversation that can float as a bubble. */
export function ChatBubblesCard() {
  const [chat, setChat] = useState<ChatBubbleStatus | null>(null)
  const [os, setOs] = useState<BubbleAvailability | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let live = true
    const read = async () => {
      if (document.visibilityState !== "visible") return
      const [c, o] = await Promise.all([chatBubbleStatus(), bubbleAvailability()])
      if (live) { setChat(c); setOs(o) }
    }
    void read()
    // Bubbles are allowed on a system screen, so look again on the way back.
    document.addEventListener("visibilitychange", read)
    return () => { live = false; document.removeEventListener("visibilitychange", read) }
  }, [])

  if (!chat || !os) return null

  async function toggle() {
    if (!chat) return
    const on = !chat.enabled
    setBusy(true); setNote(null)
    setChat({ ...chat, enabled: on })
    await setChatBubblesEnabled(on)
    await resyncNotifications().catch(() => null)
    setChat(await chatBubbleStatus())
    setBusy(false)
  }

  async function open() {
    setBusy(true); setNote(null)
    if (!(await ensureNotificationPermission())) {
      setNote({ ok: false, text: "Allow notifications for this app first. Android needs them to show a bubble." })
      setBusy(false)
      return
    }
    const err = await showBubble("I'm here whenever you want to talk.")
    if (err) setNote({ ok: false, text: err })
    else {
      await new Promise(r => setTimeout(r, 900))
      const outcome = await bubbleOutcome()
      if (outcome && !outcome.bubbled) {
        setNote({ ok: false, text: "Android sent a normal notification instead. Open bubble settings and choose All conversations can bubble." })
      }
    }
    setBusy(false)
  }

  const status = !os.available
    ? "Bubbles need Android 11 or newer. Messages still arrive as notifications you can answer."
    : chat.willBubble ? "Bubbles are allowed on this phone."
    : "Allow bubbles in Android settings so messages float over other apps."

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <MessagesSquare className="h-4 w-4 text-primary" />
              <p className="text-sm font-semibold">Chat bubbles</p>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Chat with Emergy in a bubble. His messages and daily nudges arrive as a chat you can answer without opening the app.
            </p>
          </div>
          <button
            onClick={() => { void toggle() }}
            disabled={busy}
            role="switch"
            aria-checked={chat.enabled}
            aria-label="Chat with Emergy in a bubble"
            className={`shrink-0 relative h-6 w-11 rounded-full transition-colors ${chat.enabled ? "bg-primary" : "bg-secondary border border-border"}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${chat.enabled ? "left-[22px]" : "left-0.5"}`} />
          </button>
        </div>

        {chat.enabled && (
          <div className="space-y-2 border-t border-border pt-3">
            <p className={`text-xs ${chat.willBubble ? "text-status-on" : "text-muted-foreground"}`}>{status}</p>
            {os.available && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => { void open() }} disabled={busy}>Open bubble</Button>
                <Button size="sm" variant="outline" onClick={() => { void openBubbleSettings() }}>
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Bubble settings
                </Button>
              </div>
            )}
            {note && <p className={`text-xs ${note.ok ? "text-status-on" : "text-status-watch"}`}>{note.text}</p>}
            {chat.samsung && !chat.willBubble && (
              <p className="text-xs text-muted-foreground">
                On Samsung, first go to Settings, Notifications, Advanced settings, Floating notifications and choose Bubbles.
              </p>
            )}
            <InfoNote label="How chat bubbles work">
              <p>
                Tap the bubble to open a small chat, and drag it to the bottom of the screen to close it.
                You can also reply straight from the notification. Medicine, habit and to-do reminders keep
                their usual notifications and buttons.
              </p>
            </InfoNote>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
