"use client"

import { useState, useEffect } from "react"
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, ReferenceLine, CartesianGrid,
  ComposedChart, Area, Cell,
} from "recharts"

// ── Theme-aware helpers ────────────────────────────────────────────────────────

function readCSSVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function isLight() {
  return document.documentElement.classList.contains("light")
}

function getGrid() {
  if (typeof document === "undefined") return "rgba(255,255,255,0.05)"
  return isLight() ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.05)"
}

function getAxisFill() {
  if (typeof document === "undefined") return "#9ca3af"
  return readCSSVar("--muted-foreground") || (isLight() ? "#6b7280" : "#9ca3af")
}

/** Resolves a CSS token to its current value and re-resolves on theme/style change. */
function useCssColor(name: string, fallback: string) {
  const [color, setColor] = useState(() => {
    if (typeof document === "undefined") return fallback
    return readCSSVar(name) || fallback
  })

  useEffect(() => {
    const update = () => setColor(readCSSVar(name) || fallback)
    update()
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-accent", "data-theme", "data-ui", "class"],
    })
    return () => obs.disconnect()
  }, [name, fallback])

  return color
}

function usePrimaryColor() {
  return useCssColor("--primary", "#6366f1")
}

function useIsCraftedDom() {
  const [crafted, setCrafted] = useState(() => {
    if (typeof document === "undefined") return false
    return document.documentElement.getAttribute("data-ui") === "crafted"
  })

  useEffect(() => {
    const update = () => setCrafted(document.documentElement.getAttribute("data-ui") === "crafted")
    update()
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ui"],
    })
    return () => obs.disconnect()
  }, [])

  return crafted
}

/** Dim a token without assuming it is a 6-digit hex. */
function fade(color: string, pct: number) {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`
}

// ── Tooltip ────────────────────────────────────────────────────────────────────

// recharts' own tooltip props are generic over the chart's data type and do
// not narrow usefully here; this is the slice of them this tooltip reads.
type TipEntry = { name?: string; value?: number | string; color?: string; fill?: string }
type TipProps = { active?: boolean; payload?: TipEntry[]; label?: string | number }

function Tip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null
  return (
    <div style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, padding: "6px 10px", fontSize: 11 }}>
      <p style={{ fontWeight: 600, marginBottom: 2 }}>{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color ?? p.fill }}>
          {p.name}: <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  )
}

// ── Data types ─────────────────────────────────────────────────────────────────

export interface ChartDay {
  date: string
  sleepH: number | null
  deepMin: number | null
  remMin: number | null
  lightMin: number | null
  awakeMin: number | null
  steps: number | null
  restingHR: number | null
  weight: number | null
  activeMin: number | null
  calories: number | null
  readiness: number | null
  hrv: number | null
  spo2: number | null
  distanceKm: number | null
  breathingRate: number | null
  activityScore: number | null
  stressHigh: number | null
  recoveryHigh: number | null
  sedentaryMin: number | null
  mood: number | null
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function todayLabel() {
  const d = new Date()
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

// ── Charts ─────────────────────────────────────────────────────────────────────

export function SleepChart({ data, goal = 7.5 }: { data: ChartDay[]; goal?: number }) {
  const crafted = useIsCraftedDom()
  const primary = useCssColor(crafted ? "--crafted-sleep" : "--domain-sleep", crafted ? "#5E7194" : "#818cf8")
  const off = useCssColor("--status-off", crafted ? "#B85A4A" : "#f87171")
  const track = useCssColor("--crafted-track", "#DFD0BD")
  const primaryDim = crafted ? track : primary + "55"
  const primaryMid = crafted ? fade(primary, 70) : primary + "99"
  const primaryFaint = crafted ? fade(primary, 40) : primary + "44"
  const d = [...data].reverse()
  const hasStages = d.some(r => r.deepMin != null || r.remMin != null)
  const axis = { fill: getAxisFill(), fontSize: 10 }
  const today = todayLabel()
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs text-muted-foreground font-medium mb-2">Duration (hours) — dashed = {goal}h goal</p>
        <ResponsiveContainer width="100%" height={130}>
          <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={getGrid()} />
            <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
            <YAxis tick={axis} axisLine={false} tickLine={false} unit="h" domain={[0, 10]} width={28} />
            <Tooltip content={<Tip />} />
            <ReferenceLine y={goal} stroke={primary} strokeDasharray="4 2" strokeOpacity={0.6} />
            <ReferenceLine x={today} stroke={primary} strokeOpacity={0.35} strokeWidth={1} />
            <Bar dataKey="sleepH" name="Sleep" radius={[3, 3, 0, 0]}>
              {d.map((row, i) => (
                <Cell key={i} fill={row.sleepH != null && row.sleepH >= goal ? primary : primaryDim} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {hasStages && (
        <div>
          <p className="text-xs text-muted-foreground font-medium mb-2">Sleep stages (minutes)</p>
          <ResponsiveContainer width="100%" height={110}>
            <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={getGrid()} />
              <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={axis} axisLine={false} tickLine={false} width={28} />
              <Tooltip content={<Tip />} />
              <Bar dataKey="deepMin" name="Deep" stackId="s" fill={primary} radius={0} />
              <Bar dataKey="remMin" name="REM" stackId="s" fill={primaryMid} radius={0} />
              <Bar dataKey="lightMin" name="Light" stackId="s" fill={primaryFaint} radius={0} />
              <Bar dataKey="awakeMin" name="Awake" stackId="s" fill={off} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

export function StepsChart({ data, goal = 8000 }: { data: ChartDay[]; goal?: number }) {
  const crafted = useIsCraftedDom()
  const primary = usePrimaryColor()
  const move = useCssColor(crafted ? "--primary" : "--domain-move", crafted ? "#C96A4A" : "#a3e635")
  const track = useCssColor("--crafted-track", "#DFD0BD")
  const d = [...data].reverse().filter(r => r.steps != null)
  if (!d.length) return null
  const axis = { fill: getAxisFill(), fontSize: 10 }
  const today = todayLabel()
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Steps — dashed = {goal.toLocaleString()} goal</p>
      <ResponsiveContainer width="100%" height={130}>
        <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} width={32} tickFormatter={v => v >= 1000 ? `${v / 1000}k` : String(v)} />
          <Tooltip content={<Tip />} />
          <ReferenceLine y={goal} stroke={move} strokeDasharray="4 2" strokeOpacity={0.6} />
          <ReferenceLine x={today} stroke={primary} strokeOpacity={0.35} strokeWidth={1} />
          <Bar dataKey="steps" name="Steps" radius={[3, 3, 0, 0]}>
            {d.map((row, i) => (
              <Cell key={i} fill={row.steps != null && row.steps >= goal ? move : crafted ? track : move + "55"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ActivityChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const move = useCssColor(crafted ? "--primary" : "--domain-move", crafted ? "#C96A4A" : "#a3e635")
  const fuel = useCssColor("--domain-fuel", crafted ? "#3D7A8C" : "#22d3ee")
  const d = [...data].reverse().filter(r => r.activeMin != null || r.calories != null)
  if (!d.length) return null
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Active minutes & calories burned</p>
      <ResponsiveContainer width="100%" height={130}>
        <ComposedChart data={d} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis yAxisId="min" tick={axis} axisLine={false} tickLine={false} />
          <YAxis yAxisId="cal" orientation="right" tick={axis} axisLine={false} tickLine={false} />
          <Tooltip content={<Tip />} />
          <Bar yAxisId="min" dataKey="activeMin" name="Active min" fill={move} fillOpacity={0.8} barSize={10} radius={[3, 3, 0, 0]} />
          <Line yAxisId="cal" type="monotone" dataKey="calories" name="Calories" stroke={fuel} strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function HRChart({ data }: { data: ChartDay[] }) {
  const primary = usePrimaryColor()
  const heart = useCssColor("--domain-heart", "#fb7185")
  const d = [...data].reverse().filter(r => r.restingHR != null)
  if (!d.length) return null
  const vals = d.map(r => r.restingHR!).filter(Boolean)
  // Floored and ceiled, here and in every chart below. Recharts derives its
  // ticks from the domain it is handed, and 78.1 is 78.10000000000001 in
  // binary floating point — which is how the weight axis came to print
  // "77.60000000000001", clipped by its own width to "0000001".
  const min = Math.floor(Math.min(...vals) - 5)
  const max = Math.ceil(Math.max(...vals) + 5)
  const axis = { fill: getAxisFill(), fontSize: 10 }
  const today = todayLabel()
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Resting heart rate (bpm)</p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[min, max]} width={32} />
          <Tooltip content={<Tip />} />
          <ReferenceLine x={today} stroke={primary} strokeOpacity={0.35} strokeWidth={1} />
          <Line type="monotone" dataKey="restingHR" name="HR" stroke={heart} strokeWidth={2} dot={{ r: 2, fill: heart }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function WeightChart({ data }: { data: ChartDay[] }) {
  const life = useCssColor("--domain-life", "#8d8da8")
  const d = [...data].reverse().filter(r => r.weight != null)
  if (!d.length) return null
  const vals = d.map(r => r.weight!).filter(Boolean)
  const min = Math.floor(Math.min(...vals) - 1)
  const max = Math.ceil(Math.max(...vals) + 1)
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Weight (kg)</p>
      <ResponsiveContainer width="100%" height={130}>
        <ComposedChart data={d} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="wGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={life} stopOpacity={0.25} />
              <stop offset="95%" stopColor={life} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[min, max]} width={32} />
          <Tooltip content={<Tip />} />
          <Area type="monotone" dataKey="weight" name="Weight" fill="url(#wGrad)" stroke={life} strokeWidth={2} dot={{ r: 2, fill: life }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ReadinessChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const primary = usePrimaryColor()
  const on = useCssColor(crafted ? "--crafted-good" : "--status-on", crafted ? "#4D8B31" : "#34d399")
  const off = useCssColor("--status-off", crafted ? "#B85A4A" : "#f87171")
  const d = [...data].reverse().filter(r => r.readiness != null)
  if (!d.length) return null
  const axis = { fill: getAxisFill(), fontSize: 10 }
  const today = todayLabel()
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Readiness score (0–100)</p>
      <ResponsiveContainer width="100%" height={130}>
        <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[0, 100]} width={28} />
          <Tooltip content={<Tip />} />
          <ReferenceLine y={70} stroke={on} strokeDasharray="4 2" strokeOpacity={0.5} />
          <ReferenceLine x={today} stroke={primary} strokeOpacity={0.35} strokeWidth={1} />
          <Bar dataKey="readiness" name="Readiness" radius={[3, 3, 0, 0]}>
            {d.map((row, i) => (
              <Cell key={i} fill={
                row.readiness != null && row.readiness >= 85 ? on :
                row.readiness != null && row.readiness >= 70 ? (crafted ? fade(on, 70) : on + "88") :
                crafted ? fade(off, 70) : off + "88"
              } />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function HRVChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const accent = usePrimaryColor()
  const recovery = useCssColor("--crafted-good", "#4D8B31")
  const primary = crafted ? recovery : accent
  const d = [...data].reverse().filter(r => r.hrv != null)
  if (!d.length) return null
  const vals = d.map(r => r.hrv!).filter(Boolean)
  const min = Math.max(0, Math.floor(Math.min(...vals) - 5))
  const max = Math.ceil(Math.max(...vals) + 5)
  const axis = { fill: getAxisFill(), fontSize: 10 }
  const today = todayLabel()
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">HRV — heart rate variability (ms)</p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[min, max]} width={32} />
          <Tooltip content={<Tip />} />
          <ReferenceLine x={today} stroke={primary} strokeOpacity={0.35} strokeWidth={1} />
          <Line type="monotone" dataKey="hrv" name="HRV (ms)" stroke={primary} strokeWidth={2} dot={{ r: 2, fill: primary }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function SpO2Chart({ data }: { data: ChartDay[] }) {
  const heart = useCssColor("--domain-heart", "#fb7185")
  const d = [...data].reverse().filter(r => r.spo2 != null)
  if (!d.length) return null
  const vals = d.map(r => r.spo2!).filter(Boolean)
  const min = Math.max(90, Math.floor(Math.min(...vals) - 1))
  const max = Math.min(100, Math.ceil(Math.max(...vals) + 0.5))
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Blood oxygen SpO₂ (%)</p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[min, max]} width={36} tickFormatter={v => `${v}%`} />
          <Tooltip content={<Tip />} />
          <ReferenceLine y={95} stroke={heart} strokeDasharray="4 2" strokeOpacity={0.5} />
          <Line type="monotone" dataKey="spo2" name="SpO₂" stroke={heart} strokeWidth={2} dot={{ r: 2, fill: heart }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ActivityScoreChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const move = useCssColor(crafted ? "--primary" : "--domain-move", crafted ? "#C96A4A" : "#a3e635")
  const off = useCssColor("--status-off", crafted ? "#B85A4A" : "#f87171")
  const d = [...data].reverse().filter(r => r.activityScore != null)
  if (!d.length) return null
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Activity score (0–100)</p>
      <ResponsiveContainer width="100%" height={130}>
        <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[0, 100]} width={28} />
          <Tooltip content={<Tip />} />
          <ReferenceLine y={70} stroke={move} strokeDasharray="4 2" strokeOpacity={0.5} />
          <Bar dataKey="activityScore" name="Activity score" radius={[3, 3, 0, 0]}>
            {d.map((row, i) => (
              <Cell key={i} fill={
                row.activityScore != null && row.activityScore >= 85 ? move :
                row.activityScore != null && row.activityScore >= 70 ? (crafted ? fade(move, 70) : move + "88") :
                crafted ? fade(off, 70) : off + "88"
              } />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function StressRecoveryChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const off = useCssColor("--status-off", crafted ? "#B85A4A" : "#f87171")
  const on = useCssColor(crafted ? "--crafted-good" : "--status-on", crafted ? "#4D8B31" : "#34d399")
  const d = [...data].reverse().filter(r => r.stressHigh != null || r.recoveryHigh != null)
  if (!d.length) return null
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Stress vs recovery (minutes)</p>
      <ResponsiveContainer width="100%" height={130}>
        <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} width={28} />
          <Tooltip content={<Tip />} />
          <Bar dataKey="stressHigh" name="High stress" fill={off} fillOpacity={0.75} radius={[3, 3, 0, 0]} />
          <Bar dataKey="recoveryHigh" name="Recovery" fill={on} fillOpacity={0.75} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function MoodChart({ data }: { data: ChartDay[] }) {
  const crafted = useIsCraftedDom()
  const off = useCssColor("--status-off", crafted ? "#B85A4A" : "#f87171")
  const watch = useCssColor("--status-watch", crafted ? "#B8863A" : "#fbbf24")
  const on = useCssColor(crafted ? "--crafted-good" : "--status-on", crafted ? "#4D8B31" : "#34d399")
  const d = [...data].reverse().filter(r => r.mood != null)
  if (!d.length) return null
  const MOOD_LABELS: Record<number, string> = { 1: "Awful", 2: "Bad", 3: "OK", 4: "Good", 5: "Great" }
  const MOOD_COLORS: Record<number, string> = { 1: off, 2: off, 3: watch, 4: on, 5: on }
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Mood (1–5)</p>
      <ResponsiveContainer width="100%" height={130}>
        <BarChart data={d} barSize={10} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[0, 5]} width={36} tickFormatter={v => MOOD_LABELS[v as number] ?? ""} />
          <Tooltip content={<Tip />} formatter={v => [MOOD_LABELS[v as number] ?? String(v), "Mood"]} />
          <Bar dataKey="mood" name="Mood" radius={[3, 3, 0, 0]}>
            {d.map((row, i) => (
              <Cell key={i} fill={MOOD_COLORS[row.mood!] ?? on} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function BreathingRateChart({ data }: { data: ChartDay[] }) {
  const heart = useCssColor("--domain-heart", "#fb7185")
  const d = [...data].reverse().filter(r => r.breathingRate != null)
  if (!d.length) return null
  const vals = d.map(r => r.breathingRate!).filter(Boolean)
  const min = Math.max(0, Math.floor(Math.min(...vals) - 1))
  const max = Math.ceil(Math.max(...vals) + 1)
  const axis = { fill: getAxisFill(), fontSize: 10 }
  return (
    <div>
      <p className="text-xs text-muted-foreground font-medium mb-2">Breathing rate during sleep (breaths/min)</p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={getGrid()} />
          <XAxis dataKey="date" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={axis} axisLine={false} tickLine={false} domain={[min, max]} width={32} />
          <Tooltip content={<Tip />} />
          <Line type="monotone" dataKey="breathingRate" name="Breaths/min" stroke={heart} strokeWidth={2} dot={{ r: 2, fill: heart }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
