"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Scale } from "lucide-react"
import { format, parseISO } from "date-fns"
import {
  ResponsiveContainer, ComposedChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip,
} from "recharts"
import { CHART_TOOLTIP_WRAPPER } from "@/components/ui/chart-tooltip"
import { cn } from "@/lib/utils"

export interface WeightEntry { date: string; weight: number }

const RANGES = [
  { label: "30d", days: 30 },
  { label: "60d", days: 60 },
  { label: "90d", days: 90 },
  { label: "180d", days: 180 },
]

function readCSSVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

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

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: number | string }) {
  if (!active || !payload?.length) return null
  const when = typeof label === "number" ? format(new Date(label), "d MMM yyyy") : String(label ?? "")
  return (
    <div className="chart-tooltip bg-card border border-border rounded-lg px-3 py-2 text-xs shadow-md text-foreground">
      <p className="font-medium mb-1">{when}</p>
      <p className="text-foreground tabular-nums">{payload[0].value.toFixed(1)} kg</p>
    </div>
  )
}

export function WeightOverTimeChart({
  entries,
  loading,
  range,
  onRange,
}: {
  entries: WeightEntry[]
  loading: boolean
  range: number
  onRange: (days: number) => void
}) {
  const [nowMs] = useState(() => Date.now())
  const showAll = range <= 0
  const cutoff = showAll ? "" : format(new Date(nowMs - range * 864e5), "yyyy-MM-dd")
  const visible = showAll ? entries : entries.filter(e => e.date >= cutoff)
  const cutoff180 = format(new Date(nowMs - 180 * 864e5), "yyyy-MM-dd")
  const hasOlderThanRange = entries.some(e => e.date < cutoff)
  const hasIn180 = entries.some(e => e.date >= cutoff180)
  const widenTo180 = !showAll && range < 180 && hasIn180
  const series = visible.map(e => ({ ts: parseISO(e.date).getTime(), weight: e.weight }))
  const spanDays = series.length > 1
    ? (series[series.length - 1].ts - series[0].ts) / 864e5
    : 0
  const tickFmt = spanDays > 120 ? "MMM yyyy" : "d MMM"
  const chartMin = visible.length ? Math.floor(Math.min(...visible.map(e => e.weight)) - 1) : 50
  const chartMax = visible.length ? Math.ceil(Math.max(...visible.map(e => e.weight)) + 1) : 100
  const chartStroke = useCssColor("--domain-life", "#8d8da8")
  const chartGrid = useCssColor("--border", "#201f32")
  const chartTick = useCssColor("--muted-foreground", "#7a7a96")

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2 pt-4 flex flex-row items-center justify-between">
        <CardTitle className="text-sm">Weight over time</CardTitle>
        <div className="flex gap-1">
          {RANGES.map(r => (
            <button key={r.days} type="button" onClick={() => onRange(r.days)}
              className={cn("px-2.5 py-1 rounded-md text-xs transition-colors",
                range === r.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-secondary")}>
              {r.label}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="h-48 flex flex-col justify-end gap-1 px-2 pb-2 animate-pulse">
            {[55, 70, 45, 80, 60, 90, 65, 75, 50, 85].map((h, i) => (
              <div key={i} className="flex-1 flex items-end">
                <div className="w-full rounded-sm bg-primary/20" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="h-48 flex flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
            <Scale className="h-8 w-8 opacity-30" aria-hidden />
            {entries.length === 0 ? (
              <>
                <p>No weight data yet.</p>
                <p className="text-xs opacity-60">Log a weigh-in below, or sync from your wearable or health app.</p>
              </>
            ) : (
              <>
                <p>No weigh-ins in the last {range} days</p>
                {hasOlderThanRange && (
                  <button
                    type="button"
                    onClick={() => onRange(widenTo180 ? 180 : 0)}
                    className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    {widenTo180 ? "Show 180d" : "Show all"}
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={series} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} accessibilityLayer={false}>
              <defs>
                <linearGradient id="weightGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={chartStroke} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={chartStroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={chartGrid} />
              <XAxis
                dataKey="ts" type="number" scale="time" domain={["dataMin", "dataMax"]}
                tick={{ fontSize: 10, fill: chartTick }} axisLine={false} tickLine={false}
                tickFormatter={t => { try { return format(new Date(t), tickFmt) } catch { return "" } }} />
              <YAxis tick={{ fontSize: 10, fill: chartTick }} axisLine={false} tickLine={false}
                domain={[chartMin, chartMax]} tickFormatter={v => Number(v).toFixed(1)} />
              <Tooltip content={<CustomTooltip />} wrapperStyle={CHART_TOOLTIP_WRAPPER} />
              <Area type="monotone" dataKey="weight" name="Weight"
                fill="url(#weightGrad)" stroke={chartStroke} strokeWidth={2}
                dot={{ r: 2.5, fill: chartStroke, strokeWidth: 0 }}
                activeDot={{ r: 4, fill: chartStroke }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  )
}
