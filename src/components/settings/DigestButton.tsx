"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Mail, Loader2, CheckCircle, AlertCircle } from "lucide-react"

type State = "idle" | "sending" | "sent" | "error"

export function DigestButton() {
  const [state, setState] = useState<State>("idle")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function send() {
    setState("sending")
    setErrorMsg(null)
    try {
      const res = await fetch("/api/digest/send", { method: "POST" })
      const data = await res.json()
      if (data.ok) {
        setState("sent")
      } else {
        setErrorMsg(data.error ?? "Something went wrong")
        setState("error")
      }
    } catch (e) {
      setErrorMsg(String(e))
      setState("error")
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Weekly Digest</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            7-day summary of sleep, steps, HRV &amp; habits sent to your email.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={send}
          disabled={state === "sending" || state === "sent"}
          className="gap-1.5 shrink-0"
        >
          {state === "sending" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {state === "sent" && <CheckCircle className="h-3.5 w-3.5 text-status-on" />}
          {(state === "idle" || state === "error") && <Mail className="h-3.5 w-3.5" />}
          {state === "idle" && "Send digest"}
          {state === "sending" && "Sending…"}
          {state === "sent" && "Sent ✓"}
          {state === "error" && "Retry"}
        </Button>
      </div>
      {state === "error" && errorMsg && (
        <div className="flex items-start gap-1.5 rounded-md bg-status-off/10 px-3 py-2">
          <AlertCircle className="h-3.5 w-3.5 text-status-off shrink-0 mt-0.5" />
          <p className="text-xs text-status-off">{errorMsg}</p>
        </div>
      )}
      {state === "sent" && (
        <p className="text-xs text-status-on bg-status-on/10 rounded-md px-3 py-2">
          Digest sent! Check your inbox in a few seconds.
        </p>
      )}
    </div>
  )
}
