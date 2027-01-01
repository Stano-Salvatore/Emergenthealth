"use client"

// "At Kaviareň Vták? Log Vták 1, Vták 2, or nothing?" — shown on Today after a
// stay at a saved place that has orders. Nothing is logged until a tap.

import { useEffect, useState } from "react"
import { MapPin, X } from "lucide-react"

interface Prompt {
  id: string
  placeName: string
  question: string
  orders: { id: string; name: string; summary: string }[]
}

export function PlaceOrderPromptCard() {
  const [prompts, setPrompts] = useState<Prompt[]>([])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ id: string; message: string; undo: boolean } | null>(null)

  useEffect(() => {
    fetch("/api/place-prompts")
      .then(r => (r.ok ? r.json() : []))
      .then((p: Prompt[]) => setPrompts(Array.isArray(p) ? p : []))
      .catch(() => {})
  }, [])

  async function answer(p: Prompt, orderId: string | null) {
    setBusy(true)
    try {
      const res = await fetch("/api/place-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, orderId }),
      })
      const data = await res.json().catch(() => null)
      setPrompts(list => list.filter(x => x.id !== p.id))
      if (res.ok && orderId) setDone({ id: p.id, message: data?.message ?? "Logged", undo: true })
    } finally {
      setBusy(false)
    }
  }

  async function undo() {
    if (!done) return
    setBusy(true)
    try {
      const res = await fetch("/api/place-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: done.id, undo: true }),
      })
      const data = await res.json().catch(() => null)
      setDone({ id: done.id, message: data?.message ?? "Undone", undo: false })
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
        <span className="text-xs flex-1">{done.message}</span>
        {done.undo && (
          <button onClick={undo} disabled={busy} className="text-xs font-medium text-primary px-2 py-1 rounded hover:bg-primary/10">
            Undo
          </button>
        )}
        <button onClick={() => setDone(null)} aria-label="Dismiss" className="p-1 text-muted-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  const p = prompts[0]
  if (!p) return null
  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 space-y-2">
      <div className="flex items-center gap-2">
        <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
        <span className="text-xs flex-1 font-medium">{p.question}</span>
        <button onClick={() => answer(p, null)} disabled={busy} aria-label="Nothing to log" className="p-1 text-muted-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {p.orders.map(o => (
          <button key={o.id} onClick={() => answer(p, o.id)} disabled={busy}
            className="rounded-lg border border-primary/30 bg-primary/15 px-2.5 py-1.5 text-xs font-medium text-primary disabled:opacity-50">
            {o.name} <span className="font-normal text-muted-foreground">· {o.summary}</span>
          </button>
        ))}
        <button onClick={() => answer(p, null)} disabled={busy}
          className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground disabled:opacity-50">
          Nothing
        </button>
      </div>
    </div>
  )
}
