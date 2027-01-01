"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { distanceM } from "@/lib/places"
import { useSearchParams } from "next/navigation"
import { format, parseISO, subDays, addDays, formatDistanceToNow } from "date-fns"
import { ChevronLeft, ChevronRight, MapPin, Clock, Zap, Navigation, RefreshCw, Trash2, Plus, Search, Settings2, X } from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { Button } from "@/components/ui/button"
import { PlaceOrdersEditor } from "@/components/location/PlaceOrdersEditor"
import { Input } from "@/components/ui/input"
import { trackToSvgPath } from "@/lib/gpx"
import { cn } from "@/lib/utils"
import HomeAndAway from "@/components/location/HomeAndAway"
import { TimelineImport } from "@/components/location/TimelineImport"
import { SuggestedPlaces } from "@/components/location/SuggestedPlaces"
import { DayJourney, type JourneySegment } from "@/components/location/DayJourney"

interface CheckIn {
  id: string
  place: string
  emoji: string
  note: string | null
  checkedAt: string
  isAuto?: boolean
}

interface SavedPlace {
  id: string
  name: string
  emoji: string
  address: string | null
  lat: number
  lng: number
  radiusM: number
}

interface GeoResult {
  lat: number
  lng: number
  label: string
}

// ── Saved Places Manager ──────────────────────────────────────────────────────
function SavedPlacesManager({ onClose }: { onClose: () => void }) {
  const [places, setPlaces]         = useState<SavedPlace[]>([])
  const [loading, setLoading]       = useState(true)
  const [showForm, setShowForm]     = useState(false)
  const [name, setName]             = useState("")
  const [emoji, setEmoji]           = useState("📍")
  const [query, setQuery]           = useState("")
  const [results, setResults]       = useState<GeoResult[]>([])
  const [searching, setSearching]   = useState(false)
  const [picked, setPicked]         = useState<GeoResult | null>(null)
  const [radius, setRadius]         = useState(100)
  const [saving, setSaving]         = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queryTimer                  = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    fetch("/api/saved-places")
      .then(r => r.json())
      .then(setPlaces)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const searchGeo = useCallback(async (q: string) => {
    if (q.length < 3) { setResults([]); return }
    setSearching(true)
    try {
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`)
      if (r.ok) setResults(await r.json())
    } finally {
      setSearching(false)
    }
  }, [])

  useEffect(() => {
    if (queryTimer.current) clearTimeout(queryTimer.current)
    queryTimer.current = setTimeout(() => searchGeo(query), 500)
    return () => { if (queryTimer.current) clearTimeout(queryTimer.current) }
  }, [query, searchGeo])

  async function handleSave() {
    if (!name.trim() || !picked) return
    setSaving(true)
    try {
      const r = await fetch("/api/saved-places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          emoji,
          address: picked.label,
          lat: picked.lat,
          lng: picked.lng,
          radiusM: radius,
        }),
      })
      if (r.ok) {
        const created: SavedPlace = await r.json()
        setPlaces(p => [created, ...p])
        setName(""); setEmoji("📍"); setQuery(""); setPicked(null); setResults([]); setRadius(100)
        setShowForm(false)
      }
    } finally {
      setSaving(false)
    }
  }

  // Two taps to delete, and the row comes back if the request fails — it used
  // to disappear before the request was even sent, so a failed delete left the
  // place gone from the screen but still in the database until a reload.
  async function handleDelete(id: string) {
    if (confirmDelete !== id) {
      setConfirmDelete(id)
      if (confirmTimer.current) clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmDelete(null), 4000)
      return
    }
    if (confirmTimer.current) clearTimeout(confirmTimer.current)
    setConfirmDelete(null)
    const previous = places
    setPlaces(p => p.filter(pl => pl.id !== id))
    try {
      const res = await fetch("/api/saved-places", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) throw new Error(String(res.status))
    } catch {
      setPlaces(previous)
    }
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-semibold text-sm">Saved Places</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Auto-detected in your GPS tracks every time you visit
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => setShowForm(v => !v)}>
            <Plus className="h-3 w-3"/> Add
          </Button>
          <button onClick={onClose} className="h-7 w-7 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground">
            <X className="h-3.5 w-3.5"/>
          </button>
        </div>
      </div>

      {showForm && (
        <div className="rounded-xl border border-border bg-secondary/30 p-4 space-y-3">
          <div className="flex gap-2">
            <Input
              value={emoji}
              onChange={e => setEmoji(e.target.value)}
              className="w-14 h-9 text-center text-lg"
              maxLength={2}
            />
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Place name, e.g. Kaviareň Vták"
              className="flex-1 h-9 text-sm"
            />
          </div>

          {/* Address search */}
          <div className="relative">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground"/>
              <Input
                value={picked ? picked.label.slice(0, 60) + (picked.label.length > 60 ? "…" : "") : query}
                onChange={e => { setQuery(e.target.value); setPicked(null) }}
                placeholder="Search address or place…"
                className="h-9 text-sm pl-9"
              />
              {picked && (
                <button onClick={() => { setPicked(null); setQuery("") }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5"/>
                </button>
              )}
            </div>
            {!picked && results.length > 0 && (
              <div className="absolute z-10 w-full bg-popover border border-border rounded-xl shadow-xl mt-1 overflow-hidden">
                {results.map((r, i) => (
                  <button key={i}
                    onClick={() => { setPicked(r); setQuery(""); setResults([]) }}
                    className="w-full text-left px-3 py-2.5 text-xs hover:bg-secondary transition-colors border-b border-border/50 last:border-b-0">
                    <span className="font-medium">{r.label.split(",")[0]}</span>
                    <span className="text-muted-foreground ml-1">{r.label.split(",").slice(1, 3).join(",")}</span>
                  </button>
                ))}
              </div>
            )}
            {searching && <p className="text-xs text-muted-foreground mt-1">Searching…</p>}
          </div>

          {picked && (
            <div className="text-xs text-green-400 bg-green-500/10 rounded-lg px-3 py-2">
              ✓ {picked.lat.toFixed(5)}, {picked.lng.toFixed(5)}
            </div>
          )}

          {/* Radius */}
          <div>
            <div className="flex justify-between text-xs text-muted-foreground mb-1">
              <span>Detection radius</span>
              <span className="font-medium text-foreground">{radius}m</span>
            </div>
            <input
              type="range" min={20} max={500} step={10} value={radius}
              onChange={e => setRadius(parseInt(e.target.value))}
              className="w-full accent-primary h-1.5"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground/60 mt-0.5">
              <span>20m</span><span>500m</span>
            </div>
          </div>

          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button size="sm" className="h-8 text-xs" onClick={handleSave}
              disabled={saving || !name.trim() || !picked}>
              {saving ? "Saving…" : "Save place"}
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-2 animate-pulse">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-xl">
              <div className="h-6 w-6 rounded bg-border shrink-0" />
              <div className="flex-1 space-y-1">
                <div className="h-3.5 rounded bg-border w-32" />
                <div className="h-3 rounded bg-border w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : places.length === 0 ? (
        <div className="rounded-xl border border-dashed p-5 text-center">
          <MapPin className="h-5 w-5 text-muted-foreground/30 mx-auto mb-2"/>
          <p className="text-sm text-muted-foreground">No saved places yet</p>
          <p className="text-xs text-muted-foreground/60 mt-1">Add a place and it&apos;ll be auto-detected in future GPS tracks</p>
        </div>
      ) : (
        <div className="space-y-2">
          {places.map(p => (
            <div key={p.id} className="group rounded-xl px-3 py-2.5 hover:bg-secondary/40 transition-colors">
            <div className="flex items-center gap-3">
              <span className="text-xl shrink-0">{p.emoji}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{p.name}</p>
                {p.address && <p className="text-xs text-muted-foreground truncate">{p.address.split(",").slice(0, 2).join(",")}</p>}
              </div>
              <span className="text-xs text-muted-foreground shrink-0">{p.radiusM}m</span>
              {/* Always visible: hover-to-reveal is unreachable on a touchscreen */}
              <button onClick={() => handleDelete(p.id)}
                aria-label={confirmDelete === p.id ? `Confirm deleting ${p.name}` : `Delete ${p.name}`}
                className={cn(
                  "transition-colors p-1 rounded-md shrink-0",
                  confirmDelete === p.id
                    ? "text-red-400 bg-red-500/15"
                    : "text-muted-foreground/60 hover:text-red-400"
                )}>
                <Trash2 className="h-3.5 w-3.5"/>
              </button>
            </div>
            <div className="pl-9"><PlaceOrdersEditor placeId={p.id} placeName={p.name} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Place-health correlation ──────────────────────────────────────────────────
type CorrelationConfidence = "insufficient" | "low" | "moderate" | "good"

interface CorrelationResult {
  placeId: string
  placeName: string
  placeEmoji: string
  visitCount: number
  confidence: CorrelationConfidence
  visitAvg: { readiness: number | null; sleepHours: number | null; mood: number | null; hrv: number | null; steps: number | null; restingHR: number | null }
  nonVisitAvg: { readiness: number | null; sleepHours: number | null; mood: number | null; hrv: number | null; steps: number | null; restingHR: number | null }
}

function DeltaBadge({ value, suffix, invert }: { value: number; suffix: string; invert?: boolean }) {
  const positive = invert ? value <= 0 : value >= 0
  return (
    <span className={`inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded ${positive ? "bg-green-500/15 text-green-400" : "bg-red-500/15 text-red-400"}`}>
      {value >= 0 ? "+" : ""}{value.toFixed(1)}{suffix}
    </span>
  )
}

const CONFIDENCE_LABEL: Record<CorrelationConfidence, string> = {
  insufficient: "Too few visits",
  low: "Low confidence",
  moderate: "Moderate confidence",
  good: "Good confidence",
}

function PlaceHealthImpact() {
  const [results, setResults] = useState<CorrelationResult[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const placesRes = await fetch("/api/saved-places").catch(() => null)
        if (!placesRes?.ok) { setLoading(false); return }
        const savedPlaces: SavedPlace[] = await placesRes.json()
        if (!savedPlaces.length) { setLoading(false); return }
        // One request for every place. Asking per place also made the server
        // re-read the whole 90-day health and mood history once per place,
        // since that part of the comparison is identical for all of them.
        const res = await fetch(
          `/api/location/correlation?placeIds=${savedPlaces.map(p => encodeURIComponent(p.id)).join(",")}`
        )
        const correlations: unknown[] = res.ok ? await res.json() : []
        const valid = (correlations as CorrelationResult[]).filter(c => c != null && c.placeId)
        valid.sort((a, b) => b.visitCount - a.visitCount)
        setResults(valid)
      } catch {}
      setLoading(false)
    }
    load()
  }, [])

  if (loading) return null
  if (results.length === 0) {
    return (
      <div className="mb-6">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Place Health Impact</p>
        <p className="text-xs text-muted-foreground">Add saved places above — after 6+ auto-detected visits, correlations with your health metrics will appear here.</p>
      </div>
    )
  }

  return (
    <div className="mb-6">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Place Health Impact</p>
      <div className="space-y-3">
        {results.map(r => {
          const readinessDelta = r.visitAvg.readiness != null && r.nonVisitAvg.readiness != null ? r.visitAvg.readiness - r.nonVisitAvg.readiness : null
          const sleepDelta     = r.visitAvg.sleepHours != null && r.nonVisitAvg.sleepHours != null ? r.visitAvg.sleepHours - r.nonVisitAvg.sleepHours : null
          const moodDelta      = r.visitAvg.mood != null && r.nonVisitAvg.mood != null ? r.visitAvg.mood - r.nonVisitAvg.mood : null
          const hrvDelta       = r.visitAvg.hrv != null && r.nonVisitAvg.hrv != null ? r.visitAvg.hrv - r.nonVisitAvg.hrv : null
          const stepsDelta     = r.visitAvg.steps != null && r.nonVisitAvg.steps != null ? r.visitAvg.steps - r.nonVisitAvg.steps : null
          const hrDelta        = r.visitAvg.restingHR != null && r.nonVisitAvg.restingHR != null ? r.visitAvg.restingHR - r.nonVisitAvg.restingHR : null
          const hasData = readinessDelta != null || sleepDelta != null || moodDelta != null || hrvDelta != null
          const isInsufficient = r.confidence === "insufficient"

          return (
            <div key={r.placeId} className={`rounded-xl border bg-card px-4 py-3 ${isInsufficient ? "opacity-60" : ""}`}>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-lg">{r.placeEmoji}</span>
                <p className="font-medium text-sm">{r.placeName}</p>
                <div className="ml-auto flex items-center gap-2">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${
                    r.confidence === "good"     ? "border-green-500/30 text-green-400 bg-green-500/10" :
                    r.confidence === "moderate" ? "border-blue-500/30 text-blue-400 bg-blue-500/10" :
                    r.confidence === "low"      ? "border-amber-500/30 text-amber-400 bg-amber-500/10" :
                                                   "border-border text-muted-foreground"
                  }`}>{CONFIDENCE_LABEL[r.confidence]}</span>
                  <span className="text-xs text-muted-foreground">{r.visitCount}×</span>
                </div>
              </div>

              {isInsufficient ? (
                <p className="text-xs text-muted-foreground">Visit {6 - r.visitCount} more time{6 - r.visitCount !== 1 ? "s" : ""} to unlock correlations</p>
              ) : !hasData ? (
                <p className="text-xs text-muted-foreground">No health data overlapping these visits yet</p>
              ) : (
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {readinessDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Readiness</span><DeltaBadge value={readinessDelta} suffix=" pts" />
                    </div>
                  )}
                  {sleepDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Sleep</span><DeltaBadge value={sleepDelta} suffix="h" />
                    </div>
                  )}
                  {hrvDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>HRV</span><DeltaBadge value={hrvDelta} suffix=" ms" />
                    </div>
                  )}
                  {moodDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Mood</span><DeltaBadge value={moodDelta} suffix="/5" />
                    </div>
                  )}
                  {stepsDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Steps</span><DeltaBadge value={stepsDelta} suffix="" />
                    </div>
                  )}
                  {hrDelta != null && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Resting HR</span><DeltaBadge value={hrDelta} suffix=" bpm" invert />
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[10px] text-muted-foreground/50 mt-2">
        Deltas compare health metrics on days you visited vs days you didn&apos;t, over the last 90 days. Correlation ≠ causation.
      </p>
    </div>
  )
}

// ── Check-ins section ─────────────────────────────────────────────────────────
function PlacesSection({ autoTagged }: { autoTagged: { name: string; emoji: string }[] }) {
  const [checkins, setCheckins]   = useState<CheckIn[]>([])
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState(false)
  const [newPlace, setNewPlace]   = useState("")
  const [adding, setAdding]       = useState(false)
  const [showAdd, setShowAdd]     = useState(false)
  const [showManager, setShowManager] = useState(false)

  const reload = useCallback(() => {
    setLoading(true)
    setError(false)
    fetch("/api/checkins?limit=30")
      .then(r => r.json())
      .then(data => setCheckins(Array.isArray(data) ? data : []))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { reload() }, [reload])

  // Refresh check-ins when auto-tagging creates new entries
  useEffect(() => {
    if (autoTagged.some(t => t)) reload()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTagged.length])

  async function handleAdd() {
    if (!newPlace.trim()) return
    setAdding(true)
    try {
      const res = await fetch("/api/checkins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ place: newPlace.trim(), emoji: "📍" }),
      })
      if (res.ok) {
        const created: CheckIn = await res.json()
        setCheckins(prev => [created, ...prev])
        setNewPlace(""); setShowAdd(false)
      }
    } finally {
      setAdding(false)
    }
  }

  async function handleDelete(id: string) {
    setCheckins(prev => prev.filter(c => c.id !== id))
    await fetch("/api/checkins", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    })
  }

  return (
    <div className="space-y-3">
      {/* Auto-tagged banner */}
      {autoTagged.filter(t => t).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {autoTagged.map((t, i) => (
            <span key={i} className="text-xs bg-green-500/10 text-green-400 border border-green-500/20 rounded-full px-3 py-1">
              <CraftedGlyph icon={Zap} emoji="⚡" className="h-3 w-3 inline" /> {t.emoji} {t.name} auto-tagged
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider inline-flex items-center gap-1.5">
          <CraftedGlyph icon={MapPin} emoji="📍" className="h-3.5 w-3.5" /> Places visited
        </p>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setShowManager(v => !v)}>
            <Settings2 className="h-3.5 w-3.5"/> Saved
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setShowAdd(v => !v)}>
            <Plus className="h-3.5 w-3.5"/> Add
          </Button>
        </div>
      </div>

      {showManager && <SavedPlacesManager onClose={() => setShowManager(false)}/>}

      {showAdd && (
        <div className="flex gap-2">
          <Input value={newPlace} onChange={e => setNewPlace(e.target.value)}
            placeholder="Place name…" className="h-8 text-sm"
            onKeyDown={e => e.key === "Enter" && handleAdd()} autoFocus/>
          <Button size="sm" className="h-8 shrink-0" onClick={handleAdd} disabled={adding || !newPlace.trim()}>
            Save
          </Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-1.5 animate-pulse">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-lg">
              <div className="h-5 w-5 rounded bg-border shrink-0" />
              <div className="h-3.5 rounded bg-border flex-1 max-w-xs" />
              <div className="h-3 rounded bg-border w-16" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-dashed bg-card/30 p-5 text-center">
          <p className="text-sm text-muted-foreground">Couldn&apos;t load check-ins</p>
          <button onClick={reload} className="text-xs text-primary underline mt-1.5">Retry</button>
        </div>
      ) : checkins.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card/30 p-6 text-center">
          <MapPin className="h-6 w-6 text-muted-foreground/30 mx-auto mb-2"/>
          <p className="text-sm text-muted-foreground">No places logged yet</p>
          <p className="text-xs text-muted-foreground/60 mt-1">Add saved places above to auto-detect visits from your GPS tracks</p>
        </div>
      ) : (
        <div className="space-y-1">
          {checkins.map(c => (
            <div key={c.id} className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-secondary/40 transition-colors group">
              <span className="text-lg shrink-0">{c.emoji}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-medium truncate">{c.place}</p>
                  {c.isAuto && (
                    <span className="text-[10px] bg-green-500/10 text-green-400 border border-green-500/20 rounded-full px-1.5 shrink-0 inline-flex items-center gap-0.5">
                      <CraftedGlyph icon={Zap} emoji="⚡" className="h-2.5 w-2.5" /> auto
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(c.checkedAt), { addSuffix: true })}</p>
              </div>
              {c.note && !c.isAuto && <p className="text-xs text-muted-foreground truncate max-w-[120px]">{c.note}</p>}
              <button onClick={() => handleDelete(c.id)}
                aria-label={`Delete check-in at ${c.place}`}
                className="text-muted-foreground/60 hover:text-red-400 transition-colors p-1 shrink-0">
                <Trash2 className="h-3.5 w-3.5"/>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * How many days get a chip. The API returns every tracked day now, because the
 * date picker has to know the range — but a year of chips is a wall, so the
 * strip stays a strip and the picker covers the rest.
 */
const RECENT_DAY_CHIPS = 30

type TrackData = {
  points:      { lat: number; lon: number }[]
  distanceKm:  number
  durationMin: number
  movingMin:   number
  maxSpeedKmh: number
  avgSpeedKmh: number
  startTime:   string | null
  endTime:     string | null
  autoTagged:  { id: string; name: string; emoji: string; isNew: boolean }[]
  stops?:      { lat: number; lon: number; start: string; end: string; minutes: number }[]
  journey?:    JourneySegment[]
}

/**
 * One marker per place, not per visit.
 *
 * Returns each distinct place with the visit numbers that happened there and
 * their total time, in first-visit order — so the marker can be found from the
 * list and a place you returned to reads as one dot rather than two stacked.
 */
function groupStops(stops: { lat: number; lon: number; minutes: number }[]) {
  const SAME_PLACE_M = 150
  const groups: { lat: number; lon: number; minutes: number; indices: number[] }[] = []
  stops.forEach((st, i) => {
    const hit = groups.find(g => distanceM(g.lat, g.lon, st.lat, st.lon) <= SAME_PLACE_M)
    if (hit) {
      hit.minutes += st.minutes
      hit.indices.push(i + 1)
      return
    }
    groups.push({ lat: st.lat, lon: st.lon, minutes: st.minutes, indices: [i + 1] })
  })
  return groups
}

function TrackSvg({ points, stops = [], width = 800, height = 400 }: {
  points: { lat: number; lon: number }[]
  stops?: { lat: number; lon: number; minutes: number }[]
  width?: number; height?: number
}) {
  const data = trackToSvgPath(points, width, height, 24)
  if (!data) {
    return (
      <div className="w-full rounded-2xl bg-secondary/30 flex items-center justify-center" style={{ height }}>
        <p className="text-muted-foreground text-sm">Not enough track data</p>
      </div>
    )
  }
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-2xl"
      style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--primary) 6%, transparent) 0%, color-mix(in srgb, var(--card) 80%, transparent) 100%)" }}>
      <defs>
        <linearGradient id="trackGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style={{ stopColor: "var(--primary)" }}/>
          <stop offset="100%" style={{ stopColor: "var(--primary)", stopOpacity: 0.6 }}/>
        </linearGradient>
        <filter id="glow">
          <feGaussianBlur stdDeviation="2" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      <path d={data.pathD} fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity="0.2"/>
      <path d={data.pathD} fill="none" stroke="url(#trackGrad)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx={data.startX} cy={data.startY} r="5" fill="var(--muted-foreground)" opacity="0.9"/>
      <circle cx={data.startX} cy={data.startY} r="9" fill="var(--muted-foreground)" opacity="0.2"/>
      <circle cx={data.endX}   cy={data.endY}   r="6" fill="var(--primary)" opacity="0.9"/>
      <circle cx={data.endX}   cy={data.endY}   r="10" fill="var(--primary)" opacity="0.2"/>

      {/* The stops, numbered in the order they happened. A route on its own
          cannot distinguish an afternoon in one café from an afternoon of
          errands — these are the part of the day worth reading.

          Grouped by place first. Home in the morning and home at night are the
          same dot, and drawing them separately meant the later one covered the
          earlier one exactly: on an ordinary out-and-back day the map showed
          three markers for five stays and gave no sign the other two existed. */}
      {groupStops(stops).map(g => {
        const cx = data.toX(g.lon)
        const cy = data.toY(g.lat)
        // Longer stays read larger, bounded so a whole night does not swallow
        // the map and ten minutes is still visible.
        const r = Math.max(8, Math.min(17, 7 + Math.sqrt(g.minutes)))
        // "1·5" while it still fits, then a count — the list below carries the
        // detail, so the marker only has to be findable from it.
        const label = g.indices.length === 1 ? `${g.indices[0]}`
          : g.indices.length === 2 ? g.indices.join("·")
          : `×${g.indices.length}`
        return (
          <g key={`${g.lat}-${g.lon}`}>
            <circle cx={cx} cy={cy} r={r + 4} fill="var(--primary)" opacity="0.12"/>
            <circle cx={cx} cy={cy} r={r} fill="var(--card)" stroke="var(--primary)" strokeWidth="2"/>
            <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
              fontSize={label.length > 2 ? 8 : 10} fontWeight="600" fill="var(--foreground)">{label}</text>
          </g>
        )
      })}
    </svg>
  )
}

function StatCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border px-4 py-3 card-health">
      <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <p className="text-2xl font-bold tabular-nums log-ink">{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  )
}

export default function LocationPage() {
  const searchParams = useSearchParams()
  const scrolledToInsights = useRef(false)
  const [date, setDate]           = useState(() => { const _d = new Date(); return [_d.getFullYear(), String(_d.getMonth()+1).padStart(2,"0"), String(_d.getDate()).padStart(2,"0")].join("-") })
  const [track, setTrack]         = useState<TrackData | null>(null)
  const [loading, setLoading]     = useState(true)
  const [availDates, setAvailDates] = useState<string[]>([])
  // Bumped after a timeline import (fresh suggestion mining) and after a
  // suggestion is saved (PlacesSection remounts and refetches).
  const [suggestKey, setSuggestKey] = useState(0)
  const [placesKey, setPlacesKey]   = useState(0)

  const load = useCallback(async (d: string) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/location?date=${d}`)
      setTrack(res.ok ? await res.json() : null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetch("/api/location?list=1").then(r => r.json()).then(setAvailDates).catch(() => {})
  }, [])

  useEffect(() => { load(date) }, [date, load])

  // Insights used to be a tab, and ?tab=insights is in links and bookmarks. The
  // section still exists, further down, so honour the address rather than
  // dropping people at the top with no idea what changed.
  //
  // After the day has loaded, not on mount: the map and the places above it
  // arrive asynchronously and push the section down, so scrolling first lands
  // somewhere that is no longer where the section is.
  useEffect(() => {
    if (loading || scrolledToInsights.current) return
    if (searchParams.get("tab") !== "insights") return
    scrolledToInsights.current = true
    // A frame is not enough: the places list and the insights below it fetch
    // their own data and change height after this, so a scroll timed to the
    // day's load lands where the section briefly was. A short settle, and
    // instant rather than smooth, so the animation cannot be overtaken by the
    // layout moving underneath it.
    const t = setTimeout(() => {
      document.getElementById("insights")?.scrollIntoView({ behavior: "auto", block: "start" })
    }, 400)
    return () => clearTimeout(t)
  }, [loading, searchParams])

  function prevDay() { setDate(d => format(subDays(parseISO(d), 1), "yyyy-MM-dd")) }
  function nextDay() { setDate(d => format(addDays(parseISO(d), 1), "yyyy-MM-dd")) }
  const _now2 = new Date(); const _todayStr = [_now2.getFullYear(), String(_now2.getMonth()+1).padStart(2,"0"), String(_now2.getDate()).padStart(2,"0")].join("-")
  const isToday = date === _todayStr

  const formatDuration = (min: number) => {
    if (min < 60) return `${Math.round(min)}m`
    return `${Math.floor(min / 60)}h ${Math.round(min % 60)}m`
  }

  return (
    <div className="space-y-5">
      <CraftedHeader />
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="original-only text-2xl font-bold">Location</h1>
          <h1 className="crafted-only flex items-center gap-2 text-[21px] font-semibold tracking-[-0.025em]">
            <MapPin className="h-5 w-5 text-muted-foreground" aria-hidden />
            Location
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">Route trace · places · health correlations</p>
        </div>
        {(
        <div className="flex items-center gap-2">
          <Button size="icon" variant="outline" className="h-8 w-8" onClick={prevDay}>
            <ChevronLeft className="h-4 w-4"/>
          </Button>
          <span className="text-sm font-semibold min-w-[120px] text-center">
            {format(parseISO(date), "EEE, MMM d yyyy")}
          </span>
          <Button size="icon" variant="outline" className="h-8 w-8" onClick={nextDay} disabled={isToday}>
            <ChevronRight className="h-4 w-4"/>
          </Button>
          {/* Any tracked day in one tap. A Timeline import is years of history,
              and the arrows plus a thirty-chip list reached the last month of
              it — everything before that was in the database and needed several
              hundred clicks. Bounded by the real extent of the data, so the
              picker cannot land on a day that has none. */}
          <input
            type="date"
            value={date}
            min={availDates.length > 0 ? availDates[availDates.length - 1] : undefined}
            max={_todayStr}
            onChange={e => { if (e.target.value) setDate(e.target.value) }}
            aria-label="Jump to a date"
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground"
          />
          {!isToday && (
            <Button size="sm" variant="outline" onClick={() => { const _t = new Date(); setDate([_t.getFullYear(), String(_t.getMonth()+1).padStart(2,"0"), String(_t.getDate()).padStart(2,"0")].join("-")) }}>Today</Button>
          )}
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => load(date)} disabled={loading}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")}/>
          </Button>
        </div>
        )}
      </div>


      {loading ? (
        <div className="w-full rounded-2xl bg-secondary/30 flex items-center justify-center" style={{ height: 320 }}>
          <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground"/>
        </div>
      ) : !track || track.points.length < 2 ? (
        <div className="w-full rounded-2xl border bg-card flex flex-col items-center justify-center gap-3" style={{ height: 320 }}>
          <MapPin className="h-8 w-8 text-muted-foreground/40"/>
          <p className="text-muted-foreground">No GPS data for {format(parseISO(date), "MMM d")}</p>
          {availDates.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Latest available:{" "}
              <button className="text-primary underline" onClick={() => setDate(availDates[0])}>
                {format(parseISO(availDates[0]), "MMM d yyyy")}
              </button>
            </p>
          )}
        </div>
      ) : (
        <TrackSvg points={track.points} stops={track.stops ?? []} width={800} height={320}/>
      )}

      {track && track.points.length >= 2 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard icon={<Navigation className="h-3.5 w-3.5"/>} label="Distance" value={`${track.distanceKm.toFixed(2)} km`}/>
            <StatCard icon={<Clock className="h-3.5 w-3.5"/>} label="Moving time" value={formatDuration(track.movingMin)} sub={`Total: ${formatDuration(track.durationMin)}`}/>
            <StatCard icon={<Zap className="h-3.5 w-3.5"/>} label="Avg speed" value={`${track.avgSpeedKmh.toFixed(1)} km/h`}/>
            <StatCard icon={<Zap className="h-3.5 w-3.5"/>} label="Max speed" value={`${track.maxSpeedKmh.toFixed(1)} km/h`}/>
          </div>
          {track.startTime && track.endTime && (
            <p className="text-xs text-muted-foreground">
              {format(parseISO(track.startTime), "HH:mm")} → {format(parseISO(track.endTime), "HH:mm")}
              &nbsp;·&nbsp;{track.points.length} GPS points recorded
            </p>
          )}

          {/* The day in words. The map shows where; this says what happened —
              which stops were which places, and how the gaps between them were
              travelled. It replaced a numbered list of stop times that could
              say neither, and keeps the numbering so the map still keys to it. */}
          {track.journey && track.journey.length > 0 && (
            <div className="rounded-2xl border border-border bg-card/40 px-4 py-3.5">
              <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Where the day went
              </p>
              <DayJourney
                date={date}
                journey={track.journey}
                onPlaceSaved={() => { load(date); setPlacesKey(k => k + 1) }}
              />
            </div>
          )}
        </>
      )}

      {availDates.length > 1 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            Recent days
            {availDates.length > RECENT_DAY_CHIPS && (
              <span className="ml-2 font-normal normal-case tracking-normal text-muted-foreground/60">
                · {availDates.length} days tracked, use the date picker for older
              </span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {availDates.slice(0, RECENT_DAY_CHIPS).map(d => (
              <button key={d} onClick={() => setDate(d)}
                className={cn(
                  "text-xs px-3 py-1.5 rounded-lg border transition-all",
                  d === date
                    ? "bg-primary/15 border-primary/30 text-primary font-semibold"
                    : "border-border text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                )}>
                {format(parseISO(d), "MMM d")}
              </button>
            ))}
          </div>
        </div>
      )}

      <SuggestedPlaces refreshKey={suggestKey} onSaved={() => setPlacesKey(k => k + 1)} />
      <PlacesSection key={placesKey} autoTagged={track?.autoTagged ?? []}/>
      <PlaceHealthImpact />

      {/* The descriptive half of the retired Place patterns page: the home /
          out / away strip, away-vs-home summary, trips, and the data-source
          provenance block. Location history belongs with location. The
          CORRELATIONAL half (per-place deltas, the away/walking/slept-away
          patterns) lives on Insights now, with the rest of "what predicts
          what". */}
      <section id="insights" className="border-t border-border pt-5 scroll-mt-4">
        <HomeAndAway />
      </section>

      <TimelineImport onImported={() => {
        load(date)
        fetch("/api/location?list=1").then(r => r.json()).then(setAvailDates).catch(() => {})
        setSuggestKey(k => k + 1)
      }} />
    </div>
  )
}
