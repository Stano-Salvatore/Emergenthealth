"use client"

// Place awareness for lazy logging. On the dashboard, once the page opens:
//  · at a SAVED place ("Kaviareň Vták") → offer the usual order as a one-tap
//    log (or a one-time usual setup). GPS dwell detection writes the check-in.
//  · somewhere new → offer a ⭐ Save button that turns the spot into a saved
//    place for next time. No silent reverse-geocoded check-in.
// A check-in is written only when the user taps Log, or saves a new place.

import { useEffect, useState, useRef } from "react"
import { MapPin, X, Check, Loader2, Star } from "lucide-react"
import { getCurrentPosition, locationAlreadyGranted } from "@/lib/native/geolocation"
import { matchSavedPlace, type PlaceLike } from "@/lib/places"

const DISMISS_KEY = "place_detector_dismissed_until"

type SavedPlace = PlaceLike & { usualType: string | null; usualMl: number | null; usualNote: string | null }
type NamedOrder = { id: string; name: string; items: { type: string; ml: number; note: string | null }[] }

type State =
  | "idle" | "detecting" | "dismissed" | "denied" | "manual-saving"
  | "at-place"        // at a saved place; may offer the usual
  | "somewhere"       // somewhere new; may offer to save the place
  | "logged"          // one-tap usual logged
  | "saved-place"     // new place saved

// Presets for the one-time "set your usual" picker
const USUAL_PRESETS: { label: string; type: string; ml: number; note?: string; emoji: string }[] = [
  { label: "Espresso",   type: "coffee", ml: 30,  note: "Espresso",   emoji: "☕" },
  { label: "Flat white", type: "coffee", ml: 160, note: "Flat white", emoji: "☕" },
  { label: "Latte",      type: "coffee", ml: 300, note: "Latte",      emoji: "☕" },
  { label: "Batch brew", type: "coffee", ml: 250, note: "Batch brew", emoji: "🫖" },
  { label: "Tea",        type: "tea",    ml: 250,                     emoji: "🍵" },
  { label: "Matcha",     type: "matcha", ml: 250,                     emoji: "🍃" },
  { label: "Beer",       type: "beer",   ml: 500,                     emoji: "🍺" },
  { label: "Water",      type: "water",  ml: 500,                     emoji: "💧" },
]

function getInitialState(): State {
  try {
    const v = sessionStorage.getItem(DISMISS_KEY)
    if (v && Date.now() < parseInt(v)) return "dismissed"
  } catch { /* */ }
  return "idle"
}

export function PlaceDetector() {
  const [state, setState] = useState<State>(getInitialState)
  const [atPlace, setAtPlace] = useState<SavedPlace | null>(null)
  const [genericPlace, setGenericPlace] = useState("")
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [orders, setOrders] = useState<NamedOrder[]>([])
  const [busy, setBusy] = useState(false)
  const [manualInput, setManualInput] = useState("")
  const [savePlaceName, setSavePlaceName] = useState("")
  const [showSavePlace, setShowSavePlace] = useState(false)
  const [showUsualPicker, setShowUsualPicker] = useState(false)
  const [loggedText, setLoggedText] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (state !== "idle") return
    if (!navigator?.geolocation) { setState("denied"); return }

    // Only if location is already granted. This runs on its own, when
    // the dashboard mounts — so calling getCurrentPosition here raised a
    // permission dialog on the first screen of the app, before anything
    // had said what it was for. Settings is where place check-ins are
    // switched on, and that card explains the collection before it asks.
    locationAlreadyGranted()
      .then(async granted => {
        if (granted !== true) { dismiss(); return }

        setState("detecting")
        const [pos, placesRes] = await Promise.all([
          getCurrentPosition(),
          fetch("/api/saved-places").then(r => r.ok ? r.json() : []).catch(() => []),
        ])
        if (!pos) { setState("denied"); return }
        setCoords({ lat: pos.lat, lon: pos.lon })

        // Familiar ground first: a saved place beats a generic area name
        const match = matchSavedPlace(pos.lat, pos.lon, placesRes as SavedPlace[], pos.accuracy ?? 0)
        if (match) {
          setAtPlace(match.place)
          setState("at-place")
          return
        }

        // Somewhere new — name the area, offer to save the spot. The stay
        // itself is recorded by GPS dwell detection, not by this banner.
        try {
          const res = await fetch(`/api/geocode?lat=${pos.lat}&lon=${pos.lon}`)
          if (!res.ok) throw new Error()
          const { place } = await res.json()
          setGenericPlace(place)
          setSavePlaceName("")
          setState("somewhere")
        } catch {
          setState("denied")
        }
      })
      .catch(() => setState("detecting"))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!atPlace) { setOrders([]); return }
    let cancelled = false
    fetch(`/api/place-orders?placeId=${encodeURIComponent(atPlace.id)}`)
      .then(r => (r.ok ? r.json() : []))
      .then((rows: NamedOrder[]) => { if (!cancelled) setOrders(Array.isArray(rows) ? rows : []) })
      .catch(() => { if (!cancelled) setOrders([]) })
    return () => { cancelled = true }
  }, [atPlace])

  function dismiss() {
    try { sessionStorage.setItem(DISMISS_KEY, String(Date.now() + 60 * 60 * 1000)) } catch { /* */ }
    setState("dismissed")
  }

  async function logNamed(place: SavedPlace, order: NamedOrder) {
    setBusy(true)
    try {
      const res = await fetch("/api/place-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logOrderId: order.id, placeId: place.id }),
      })
      if (!res.ok) return
      const summary = order.items.map(i => `${i.note ?? i.type} ${i.ml} ml`).join(" + ")
      setLoggedText(`${order.name}: ${summary} @ ${place.name}`)
      setState("logged")
      setTimeout(() => dismiss(), 3500)
    } finally { setBusy(false) }
  }

  async function setUsual(place: SavedPlace, preset: typeof USUAL_PRESETS[number]) {
    setBusy(true)
    try {
      const res = await fetch("/api/place-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeId: place.id, name: preset.label, items: [{ type: preset.type, ml: preset.ml, note: preset.note ?? null }] }),
      })
      const saved = res.ok ? await res.json() as NamedOrder : null
      setShowUsualPicker(false)
      if (saved?.id) {
        setOrders([saved])
        await logNamed(place, saved) // setting the order means they're having it now
      }
    } finally { setBusy(false) }
  }

  async function saveThisPlace() {
    if (!coords || !savePlaceName.trim()) return
    setBusy(true)
    try {
      const res = await fetch("/api/saved-places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: savePlaceName.trim(), emoji: "⭐", lat: coords.lat, lng: coords.lon, radiusM: 75, address: genericPlace }),
      })
      if (res.ok) {
        const place: SavedPlace = await res.json()
        // Saving is an explicit action, so a check-in here is the user's.
        await fetch("/api/checkins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ place: place.name, emoji: place.emoji, savedPlaceId: place.id }),
        }).catch(() => {})
        setAtPlace(place)
        setShowSavePlace(false)
        setShowUsualPicker(true) // straight into "and what's your usual here?"
        setState("at-place")
      }
    } finally { setBusy(false) }
  }

  async function saveManual() {
    if (!manualInput.trim()) return
    setState("manual-saving")
    await fetch("/api/checkins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ place: manualInput.trim(), emoji: "📍" }),
    }).catch(() => {})
    setLoggedText(manualInput.trim())
    setState("logged")
    setTimeout(() => dismiss(), 3000)
  }

  if (state === "dismissed" || state === "idle") return null

  if (state === "detecting") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border/40 bg-card/30 px-3 py-2">
        <Loader2 className="h-3.5 w-3.5 text-muted-foreground animate-spin shrink-0" />
        <span className="text-xs text-muted-foreground flex-1">Detecting your location…</span>
      </div>
    )
  }

  if (state === "logged") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-green-500/30 bg-green-500/5 px-3 py-2">
        <Check className="h-3.5 w-3.5 text-green-400 shrink-0" />
        <span className="text-xs text-green-400 font-medium flex-1">Logged: {loggedText}</span>
      </div>
    )
  }

  // At a saved place — offer the usual (or set one). The stay is already
  // recorded by GPS dwell detection when it lasted long enough.
  if (state === "at-place" && atPlace) {
    return (
      <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-sm shrink-0">{atPlace.emoji}</span>
          <span className="text-xs flex-1">
            You&apos;re at <span className="font-semibold">{atPlace.name}</span>
          </span>
          <button onClick={dismiss} aria-label="Dismiss" className="text-muted-foreground/40 hover:text-muted-foreground p-1 shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {orders.length === 1 ? (
          <button onClick={() => logNamed(atPlace, orders[0])} disabled={busy}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-primary/15 border border-primary/30 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/25 transition-colors disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <>Log {orders[0].name} — {orders[0].items.map(i => `${i.note ?? i.type} ${i.ml} ml`).join(" + ")}</>}
          </button>
        ) : orders.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            {orders.map(o => (
              <button key={o.id} onClick={() => logNamed(atPlace, o)} disabled={busy}
                className="rounded-lg border border-primary/30 bg-primary/15 px-2.5 py-1.5 text-xs font-medium text-primary disabled:opacity-50">
                {o.name} <span className="font-normal text-muted-foreground">· {o.items.map(i => `${i.note ?? i.type} ${i.ml} ml`).join(" + ")}</span>
              </button>
            ))}
          </div>
        ) : showUsualPicker ? (
          <div className="flex flex-wrap gap-1.5">
            {USUAL_PRESETS.map(p => (
              <button key={p.label} onClick={() => setUsual(atPlace, p)} disabled={busy}
                className="flex items-center gap-1 px-2 py-1 rounded-full border border-border text-[11px] text-muted-foreground hover:text-foreground hover:border-primary transition-colors disabled:opacity-50">
                <span>{p.emoji}</span>{p.label}
              </button>
            ))}
          </div>
        ) : (
          <button onClick={() => setShowUsualPicker(true)}
            className="text-[11px] text-muted-foreground hover:text-foreground transition-colors">
            Set your usual here → one tap next time
          </button>
        )}
      </div>
    )
  }

  // Somewhere unfamiliar — offer to remember the spot. Nothing is logged
  // until they save the place or type a name themselves.
  if (state === "somewhere") {
    return (
      <div className="rounded-xl border border-border/40 bg-card/30 px-3 py-2 space-y-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs text-muted-foreground flex-1">📍 {genericPlace}</span>
          {!showSavePlace && (
            <button onClick={() => { setShowSavePlace(true); setTimeout(() => inputRef.current?.focus(), 50) }}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors shrink-0">
              <Star className="h-3 w-3" /> Save place
            </button>
          )}
          <button onClick={dismiss} aria-label="Dismiss" className="text-muted-foreground/40 hover:text-muted-foreground p-1 shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {showSavePlace && (
          <div className="flex items-center gap-1.5">
            <input ref={inputRef} value={savePlaceName}
              onChange={e => setSavePlaceName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && saveThisPlace()}
              placeholder="Name it — e.g. Kaviareň Vták"
              className="flex-1 min-w-0 rounded-lg border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary" />
            <button onClick={saveThisPlace} disabled={busy || !savePlaceName.trim()}
              className="text-xs font-medium text-primary hover:text-primary/80 px-2 py-1 rounded hover:bg-primary/10 shrink-0 disabled:opacity-30 transition-colors">
              {busy ? "…" : "Save"}
            </button>
          </div>
        )}
      </div>
    )
  }

  if (state === "denied" || state === "manual-saving") {
    const isSaving = state === "manual-saving"
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border/40 bg-card/30 px-3 py-2">
        <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <input
          autoFocus={!isSaving}
          value={manualInput}
          onChange={e => setManualInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && saveManual()}
          placeholder="Where are you?"
          disabled={isSaving}
          className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/50 min-w-0 disabled:opacity-50"
        />
        <button
          onClick={saveManual}
          disabled={!manualInput.trim() || isSaving}
          className="text-xs font-medium text-primary hover:text-primary/80 px-2 py-0.5 rounded hover:bg-primary/10 shrink-0 disabled:opacity-30 transition-colors"
        >
          {isSaving ? "…" : "Log"}
        </button>
        <button onClick={dismiss} aria-label="Dismiss" className="text-muted-foreground/40 hover:text-muted-foreground transition-colors p-1 shrink-0">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  return null
}
