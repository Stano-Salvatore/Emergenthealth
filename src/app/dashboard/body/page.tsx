"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { Trash2, ChevronDown, ChevronUp, TrendingUp, TrendingDown, Ruler, HeartPulse, Activity } from "lucide-react"
import { WeightGoalCard } from "@/components/body/WeightGoalCard"
import { WeightOverTimeChart, type WeightEntry } from "@/components/body/WeightOverTimeChart"
import { BloodPressureTrendCard } from "@/components/vitals/BloodPressureTrendCard"
import { TableScroll } from "@/components/ui/table-scroll"
import { isWeightOnlyRow } from "@/lib/body-history"
import { healthyWeightRange } from "@/lib/targets"

// ─── Blood Pressure ────────────────────────────────────────────────────────────

interface BpReading {
  id: string
  systolic: number
  diastolic: number
  pulse: number | null
  loggedAt: string
  notes: string | null
}

function bpCategory(sys: number, dia: number): { label: string; tone: string; dot: string } {
  if (sys < 120 && dia < 80) return { label: "Normal", tone: "text-status-on", dot: "bg-status-on" }
  if ((sys >= 120 && sys <= 139) || (dia >= 80 && dia <= 89))
    return { label: "Elevated", tone: "text-status-watch", dot: "bg-status-watch" }
  return { label: "High", tone: "text-status-off", dot: "bg-status-off" }
}

function saveTone(msg: string) {
  return msg.includes("Error") || msg.includes("required") || msg.includes("Enter")
    ? "text-status-off"
    : "text-status-on"
}

function BloodPressureSection() {
  const [readings, setReadings] = useState<BpReading[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [form, setForm] = useState({ systolic: "", diastolic: "", pulse: "", notes: "" })

  const inputCls = "h-9 bg-secondary/50 border-border text-sm focus:ring-primary/50"

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/blood-pressure")
      const json = await res.json()
      setReadings(json.readings ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const sys = parseInt(form.systolic)
    const dia = parseInt(form.diastolic)
    if (!sys || !dia) { setSaveMsg("Systolic and diastolic are required"); return }
    setSaving(true)
    setSaveMsg(null)
    try {
      const res = await fetch("/api/blood-pressure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systolic: sys,
          diastolic: dia,
          pulse: form.pulse ? parseInt(form.pulse) : undefined,
          notes: form.notes.trim() || undefined,
        }),
      })
      if (res.ok) {
        setSaveMsg("Saved")
        setForm({ systolic: "", diastolic: "", pulse: "", notes: "" })
        await load()
      } else {
        setSaveMsg("Error saving")
      }
    } finally {
      setSaving(false)
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }

  async function handleDelete(id: string) {
    setDeleting(id)
    try {
      await fetch("/api/blood-pressure", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      })
      await load()
    } finally {
      setDeleting(null)
    }
  }

  function formatDate(iso: string) {
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    } catch {
      return iso
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <HeartPulse className="h-5 w-5 text-muted-foreground" aria-hidden />
          Blood pressure
        </h2>
        <p className="text-sm text-muted-foreground mt-0.5">Log and track your blood pressure readings</p>
      </div>

      {/* Log form */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm">Log reading</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Systolic (mmHg)</Label>
                <Input
                  type="number"
                  placeholder="e.g. 120"
                  value={form.systolic}
                  onChange={e => setForm(f => ({ ...f, systolic: e.target.value }))}
                  className={inputCls}
                  min={50} max={300}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Diastolic (mmHg)</Label>
                <Input
                  type="number"
                  placeholder="e.g. 80"
                  value={form.diastolic}
                  onChange={e => setForm(f => ({ ...f, diastolic: e.target.value }))}
                  className={inputCls}
                  min={30} max={200}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Pulse (bpm)</Label>
                <Input
                  type="number"
                  placeholder="e.g. 72"
                  value={form.pulse}
                  onChange={e => setForm(f => ({ ...f, pulse: e.target.value }))}
                  className={inputCls}
                  min={30} max={250}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Notes</Label>
                <Input
                  type="text"
                  placeholder="Optional"
                  value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            {/* Color-coding legend */}
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-foreground">
                <span className="inline-block w-2 h-2 rounded-full bg-status-on" />
                Normal (&lt;120/80)
              </span>
              <span className="flex items-center gap-1.5 text-foreground">
                <span className="inline-block w-2 h-2 rounded-full bg-status-watch" />
                Elevated (120–139 / 80–89)
              </span>
              <span className="flex items-center gap-1.5 text-foreground">
                <span className="inline-block w-2 h-2 rounded-full bg-status-off" />
                High (≥140/90)
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving} size="sm">
                {saving ? "Saving…" : "Log reading"}
              </Button>
              {saveMsg && (
                <span className={cn("text-xs", saveTone(saveMsg))}>
                  {saveMsg}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Readings table */}
      {!loading && readings.length > 0 && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm">Last {readings.length} reading{readings.length !== 1 ? "s" : ""}</CardTitle>
          </CardHeader>
          <CardContent>
            <TableScroll>
              <table className="w-max min-w-full text-xs">
                <thead>
                  <tr className="text-muted-foreground border-b border-border/40">
                    <th className="text-left py-2 pr-3 font-medium whitespace-nowrap">Date</th>
                    <th className="text-right py-2 px-2 font-medium whitespace-nowrap">BP (mmHg)</th>
                    <th className="text-right py-2 px-2 font-medium">Pulse</th>
                    <th className="text-left py-2 px-2 font-medium">Status</th>
                    <th className="text-left py-2 px-2 font-medium">Notes</th>
                    <th className="py-2 pl-2" />
                  </tr>
                </thead>
                <tbody>
                  {readings.map(r => {
                    const cat = bpCategory(r.systolic, r.diastolic)
                    return (
                      <tr key={r.id} className="border-b border-border/20 last:border-0 hover:bg-secondary/30 transition-colors">
                        <td className="py-2 pr-3 text-muted-foreground whitespace-nowrap">{formatDate(r.loggedAt)}</td>
                        <td className="text-right py-2 px-2 tabular-nums font-medium text-foreground">
                          {r.systolic}/{r.diastolic}
                        </td>
                        <td className="text-right py-2 px-2 tabular-nums">{r.pulse ?? "—"}</td>
                        <td className="py-2 px-2">
                          <span className={cn("inline-flex items-center gap-1.5 font-medium", cat.tone)}>
                            <span className={cn("inline-block w-2 h-2 rounded-full", cat.dot)} />
                            {cat.label}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-muted-foreground max-w-[120px] truncate">{r.notes ?? "—"}</td>
                        <td className="py-2 pl-2">
                          <button
                            onClick={() => handleDelete(r.id)}
                            disabled={deleting === r.id}
                            className="p-1 rounded text-muted-foreground hover:text-status-off hover:bg-status-off/10 transition-colors disabled:opacity-40"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
          </CardContent>
        </Card>
      )}

      {loading && (
        <Card>
          <CardContent className="py-6 animate-pulse">
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-4 rounded bg-border/60" />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {!loading && readings.length === 0 && (
        <Card>
          <CardContent className="py-8 flex flex-col items-center gap-2 text-muted-foreground">
            <HeartPulse className="h-8 w-8 opacity-40" aria-hidden />
            <p className="text-sm">No readings yet. Log your first reading above.</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ─── Body Measurements (dedicated log) ─────────────────────────────────────────

interface BmlReading {
  id: string
  loggedAt: string
  waistCm: number | null
  chestCm: number | null
  hipsCm: number | null
  neckCm: number | null
  bicepCm: number | null
  bodyFatPct: number | null
  notes: string | null
}

type BmlMetricKey = "waistCm" | "chestCm" | "hipsCm" | "neckCm" | "bicepCm" | "bodyFatPct"

const BML_METRICS: { key: BmlMetricKey; label: string; unit: string }[] = [
  { key: "waistCm",    label: "Waist",    unit: " cm" },
  { key: "chestCm",   label: "Chest",    unit: " cm" },
  { key: "hipsCm",    label: "Hips",     unit: " cm" },
  { key: "neckCm",    label: "Neck",     unit: " cm" },
  { key: "bicepCm",   label: "Bicep",    unit: " cm" },
  { key: "bodyFatPct",label: "Body fat", unit: "%"   },
]

function BmlTrend({ current, prev }: { current: number | null; prev: number | null }) {
  if (current === null || prev === null) return <span className="text-muted-foreground">—</span>
  const diff = current - prev
  if (Math.abs(diff) < 0.05) return <span className="text-xs text-muted-foreground">—</span>
  const up = diff > 0
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium tabular-nums", up ? "text-status-off" : "text-status-on")}>
      {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {Math.abs(diff).toFixed(1)}
    </span>
  )
}

function BodyMeasurementsSection({ reloadToken = 0 }: { reloadToken?: number }) {
  const [readings, setReadings] = useState<BmlReading[]>([])
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/body-measurements")
      const json = await res.json() as { measurements?: BmlReading[] }
      setReadings(json.measurements ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, reloadToken])

  async function handleDelete(id: string) {
    setDeleting(id)
    try {
      await fetch(`/api/body-measurements?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      await load()
    } finally {
      setDeleting(null)
    }
  }

  function formatDate(iso: string) {
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    } catch {
      return iso
    }
  }

  // Only show columns that have at least one non-null value in the last 10 readings
  const display10 = readings.slice(0, 10)
  const activeMetrics = BML_METRICS.filter(({ key }) => display10.some(r => r[key] !== null))

  const latest = readings[0]
  const chips = latest ? BML_METRICS.filter(({ key }) => latest[key] !== null) : []

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Measurement log</p>
        <p className="text-sm text-muted-foreground mt-0.5">Waist, chest, hips, neck, bicep and body fat from the log form above</p>
      </div>

      {/* Latest reading summary chips */}
      {!loading && latest && chips.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs text-muted-foreground mr-1">Latest ({formatDate(latest.loggedAt)}):</span>
          {chips.map(({ key, label, unit }) => (
            <span
              key={key}
              className="inline-flex items-center rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-xs font-medium tabular-nums"
            >
              {label}: {(latest[key] as number).toFixed(1)}{unit}
            </span>
          ))}
        </div>
      )}

      {/* History table */}
      {!loading && display10.length > 0 && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm">Last {display10.length} reading{display10.length !== 1 ? "s" : ""}</CardTitle>
          </CardHeader>
          <CardContent>
            <TableScroll>
              <table className="w-max min-w-full text-xs">
                <thead>
                  <tr className="text-muted-foreground border-b border-border/40">
                    <th className="text-left py-2 pr-3 font-medium whitespace-nowrap">Date</th>
                    {activeMetrics.map(({ key, label }) => (
                      <th key={key} className="text-right py-2 px-2 font-medium whitespace-nowrap">{label}</th>
                    ))}
                    <th className="py-2 pl-2" />
                  </tr>
                </thead>
                <tbody>
                  {display10.map((r, idx) => {
                    const prev = display10[idx + 1] ?? null
                    return (
                      <tr key={r.id} className="border-b border-border/20 last:border-0 hover:bg-secondary/30 transition-colors">
                        <td className="py-2 pr-3 text-muted-foreground whitespace-nowrap">{formatDate(r.loggedAt)}</td>
                        {activeMetrics.map(({ key, unit }) => {
                          const val = r[key]
                          const prevVal = prev ? prev[key] : null
                          return (
                            <td key={key} className="text-right py-2 px-2 tabular-nums">
                              {val !== null ? (
                                <span className="flex flex-col items-end gap-0.5">
                                  <span>{(val as number).toFixed(1)}{unit}</span>
                                  <BmlTrend current={val as number | null} prev={prevVal as number | null} />
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          )
                        })}
                        <td className="py-2 pl-2">
                          <button
                            onClick={() => handleDelete(r.id)}
                            disabled={deleting === r.id}
                            className="p-1 rounded text-muted-foreground hover:text-status-off hover:bg-status-off/10 transition-colors disabled:opacity-40"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
          </CardContent>
        </Card>
      )}

      {loading && (
        <Card>
          <CardContent className="py-6 animate-pulse">
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-4 rounded bg-border/60" />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {!loading && readings.length === 0 && (
        <Card>
          <CardContent className="py-8 flex flex-col items-center gap-2 text-muted-foreground">
            <Ruler className="h-8 w-8 opacity-40" />
            <p className="text-sm">No tape measurements yet. Log them with the form above.</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ─── Main body-page types ───────────────────────────────────────────────────────

interface Measurement {
  id: string
  date: string
  weightKg: number | null
  waistCm: number | null
  hipsCm: number | null
  chestCm: number | null
  neckCm: number | null
  bodyFatPct: number | null
  musclePct: number | null
  bmi: number | null
  notes: string | null
  source: string | null
}

interface ApiResponse {
  measurements: Measurement[]
  heightCm: number | null
  weightSeries?: WeightEntry[]
}

function bmiLabel(bmi: number): { label: string; tone: string; dot: string } {
  if (bmi < 18.5) return { label: "Underweight", tone: "text-status-watch", dot: "bg-status-watch" }
  if (bmi < 25) return { label: "Normal", tone: "text-status-on", dot: "bg-status-on" }
  if (bmi < 30) return { label: "Overweight", tone: "text-status-watch", dot: "bg-status-watch" }
  return { label: "Obese", tone: "text-status-off", dot: "bg-status-off" }
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-muted-foreground text-xs">—</span>
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * 100
    const y = 30 - ((v - min) / range) * 26
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(" ")
  return (
    <svg viewBox="0 0 100 30" className="w-20 h-8" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="text-primary" />
    </svg>
  )
}

function DeltaBadge({ current, prev, unit }: { current: number; prev: number | null; unit: string }) {
  if (prev === null) return null
  const diff = Math.round((current - prev) * 10) / 10
  if (Math.abs(diff) < 0.01) return <span className="text-xs text-muted-foreground">no change</span>
  const positive = diff > 0
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium tabular-nums", positive ? "text-status-off" : "text-status-on")}>
      {positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {Math.abs(diff)}{unit}
    </span>
  )
}

type MetricKey = "weightKg" | "waistCm" | "hipsCm" | "chestCm" | "neckCm" | "bodyFatPct" | "musclePct" | "bmi"

const METRICS: { key: MetricKey; label: string; unit: string }[] = [
  { key: "weightKg", label: "Weight", unit: " kg" },
  { key: "waistCm", label: "Waist", unit: " cm" },
  { key: "bodyFatPct", label: "Body fat", unit: "%" },
  { key: "musclePct", label: "Muscle", unit: "%" },
  { key: "hipsCm", label: "Hips", unit: " cm" },
  { key: "chestCm", label: "Chest", unit: " cm" },
  { key: "neckCm", label: "Neck", unit: " cm" },
  { key: "bmi", label: "BMI", unit: "" },
]

export default function BodyPage() {
  const [data, setData] = useState<ApiResponse>({ measurements: [], heightCm: null, weightSeries: [] })
  const [loading, setLoading] = useState(true)
  const [advanced, setAdvanced] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [heightInput, setHeightInput] = useState("")
  const [savingHeight, setSavingHeight] = useState(false)
  const [weightRange, setWeightRange] = useState(90)
  const [tapeReload, setTapeReload] = useState(0)
  const weightInputRef = useRef<HTMLInputElement>(null)

  function focusWeighIn() {
    const input = weightInputRef.current
    if (!input) return
    input.scrollIntoView({ behavior: "smooth", block: "center" })
    input.focus()
  }

  const _td = new Date()
  const today = [_td.getFullYear(), String(_td.getMonth()+1).padStart(2,"0"), String(_td.getDate()).padStart(2,"0")].join("-")
  const [form, setForm] = useState({
    date: today,
    weightKg: "",
    waistCm: "",
    hipsCm: "",
    chestCm: "",
    neckCm: "",
    bicepCm: "",
    bodyFatPct: "",
    musclePct: "",
    notes: "",
  })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/body")
      const json = await res.json() as ApiResponse
      setData({
        measurements: Array.isArray(json.measurements) ? json.measurements : [],
        heightCm: json.heightCm ?? null,
        weightSeries: Array.isArray(json.weightSeries) ? json.weightSeries : [],
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  function num(s: string) {
    const v = parseFloat(s)
    return isNaN(v) ? undefined : v
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const body: Record<string, unknown> = { date: form.date }
    const fields: (keyof typeof form)[] = ["weightKg", "waistCm", "hipsCm", "chestCm", "neckCm", "bodyFatPct", "musclePct"]
    for (const f of fields) {
      const v = num(form[f] as string)
      if (v !== undefined) body[f] = v
    }
    if (form.notes.trim()) body.notes = form.notes.trim()

    const tape: Record<string, number | string> = {}
    for (const key of ["waistCm", "chestCm", "hipsCm", "neckCm", "bicepCm", "bodyFatPct"] as const) {
      const v = num(form[key])
      if (v !== undefined) tape[key] = v
    }
    if (form.notes.trim()) tape.notes = form.notes.trim()

    const hasDaily = Object.keys(body).some(k => k !== "date" && k !== "notes")
    const hasTape = Object.keys(tape).some(k => k !== "notes")
    if (!hasDaily && !hasTape) {
      setSaveMsg("Enter at least one measurement")
      setTimeout(() => setSaveMsg(null), 2500)
      return
    }

    setSaving(true)
    setSaveMsg(null)
    try {
      const writes: Promise<Response>[] = []
      if (hasDaily || form.notes.trim()) {
        writes.push(fetch("/api/body", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }))
      }
      if (hasTape) {
        writes.push(fetch("/api/body-measurements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(tape),
        }))
      }
      const results = await Promise.all(writes)
      if (results.every(r => r.ok)) {
        setSaveMsg("Saved")
        setForm(f => ({ ...f, weightKg: "", waistCm: "", hipsCm: "", chestCm: "", neckCm: "", bicepCm: "", bodyFatPct: "", musclePct: "", notes: "" }))
        await load()
        setTapeReload(n => n + 1)
      } else {
        setSaveMsg("Error saving")
      }
    } finally {
      setSaving(false)
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }

  async function handleDelete(id: string) {
    if (isWeightOnlyRow(id)) return
    setDeleting(id)
    try {
      await fetch("/api/body", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
      await load()
    } finally {
      setDeleting(null)
    }
  }

  async function saveHeight() {
    const h = parseFloat(heightInput)
    if (!h || h < 50 || h > 300) return
    setSavingHeight(true)
    try {
      await fetch("/api/body/height", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ heightCm: h }),
      })
      await load()
      setHeightInput("")
    } finally {
      setSavingHeight(false)
    }
  }

  const { measurements, heightCm } = data
  const weightSeries = data.weightSeries ?? []
  const latestWeight = weightSeries.length ? weightSeries[weightSeries.length - 1].weight : (measurements.find(m => m.weightKg != null)?.weightKg ?? null)
  const healthy = healthyWeightRange(heightCm, latestWeight)

  function sparkValues(key: MetricKey) {
    return [...measurements].reverse().slice(-10).map(m => m[key]).filter((v): v is number => v !== null)
  }

  function latestAndPrev(key: MetricKey): [number | null, number | null] {
    const vals = measurements.filter(m => m[key] !== null)
    const latest = vals[0]?.[key] ?? null
    const prev = vals[1]?.[key] ?? null
    return [latest, prev]
  }

  const inputCls = "h-9 bg-secondary/50 border-border text-sm focus:ring-primary/50"

  return (
    <div className="space-y-6">
      <div>
        <h1 className="original-only text-2xl font-semibold flex items-center gap-2">
          <Ruler className="h-6 w-6 text-muted-foreground" aria-hidden />
          Body & trackers
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">Weight from connected devices and manual entry, plus measurements, blood pressure and custom metrics</p>
      </div>

      <WeightGoalCard />

      {healthy && latestWeight != null && (
        <div className={cn(
          "rounded-xl border px-4 py-3 text-sm",
          healthy.position === "inside"
            ? "border-status-on/25 bg-status-on/5 text-foreground"
            : "border-status-watch/25 bg-status-watch/10 text-foreground",
        )}>
          <p className="font-medium">
            Healthy range for {heightCm} cm: <span className="tabular-nums">{healthy.minKg}–{healthy.maxKg} kg</span>
          </p>
          <p className="text-xs mt-0.5 text-muted-foreground">
            {healthy.position === "inside"
              ? `You're inside it, at BMI ${healthy.bmi}.`
              : healthy.position === "under"
              ? `You're ${(healthy.minKg - latestWeight).toFixed(1)} kg below it, at BMI ${healthy.bmi}.`
              : `You're ${(latestWeight - healthy.maxKg).toFixed(1)} kg above it, at BMI ${healthy.bmi}.`}
          </p>
        </div>
      )}

      {/* Height setup prompt */}
      {!heightCm && (
        <Card className="border-status-watch/30 bg-status-watch/5">
          <CardContent className="pt-4 pb-4">
            <p className="text-sm font-medium mb-2">Set your height to enable BMI calculation</p>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="e.g. 175"
                value={heightInput}
                onChange={e => setHeightInput(e.target.value)}
                className={cn(inputCls, "w-28")}
                min={50}
                max={300}
              />
              <span className="text-sm text-muted-foreground">cm</span>
              <Button size="sm" onClick={saveHeight} disabled={savingHeight || !heightInput}>
                {savingHeight ? "Saving…" : "Save height"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <WeightOverTimeChart
        entries={weightSeries}
        loading={loading}
        range={weightRange}
        onRange={setWeightRange}
      />

      {/* Trend cards */}
      {measurements.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {METRICS.map(({ key, label, unit }) => {
            const [latest, prev] = latestAndPrev(key)
            if (latest === null) return null
            const sparkVals = sparkValues(key)
            const isBmi = key === "bmi"
            const bmiInfo = isBmi ? bmiLabel(latest) : null
            return (
              <Card key={key}>
                <CardContent className="pt-3 pb-3">
                  <p className="text-xs text-muted-foreground mb-1">{label}</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {latest.toFixed(1)}{unit}
                    </p>
                    {key === "weightKg" && (
                      <button
                        type="button"
                        onClick={focusWeighIn}
                        className="shrink-0 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
                      >
                        Log weigh-in
                      </button>
                    )}
                  </div>
                  {isBmi && bmiInfo && (
                    <p className={cn("inline-flex items-center gap-1.5 text-xs font-medium", bmiInfo.tone)}>
                      <span className={cn("inline-block w-2 h-2 rounded-full", bmiInfo.dot)} />
                      {bmiInfo.label}
                    </p>
                  )}
                  <div className="flex items-center justify-between mt-1.5">
                    <DeltaBadge current={latest} prev={prev} unit={unit} />
                    <Sparkline values={sparkVals} />
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Log entry form */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Log measurement</CardTitle>
            {heightCm && (
              <span className="text-xs text-muted-foreground tabular-nums">Height: {heightCm} cm</span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Basic fields */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="weight-kg">Weight (kg)</Label>
                <Input id="weight-kg" ref={weightInputRef} type="number" step="0.1" placeholder="e.g. 75.4" value={form.weightKg} onChange={e => setForm(f => ({ ...f, weightKg: e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Waist (cm)</Label>
                <Input type="number" step="0.1" placeholder="e.g. 82" value={form.waistCm} onChange={e => setForm(f => ({ ...f, waistCm: e.target.value }))} className={inputCls} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Body fat (%)</Label>
                <Input type="number" step="0.1" placeholder="e.g. 18.5" value={form.bodyFatPct} onChange={e => setForm(f => ({ ...f, bodyFatPct: e.target.value }))} className={inputCls} />
              </div>
            </div>

            {/* Advanced toggle */}
            <button
              type="button"
              onClick={() => setAdvanced(a => !a)}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {advanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {advanced ? "Hide" : "Show"} advanced fields
            </button>

            {advanced && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Hips (cm)</Label>
                  <Input type="number" step="0.1" placeholder="e.g. 95" value={form.hipsCm} onChange={e => setForm(f => ({ ...f, hipsCm: e.target.value }))} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Chest (cm)</Label>
                  <Input type="number" step="0.1" placeholder="e.g. 100" value={form.chestCm} onChange={e => setForm(f => ({ ...f, chestCm: e.target.value }))} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Neck (cm)</Label>
                  <Input type="number" step="0.1" placeholder="e.g. 38" value={form.neckCm} onChange={e => setForm(f => ({ ...f, neckCm: e.target.value }))} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Muscle (%)</Label>
                  <Input type="number" step="0.1" placeholder="e.g. 42" value={form.musclePct} onChange={e => setForm(f => ({ ...f, musclePct: e.target.value }))} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bicep (cm)</Label>
                  <Input type="number" step="0.1" placeholder="e.g. 32" value={form.bicepCm} onChange={e => setForm(f => ({ ...f, bicepCm: e.target.value }))} className={inputCls} />
                </div>
                <div className="space-y-1 col-span-2 sm:col-span-4">
                  <Label className="text-xs">Notes</Label>
                  <Input type="text" placeholder="Optional notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} className={inputCls} />
                </div>
              </div>
            )}

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving} size="sm">
                {saving ? "Saving…" : "Log entry"}
              </Button>
              {saveMsg && (
                <span className={cn("text-xs", saveTone(saveMsg))}>
                  {saveMsg}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* History table */}
      {measurements.length > 0 && (
        <Card className="min-w-0">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm">History</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-1.5 animate-pulse">
                <div className="flex gap-4 py-2 border-b border-border/40">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-3 rounded bg-border flex-1" />
                  ))}
                </div>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex gap-4 py-2 border-b border-border/40">
                    {Array.from({ length: 5 }).map((_, j) => (
                      <div key={j} className="h-3 rounded bg-border/60 flex-1" />
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <TableScroll>
                <table className="w-max min-w-full text-xs">
                  <thead>
                    <tr className="text-muted-foreground border-b border-border/40">
                      <th className="text-left py-2 pr-3 font-medium whitespace-nowrap">Date</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Weight</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Waist</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Hips</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Chest</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Neck</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Fat %</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">Muscle %</th>
                      <th className="text-right py-2 px-2 font-medium whitespace-nowrap">BMI</th>
                      <th className="py-2 pl-2 pr-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {measurements.slice(0, 20).map(m => {
                      const bmiInfo = m.bmi ? bmiLabel(m.bmi) : null
                      return (
                        <tr key={m.id} className="border-b border-border/20 last:border-0 hover:bg-secondary/30 transition-colors">
                          <td className="py-2 pr-3 text-muted-foreground whitespace-nowrap">{m.date}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.weightKg != null ? `${m.weightKg.toFixed(1)} kg` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.waistCm != null ? `${m.waistCm}` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.hipsCm != null ? `${m.hipsCm}` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.chestCm != null ? `${m.chestCm}` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.neckCm != null ? `${m.neckCm}` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.bodyFatPct != null ? `${m.bodyFatPct}%` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums whitespace-nowrap">{m.musclePct != null ? `${m.musclePct}%` : "—"}</td>
                          <td className="text-right py-2 px-2 tabular-nums font-medium text-foreground whitespace-nowrap">
                            {m.bmi != null ? (
                              <span className="inline-flex items-center justify-end gap-1.5">
                                {m.bmi.toFixed(1)}
                                {bmiInfo && <span className={cn("inline-block w-2 h-2 rounded-full", bmiInfo.dot)} title={bmiInfo.label} />}
                              </span>
                            ) : "—"}
                          </td>
                          <td className="py-2 pl-2 pr-3">
                            {!isWeightOnlyRow(m.id) && (
                              <button
                                onClick={() => handleDelete(m.id)}
                                disabled={deleting === m.id}
                                className="p-1 rounded text-muted-foreground hover:text-status-off hover:bg-status-off/10 transition-colors disabled:opacity-40"
                                aria-label="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </CardContent>
        </Card>
      )}

      {!loading && measurements.length === 0 && (
        <Card>
          <CardContent className="py-12 flex flex-col items-center gap-2 text-muted-foreground">
            <Ruler className="h-10 w-10 opacity-40" aria-hidden />
            <p className="text-sm">No measurements yet. Log your first entry above.</p>
          </CardContent>
        </Card>
      )}

      {/* Body Measurements section */}
      <div className="pt-2 border-t border-border/40">
        <BodyMeasurementsSection reloadToken={tapeReload} />
      </div>

      <hr className="border-border/40 my-6" />

      {/* Blood Pressure section */}
      <div className="pt-2 border-t border-border/40 space-y-4">
        <BloodPressureTrendCard />
        <BloodPressureSection />
      </div>

      <hr className="border-border/40 my-6" />

      {/* Custom Trackers */}
      <div className="pt-2 border-t border-border/40">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Activity className="h-4 w-4 text-muted-foreground" aria-hidden />
              Custom trackers
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">Log and chart any metric you define</p>
          </div>
          <a href="/dashboard/custom" className="text-xs text-primary/70 hover:text-primary transition-colors flex items-center gap-1">
            Open full view →
          </a>
        </div>
      </div>
    </div>
  )
}
