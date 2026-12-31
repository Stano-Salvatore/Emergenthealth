"use client"

import { useEffect, useState, useCallback } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EuroDateInput } from "@/components/ui/EuroDateInput"
import { cn } from "@/lib/utils"
import { Trash2, Plus, ChevronDown, ChevronUp } from "lucide-react"
import { format } from "date-fns"
import { LabImportCard } from "@/components/labs/LabImportCard"
import { LabTrendsCard } from "@/components/labs/LabTrendsCard"
import { canonicalMarker, CANONICAL_MARKERS } from "@/lib/lab-markers"
import { convertLabValue, formatLabUnit, normalizeUnit } from "@/lib/lab-units"
import { implausibleJump, suggestedUnit } from "@/lib/lab-entry"
import { rangeStatus } from "@/lib/lab-trends"
import { labValueText, parseLabFlag, parseLabQualifier } from "@/lib/lab-flags"
import { LabTidyCard } from "@/components/labs/LabTidyCard"

interface LabResult {
  id: string
  marker: string
  value: number
  unit: string
  referenceMin: number | null
  referenceMax: number | null
  date: string
  notes: string | null
  flag: string | null
  qualifier: string | null
}

const COMMON_MARKERS = [
  "Vitamin D", "TSH", "Ferritin", "HbA1c", "Cholesterol", "LDL", "HDL",
  "Triglycerides", "Glucose", "Creatinine", "ALT", "AST", "B12", "Folate",
  "Iron", "CRP",
]

function statusColor(r: LabResult) {
  const { value, referenceMin: min, referenceMax: max } = r
  // A limit, or a row with no printed range, is read the way the trend card
  // reads it: what the limit settles, else the lab's own mark.
  if (parseLabQualifier(r.qualifier) || (min == null && max == null)) {
    const status = rangeStatus({ ...r, flag: parseLabFlag(r.flag), qualifier: parseLabQualifier(r.qualifier) })
    return status === "above" || status === "below" ? "text-status-off"
      : status === "in-range" ? "text-status-on"
        : "text-foreground"
  }
  const inRange =
    (min == null || value >= min) && (max == null || value <= max)
  if (inRange) {
    const nearMin = min != null && value < min + (min * 0.1)
    const nearMax = max != null && value > max - (max * 0.1)
    if (nearMin || nearMax) return "text-status-watch"
    return "text-status-on"
  }
  return "text-status-off"
}

function statusDot(color: string) {
  if (color === "text-status-on") return "bg-status-on"
  if (color === "text-status-watch") return "bg-status-watch"
  if (color === "text-status-off") return "bg-status-off"
  return "bg-muted-foreground"
}

function Sparkline({ marker, entries }: { marker: string; entries: LabResult[] }) {
  const byDate = [...entries].sort((a, b) => a.date.localeCompare(b.date))
  const unit = byDate[byDate.length - 1]?.unit ?? ""
  // Every point in the latest reading's unit: 30 ng/mL then 60 nmol/l is a
  // 20% fall, not a doubling. A point that can't be converted is left out
  // rather than drawn at a number from another scale.
  const sorted = byDate
    .map(e => {
      const v = normalizeUnit(e.unit) === normalizeUnit(unit) ? e.value : convertLabValue(e.value, e.unit, unit, marker)
      return v == null ? null : { ...e, value: v }
    })
    .filter((e): e is LabResult => e != null)
  if (sorted.length < 2) return null
  const values = sorted.map(e => e.value)
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const range = maxVal - minVal || 1
  const W = 200
  const H = 40
  const pad = 4

  const points = sorted.map((e, i) => {
    const x = pad + (i / (sorted.length - 1)) * (W - pad * 2)
    const y = H - pad - ((e.value - minVal) / range) * (H - pad * 2)
    return { x, y, limit: parseLabQualifier(e.qualifier) != null }
  })

  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")

  return (
    <svg width={W} height={H} className="opacity-70">
      <path d={pathD} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-primary" />
      {points.map((p, i) => (
        // A limit is drawn hollow: its height is the limit, not a measurement.
        <circle key={i} cx={p.x} cy={p.y} r="2.5" className={p.limit ? "fill-none stroke-primary" : "fill-primary"} />
      ))}
    </svg>
  )
}

function MarkerCard({
  marker,
  entries,
  onDelete,
}: {
  marker: string
  entries: LabResult[]
  onDelete: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date))
  const latest = sorted[0]
  const color = statusColor(latest)

  return (
    <Card className="bg-card/60 border-border/50">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-sm font-semibold text-foreground">{marker}</CardTitle>
          <button
            onClick={() => setExpanded(e => !e)}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 mt-1">
          <span className="text-3xl font-semibold tabular-nums text-foreground">
            {labValueText(latest.value, latest.qualifier)}
          </span>
          <span className={cn("mb-2 inline-block h-2.5 w-2.5 rounded-full", statusDot(color))} aria-hidden />
          <span className="text-muted-foreground text-sm">{formatLabUnit(latest.unit)}</span>
          {(latest.referenceMin != null || latest.referenceMax != null) && (
            <span className="text-muted-foreground text-xs mb-1">
              ref: {latest.referenceMin ?? "—"}–{latest.referenceMax ?? "—"}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {format(new Date(latest.date), "MMM d, yyyy")}
          {entries.length > 1 && ` · ${entries.length} readings`}
        </p>
      </CardHeader>
      {entries.length >= 2 && (
        <CardContent className="pt-0 pb-3 px-4">
          <Sparkline marker={marker} entries={entries} />
        </CardContent>
      )}
      {expanded && (
        <CardContent className="pt-0 pb-3 px-4 space-y-1">
          {sorted.map(e => (
            <div
              key={e.id}
              className="flex items-center justify-between gap-2 py-1.5 border-t border-border/30 text-sm"
            >
              <span className="text-muted-foreground text-xs w-24 shrink-0">
                {format(new Date(e.date), "MMM d, yyyy")}
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-foreground">
                <span className={cn("inline-block h-2 w-2 rounded-full", statusDot(statusColor(e)))} aria-hidden />
                {labValueText(e.value, e.qualifier)} {formatLabUnit(e.unit)}
              </span>
              {e.notes && <span className="text-muted-foreground text-xs flex-1 truncate">{e.notes}</span>}
              <button
                onClick={() => onDelete(e.id)}
                className="text-muted-foreground hover:text-status-off transition-colors ml-auto shrink-0"
                aria-label="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  )
}

export default function LabsPage() {
  const [grouped, setGrouped] = useState<Record<string, LabResult[]>>({})
  const [loading, setLoading] = useState(true)

  const [marker, setMarker] = useState("")
  const [value, setValue] = useState("")
  const [unit, setUnit] = useState("")
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"))
  const [refMin, setRefMin] = useState("")
  const [refMax, setRefMax] = useState("")
  const [notes, setNotes] = useState("")
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/labs")
      const data = await res.json()
      setGrouped(data && typeof data === "object" && !Array.isArray(data) ? data : {})
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // The trends card reads its own endpoint; after an import or a tidy it is
  // re-mounted so it doesn't keep showing the names it loaded before.
  const [trendsRev, setTrendsRev] = useState(0)
  const reloadAll = useCallback(() => { load(); setTrendsRev(r => r + 1) }, [load])

  function handleMarkerChange(v: string) {
    setMarker(v)
    const suggested = suggestedUnit(v, grouped)
    if (suggested) setUnit(suggested)
    if (v.length > 0) {
      // Suggest across everything the importer knows how to name, so a typed
      // entry lands on the same marker as an imported one rather than starting
      // a parallel series next to it.
      const pool = [...new Set([...COMMON_MARKERS, ...CANONICAL_MARKERS])]
      setSuggestions(pool.filter(m => m.toLowerCase().includes(v.toLowerCase()) && m !== v))
    } else {
      setSuggestions([])
    }
  }

  function pickSuggestion(m: string) {
    setMarker(m)
    setUnit(suggestedUnit(m, grouped) ?? "")
    setSuggestions([])
  }

  async function handleAdd() {
    const numVal = parseFloat(value)
    if (!marker || isNaN(numVal) || !unit || !date) return
    setSaving(true)
    try {
      const res = await fetch("/api/labs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // "cholesterol celkový" typed here has to become the same marker the
          // importer would have produced, or the trend splits in two.
          marker: canonicalMarker(marker),
          value: numVal,
          unit,
          date,
          referenceMin: refMin !== "" ? parseFloat(refMin) : undefined,
          referenceMax: refMax !== "" ? parseFloat(refMax) : undefined,
          notes: notes || undefined,
        }),
      })
      if (res.ok) {
        setMarker("")
        setValue("")
        setUnit("")
        setRefMin("")
        setRefMax("")
        setNotes("")
        setSuggestions([])
        await load()
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    await fetch("/api/labs", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    })
    await load()
  }

  const markerList = Object.keys(grouped)
  const jump = marker && value ? implausibleJump(marker, parseFloat(value), unit, grouped) : null

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 sm:p-6 space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Lab results</h1>
        <p className="text-muted-foreground text-sm mt-1">Track your blood work and biomarkers over time.</p>
      </div>

      {/* What moved since the last draw, and what was going on in between */}
      <LabTrendsCard key={trendsRev} />

      {/* The whole page in one shot, instead of a row at a time */}
      <LabImportCard onSaved={reloadAll} />

      {/* Rows saved under names from before the marker map grew */}
      <LabTidyCard onApplied={reloadAll} />

      <Card className="bg-card/60 border-border/50">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Plus className="h-4 w-4" /> Add result
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Input
              placeholder="Marker name (e.g. Vitamin D)"
              value={marker}
              onChange={e => handleMarkerChange(e.target.value)}
              className="bg-background/50"
            />
            {suggestions.length > 0 && (
              <ul className="absolute z-10 top-full left-0 right-0 mt-1 bg-popover border border-border rounded-lg shadow-lg overflow-hidden">
                {suggestions.slice(0, 6).map(s => (
                  <li key={s}>
                    <button
                      className="w-full text-left px-3 py-2 text-sm hover:bg-secondary/60 transition-colors text-foreground"
                      onClick={() => pickSuggestion(s)}
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input
              placeholder="Value"
              type="number"
              value={value}
              onChange={e => setValue(e.target.value)}
              className="bg-background/50"
            />
            <Input
              placeholder="Unit"
              value={unit}
              onChange={e => setUnit(e.target.value)}
              className="bg-background/50"
            />
            <EuroDateInput
              value={date}
              onChange={setDate}
              className="bg-background/50"
            />
            <Input
              placeholder="Notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="bg-background/50"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              placeholder="Ref min"
              type="number"
              value={refMin}
              onChange={e => setRefMin(e.target.value)}
              className="bg-background/50"
            />
            <Input
              placeholder="Ref max"
              type="number"
              value={refMax}
              onChange={e => setRefMax(e.target.value)}
              className="bg-background/50"
            />
          </div>

          {jump && (
            <p className="text-xs text-status-watch">
              That is about {Math.round(jump.factor)}× the last {canonicalMarker(marker)} ({labValueText(jump.previous.value, jump.previous.qualifier)} {jump.previous.unit} on{" "}
              {format(new Date(jump.previous.date), "MMM d, yyyy")}) — check the unit before saving.
            </p>
          )}

          <Button
            onClick={handleAdd}
            disabled={saving || !marker || !value || !unit || !date}
            className="w-full"
          >
            {saving ? "Saving…" : "Add result"}
          </Button>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-xl border bg-card p-4 space-y-3">
              <div className="h-4 rounded bg-border w-32" />
              <div className="h-10 rounded bg-border/60 w-full" />
              <div className="h-3 rounded bg-border w-24" />
            </div>
          ))}
        </div>
      ) : markerList.length === 0 ? (
        <p className="text-muted-foreground text-sm">No lab results yet. Add your first result above.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {markerList.map(m => (
            <MarkerCard
              key={m}
              marker={m}
              entries={grouped[m]}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}
