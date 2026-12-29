"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { ArrowDown, ArrowUp, Check, TrendingUp } from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { CategoryGlyph } from "@/components/insights/category-icons"

// "Is today unusual for me?" — the other half of the insights page. The
// correlation engine answers what generally affects what; this answers whether
// right now is off, measured against the user's own median rather than any
// population norm.

interface Anomaly {
  metric: string
  label: string
  emoji: string
  unit: string
  value: number
  baseline: number
  z: number
  direction: "above" | "below"
  concerning: boolean
  runLength: number
  date: string
  summary: string
}

interface AnomalyData {
  anomalies: Anomaly[]
  strain: { level: "none" | "minor" | "major"; headline: string; summary: string } | null
  days: number
  latestDate: string | null
  stale: boolean
  enoughHistory: boolean
}

const METRIC_CATEGORY: Record<string, string> = {
  sleepDuration: "sleep", sleepScore: "sleep", sleep: "sleep",
  hrv: "recovery", restingHR: "heart", readiness: "recovery", readinessScore: "recovery",
  steps: "fitness", mood: "tags",
}

function Row({ a }: { a: Anomaly }) {
  const Arrow = a.direction === "above" ? ArrowUp : ArrowDown
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className="mt-0.5 shrink-0">
        <CategoryGlyph category={METRIC_CATEGORY[a.metric] ?? "recovery"} emoji={a.emoji} className="h-4 w-4" emojiClassName="text-lg leading-none" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">{a.summary}</p>
        <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
          {a.metric === "illness"
            ? `${a.value} of ${a.baseline} signs`
            : <>usual {a.baseline}{a.unit} · now {a.value}{a.unit}</>}
          {a.runLength >= 3 && ` · ${a.runLength} days running`}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 text-xs font-medium tabular-nums inline-flex items-center gap-0.5 log-ink",
          a.concerning ? "text-amber-400 log-watch" : "text-emerald-400 log-good",
        )}
      >
        <span className="original-only">{a.direction === "above" ? "▲" : "▼"}</span>
        <Arrow className="crafted-only h-3 w-3" aria-hidden />
        {Math.abs(a.z).toFixed(1)}σ
      </span>
    </div>
  )
}

export function BaselineAlerts() {
  const [data, setData] = useState<AnomalyData | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/anomalies")
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled) setData(d) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Nothing to say yet, no data, or the ring hasn't synced — stay out of the
  // way rather than explaining an absence.
  if (!data || !data.enoughHistory || data.stale) return null

  const concerning = data.anomalies.filter(a => a.concerning)
  const reassuring = data.anomalies.filter(a => !a.concerning)

  if (data.anomalies.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="py-3">
          <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
            <CraftedGlyph icon={Check} emoji="✓" className="h-3.5 w-3.5" />
            Every tracked metric is within your normal range today.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className={cn(concerning.length > 0 && "border-amber-500/30")}>
      <CardContent className="py-3">
        <p className="text-sm font-semibold flex items-center gap-1.5">
          <CraftedGlyph icon={TrendingUp} emoji="📈" className="h-4 w-4" />
          Off your baseline
          <span className="text-[11px] font-normal text-muted-foreground">
            vs your own last {data.days} days
          </span>
        </p>
        {data.strain && data.strain.level !== "none" && (
          <p className="text-xs text-muted-foreground mt-1 leading-snug">
            <span className={cn("font-medium", data.strain.level === "major" ? "text-rose-400 log-off" : "text-amber-400 log-watch")}>{data.strain.headline}.</span>{" "}
            {data.strain.summary}
          </p>
        )}
        <div className="mt-1 divide-y divide-border/60">
          {[...concerning, ...reassuring].map(a => <Row key={a.metric} a={a} />)}
        </div>
      </CardContent>
    </Card>
  )
}
