"use client"

import { useRef, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, FileText, FileUp, Info, X } from "lucide-react"
import { todayLocalISO } from "@/lib/local-date"
import { LAB_IMPORT_MAX_CHARS, LAB_IMPORT_TOO_LARGE } from "@/lib/lab-import-limit"
import { formatLabUnit } from "@/lib/lab-units"

// Photograph the printout or drop in the lab's PDF. Nothing is saved until
// every row has been seen next to the original and confirmed — a transcription
// the user hasn't checked has no business in a health record, and a wrong
// number here would quietly follow them through every chart in the app.

interface Row {
  marker: string
  rawMarker: string
  value: number
  unit: string
  referenceMin: number | null
  referenceMax: number | null
  flag: "low" | "high" | "normal" | null
  qualifier: "<" | ">" | null
  checks: { kind: "name" | "range" | "limit"; text: string }[]
}

interface QualitativeRow {
  marker: string
  rawMarker: string
  value: string
  rawValue: string
}

/** A range box: empty is "no bound", not zero. */
const bound = (s: string): number | null => {
  const n = s.trim() === "" ? NaN : Number(s)
  return Number.isFinite(n) ? n : null
}

type RowStatus = "high" | "low" | "borderline" | "in-range" | null

/** Visual status for a review row: out of range, at/near a limit, or in range. */
function rowStatus(r: Row): RowStatus {
  if (r.flag === "high") return "high"
  if (r.flag === "low") return "low"
  const { value, referenceMin: min, referenceMax: max, qualifier } = r
  if (min == null && max == null) return null
  if (qualifier === "<") {
    if (max != null && value <= max) return "in-range"
    return null
  }
  if (qualifier === ">") {
    if (min != null && value >= min) return "in-range"
    return null
  }
  if (min != null && value < min) return "low"
  if (max != null && value > max) return "high"
  const span = min != null && max != null ? max - min : null
  const nearMax = max != null && (value === max || (span != null && span > 0 && value >= max - span * 0.05))
  const nearMin = min != null && min > 0 && (value === min || (span != null && span > 0 && value <= min + span * 0.05))
  if (nearMax || nearMin) return "borderline"
  return "in-range"
}

interface Parsed {
  date: string | null
  lab: string | null
  results: Row[]
  qualitative?: QualitativeRow[]
  unreadable: string[]
  note: string | null
  disclaimer?: string
}

/** Long edge cap for photos — plenty for printed text, far less to upload. */
const MAX_EDGE = 2200

async function toDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error("read failed"))
    fr.readAsDataURL(file)
  })
  // PDFs go up untouched; re-encoding one would only lose text.
  if (!file.type.startsWith("image/")) return raw

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error("decode failed"))
    el.src = raw
  })
  const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height))
  if (scale === 1) return raw

  const canvas = document.createElement("canvas")
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext("2d")
  if (!ctx) return raw
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  // 0.92 rather than the usual 0.8: JPEG artefacts around small print are
  // exactly what turns a 7 into a 1.
  return canvas.toDataURL("image/jpeg", 0.92)
}

export function LabImportCard({ onSaved }: { onSaved: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [keep, setKeep] = useState<boolean[]>([])
  const [date, setDate] = useState("")
  const [saving, setSaving] = useState(false)
  const [openInfo, setOpenInfo] = useState<Record<string, boolean>>({})
  const [showQualitative, setShowQualitative] = useState(false)
  const [showDisclaimer, setShowDisclaimer] = useState(false)

  async function handleFile(file: File) {
    setBusy(true)
    setError(null)
    setParsed(null)
    setOpenInfo({})
    setShowQualitative(false)
    setShowDisclaimer(false)
    try {
      const document = await toDataUrl(file)
      if (document.length > LAB_IMPORT_MAX_CHARS) {
        setError(LAB_IMPORT_TOO_LARGE)
        return
      }
      const res = await fetch("/api/labs/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document }),
      })
      // The platform's own 413 and 504 are plain text, not the route's JSON.
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(
          data.error ??
            (res.status === 413 ? LAB_IMPORT_TOO_LARGE
              : res.status === 504 ? "Reading that report took too long — try fewer pages at a time."
                : "Couldn't read that file."),
        )
        return
      }
      setParsed(data)
      const incoming: Row[] = (data.results ?? []).map((r: Row) => ({
        ...r,
        unit: formatLabUnit(r.unit),
      }))
      setRows(incoming)
      // Every row starts ticked, limits included: "< 5" is stored with its
      // sign, so saving it records what the report says rather than an exact 5.
      setKeep(incoming.map(() => true))
      setDate(data.date ?? todayLocalISO())
    } catch {
      setError("Couldn't read that file.")
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  function editRow(i: number, patch: Partial<Row>) {
    setRows(prev => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }

  /** A range the user has corrected no longer carries the warning about it. */
  function editRange(i: number, patch: Pick<Partial<Row>, "referenceMin" | "referenceMax">) {
    setRows(prev => prev.map((r, j) => (j === i ? { ...r, ...patch, checks: r.checks.filter(c => c.kind !== "range") } : r)))
  }

  async function save() {
    const chosen = rows.filter((_, i) => keep[i])
    if (chosen.length === 0 || !date) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/labs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          results: chosen.map(r => ({
            marker: r.marker,
            value: r.value,
            unit: r.unit,
            referenceMin: r.referenceMin,
            referenceMax: r.referenceMax,
            flag: r.flag,
            qualifier: r.qualifier,
            notes: parsed?.lab ? `Imported from ${parsed.lab}` : "Imported from a document",
          })),
        }),
      })
      if (!res.ok) throw new Error()
      setParsed(null)
      setRows([])
      onSaved()
    } catch {
      setError("Couldn't save those results.")
    } finally {
      setSaving(false)
    }
  }

  const chosenCount = keep.filter(Boolean).length
  const qualitative = parsed?.qualitative ?? []

  return (
    <Card className="border-primary/20 bg-primary/5">
      <CardContent className="pt-3 pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              Import from a photo or PDF
            </p>
            <p className="text-[11px] text-muted-foreground">
              Every marker on the page in one go, instead of typing them one at a time.
            </p>
          </div>
          {!parsed && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
              <FileUp className="h-3.5 w-3.5 mr-1" />
              {busy ? "Reading…" : "Choose file"}
            </Button>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
        />

        {error && <p className="text-[11px] text-status-off">{error}</p>}

        {parsed && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] text-muted-foreground">Sample date</label>
              <Input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="h-7 w-36 text-xs"
              />
              {parsed.lab && (
                <span className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                  · {parsed.lab}
                </span>
              )}
              <button
                onClick={() => { setParsed(null); setRows([]); setError(null) }}
                aria-label="Discard import"
                className="ml-auto text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {!parsed.date && (
              <p className="text-[11px] text-status-watch">
                No date was printed where the reader could find it — check this one before saving.
              </p>
            )}

            <div className="space-y-1.5">
              {rows.map((r, i) => {
                const status = rowStatus(r)
                const checkKey = `row-${i}`
                const hasChecks = (r.checks ?? []).length > 0
                return (
                  <div
                    key={i}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 space-y-1.5",
                      keep[i] ? "border-border bg-card/70" : "border-border/40 opacity-50",
                    )}
                  >
                    {/* Row 1: checkbox + marker name (prominent) + original code + status */}
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={keep[i]}
                        onChange={e => setKeep(prev => prev.map((k, j) => (j === i ? e.target.checked : k)))}
                        aria-label={`Keep ${r.marker}`}
                        className="mt-1 h-3.5 w-3.5 shrink-0 accent-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <Input
                          value={r.marker}
                          aria-label="Marker name"
                          onChange={e => editRow(i, { marker: e.target.value })}
                          className="h-6 border-0 bg-transparent px-0 text-sm font-medium text-foreground shadow-none focus-visible:ring-0"
                        />
                        {r.rawMarker && r.rawMarker.toLowerCase() !== r.marker.toLowerCase() && (
                          <p className="text-[11px] text-muted-foreground truncate leading-tight">
                            {r.rawMarker}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        {status === "high" && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-status-off/10 px-1.5 py-0.5 text-[10px] font-medium text-status-off">
                            <ArrowUp className="h-2.5 w-2.5" aria-hidden />
                            High
                          </span>
                        )}
                        {status === "low" && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-status-watch/15 px-1.5 py-0.5 text-[10px] font-medium text-status-watch">
                            <ArrowDown className="h-2.5 w-2.5" aria-hidden />
                            Low
                          </span>
                        )}
                        {status === "borderline" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-status-watch/15 px-1.5 py-0.5 text-[10px] font-medium text-status-watch">
                            Limit
                          </span>
                        )}
                        {status === "in-range" && (
                          <span className="inline-block h-2 w-2 rounded-full bg-status-on" title="In range" aria-label="In range" />
                        )}
                        {hasChecks && (
                          <button
                            type="button"
                            onClick={() => setOpenInfo(prev => ({ ...prev, [checkKey]: !prev[checkKey] }))}
                            aria-label="Check note"
                            className="text-status-watch hover:text-foreground transition-colors"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 2: value + unit on left, reference range on right — one clean line */}
                    <div className="flex items-center justify-between gap-2 pl-5">
                      <div className="flex items-center gap-1 min-w-0">
                        {r.qualifier && (
                          <span className="text-xs font-medium text-muted-foreground shrink-0">
                            {r.qualifier}
                          </span>
                        )}
                        <Input
                          type="number"
                          step="any"
                          aria-label={`${r.marker} value`}
                          value={r.value}
                          onChange={e => editRow(i, { value: Number(e.target.value) })}
                          className="h-7 w-[4.5rem] px-1.5 text-xs font-medium tabular-nums text-foreground"
                        />
                        <Input
                          aria-label={`${r.marker} unit`}
                          placeholder="unit"
                          value={r.unit}
                          onChange={e => editRow(i, { unit: e.target.value })}
                          className="h-7 w-[4.5rem] px-1.5 text-xs text-muted-foreground"
                        />
                      </div>
                      <div className="flex items-center gap-1 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        <span className="text-[10px]">Ref</span>
                        <Input
                          type="number"
                          step="any"
                          aria-label="Reference min"
                          placeholder="min"
                          value={r.referenceMin ?? ""}
                          onChange={e => editRange(i, { referenceMin: bound(e.target.value) })}
                          className="h-7 w-12 px-1 text-center text-[11px] tabular-nums text-foreground"
                        />
                        <span aria-hidden>–</span>
                        <Input
                          type="number"
                          step="any"
                          aria-label="Reference max"
                          placeholder="max"
                          value={r.referenceMax ?? ""}
                          onChange={e => editRange(i, { referenceMax: bound(e.target.value) })}
                          className="h-7 w-12 px-1 text-center text-[11px] tabular-nums text-foreground"
                        />
                      </div>
                    </div>

                    {hasChecks && openInfo[checkKey] && (
                      <div className="pl-5 space-y-0.5">
                        {(r.checks ?? []).map(c => (
                          <p key={c.text} className="text-[11px] text-status-watch leading-snug">
                            {c.text}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {rows.length === 0 && (
              <p className="text-[11px] text-muted-foreground">No readable result rows were found on that page.</p>
            )}

            {qualitative.length > 0 && (
              <div className="rounded-lg border border-border/60 bg-card/40 px-2.5 py-2 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowQualitative(v => !v)}
                  className="flex w-full items-center justify-between text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  <span>
                    Non-numeric findings ({qualitative.length}) — not saved to numeric trends
                  </span>
                  {showQualitative ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showQualitative && (
                  <div className="space-y-1 pt-1 border-t border-border/40">
                    {qualitative.map((q, idx) => {
                      const noteworthy = q.value !== "Negative" && q.value !== "Normal"
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                          <span className="min-w-0 truncate text-foreground">
                            {q.marker}
                            {q.rawMarker && q.rawMarker.toLowerCase() !== q.marker.toLowerCase() && (
                              <span className="ml-1 text-[10px] text-muted-foreground">{q.rawMarker}</span>
                            )}
                          </span>
                          <span className={cn("shrink-0 font-medium", noteworthy ? "text-status-watch" : "text-muted-foreground")}>
                            {q.value}
                            {q.rawValue && q.rawValue.toLowerCase() !== q.value.toLowerCase() && (
                              <span className="ml-1 font-normal text-[10px] text-muted-foreground">({q.rawValue})</span>
                            )}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {parsed.unreadable.length > 0 && (
              <p className="text-[11px] text-status-watch">
                Couldn&apos;t read: {parsed.unreadable.join(", ")} — add those by hand, or retake the photo straighter.
              </p>
            )}
            {parsed.note && <p className="text-[11px] text-muted-foreground">{parsed.note}</p>}

            <div className="flex items-center justify-between gap-2 pt-1">
              {parsed.disclaimer ? (
                <button
                  type="button"
                  onClick={() => setShowDisclaimer(v => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>About this import</span>
                </button>
              ) : <span />}
              <Button size="sm" onClick={save} disabled={saving || chosenCount === 0 || !date}>
                {saving ? "Saving…" : `Save ${chosenCount} result${chosenCount === 1 ? "" : "s"}`}
              </Button>
            </div>
            {showDisclaimer && parsed.disclaimer && (
              <p className="text-[11px] text-muted-foreground leading-snug">{parsed.disclaimer}</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
