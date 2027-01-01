"use client"

// Named orders for one saved place, e.g. "Vták 1" = batch brew 200 ml + water 200 ml.

import { useEffect, useState } from "react"
import { Plus, Trash2, X } from "lucide-react"

interface Item { type: string; ml: number; note: string | null }
interface Order { id: string; placeId: string; name: string; items: Item[] }

const TYPES = ["coffee", "water", "tea", "matcha", "juice", "soda", "milk", "beer", "wine", "spirits", "other"]

const summary = (items: Item[]) => items.map(i => `${i.note ?? i.type} ${i.ml} ml`).join(" + ")

export function PlaceOrdersEditor({ placeId, placeName }: { placeId: string; placeName: string }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [editing, setEditing] = useState<{ id?: string; name: string; items: Item[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () =>
    fetch(`/api/place-orders?placeId=${encodeURIComponent(placeId)}`)
      .then(r => (r.ok ? r.json() : []))
      .then(setOrders)
      .catch(() => {})
  useEffect(() => { void load() }, [placeId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!editing) return
    setError(null)
    const res = await fetch("/api/place-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editing.id, placeId, name: editing.name, items: editing.items }),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => null)
      setError(d?.error ?? "Couldn't save")
      return
    }
    setEditing(null)
    await load()
  }

  async function remove(id: string) {
    await fetch("/api/place-orders", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    })
    await load()
  }

  const setItem = (idx: number, patch: Partial<Item>) =>
    setEditing(e => e && { ...e, items: e.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) })

  return (
    <div className="mt-1.5 space-y-1.5">
      {orders.map(o => (
        <div key={o.id} className="flex items-center gap-2 text-xs">
          <button onClick={() => setEditing({ id: o.id, name: o.name, items: o.items })} className="flex-1 min-w-0 text-left truncate">
            <span className="font-medium">{o.name}</span>
            <span className="text-muted-foreground"> · {summary(o.items)}</span>
          </button>
          <button onClick={() => remove(o.id)} aria-label={`Delete order ${o.name}`} className="p-1 text-muted-foreground/60 hover:text-red-400">
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      {!editing && (
        <button
          onClick={() => setEditing({ name: `${placeName.split(" ").pop() ?? ""} ${orders.length + 1}`.trim(), items: [{ type: "coffee", ml: 200, note: null }] })}
          className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <Plus className="h-3 w-3" /> {orders.length === 0 ? "Add an order (what you usually have here)" : "Add another order"}
        </button>
      )}
      {editing && (
        <div className="rounded-lg border border-border bg-secondary/30 p-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}
              placeholder="Order name, e.g. Vták 1" aria-label="Order name"
              className="flex-1 min-w-0 rounded border border-border bg-background px-2 py-1 text-xs" />
            <button onClick={() => setEditing(null)} aria-label="Cancel" className="p-1 text-muted-foreground"><X className="h-3 w-3" /></button>
          </div>
          {editing.items.map((it, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <select value={it.type} onChange={e => setItem(i, { type: e.target.value })} aria-label="Drink"
                className="rounded border border-border bg-background px-1 py-1 text-xs">
                {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="number" value={it.ml} onChange={e => setItem(i, { ml: Number(e.target.value) })}
                aria-label="Amount in ml" className="w-16 rounded border border-border bg-background px-1 py-1 text-xs" />
              <span className="text-[11px] text-muted-foreground">ml</span>
              <input value={it.note ?? ""} onChange={e => setItem(i, { note: e.target.value })}
                placeholder="e.g. Batch brew" aria-label="Drink name"
                className="flex-1 min-w-0 rounded border border-border bg-background px-1 py-1 text-xs" />
              {editing.items.length > 1 && (
                <button onClick={() => setEditing({ ...editing, items: editing.items.filter((_, j) => j !== i) })}
                  aria-label="Remove drink" className="p-1 text-muted-foreground"><X className="h-3 w-3" /></button>
              )}
            </div>
          ))}
          <div className="flex items-center gap-2">
            <button onClick={() => setEditing({ ...editing, items: [...editing.items, { type: "water", ml: 200, note: null }] })}
              className="text-[11px] text-muted-foreground hover:text-foreground">+ Add drink</button>
            <button onClick={save} disabled={!editing.name.trim()}
              className="ml-auto rounded bg-primary/15 px-2 py-1 text-xs font-medium text-primary disabled:opacity-40">Save order</button>
          </div>
          {error && <p className="text-[11px] text-red-400">{error}</p>}
        </div>
      )}
    </div>
  )
}
