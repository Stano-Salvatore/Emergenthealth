import type { ReactNode } from "react"
import { Activity, Footprints, Heart, Moon, Scale, Shield, TrendingDown, TrendingUp, Wind, Zap } from "lucide-react"

export type MetricDelta = { text: string; good: boolean | null; up: boolean } | null

export type MetricRow = {
  key: string
  icon: ReactNode
  label: string
  value: string
  hint?: string
  delta?: MetricDelta
}

function Delta({ delta }: { delta: MetricDelta }) {
  if (!delta) return null
  const tone = delta.good == null
    ? "text-muted-foreground"
    : delta.good
      ? "text-status-on"
      : "text-status-off"
  return (
    <span className={`inline-flex items-center justify-end gap-0.5 text-[11px] font-medium tabular-nums font-mono ${tone}`}>
      {delta.up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {delta.text}
    </span>
  )
}

function Group({
  title,
  rows,
}: {
  title: string
  rows: MetricRow[]
}) {
  const visible = rows
  if (visible.length === 0) return null
  return (
    <section className="rounded-2xl border border-border bg-card px-3.5 py-3">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground pb-2 border-b border-border">
        {title}
      </p>
      <ul>
        {visible.map((row, idx) => (
          <li
            key={row.key}
            className={`flex items-center gap-2.5 py-2.5 ${idx === visible.length - 1 ? "" : "border-b border-[var(--crafted-rule-soft,var(--border))]"}`}
          >
            <span className="text-muted-foreground shrink-0">{row.icon}</span>
            <span className="flex-1 min-w-0 text-[13px]">{row.label}</span>
            <span className="text-right">
              <span className="block text-[13px] font-medium tabular-nums font-mono text-foreground">{row.value}</span>
              {row.hint && <span className="block text-[11px] text-muted-foreground tabular-nums">{row.hint}</span>}
            </span>
            <span className="w-[4.5rem] text-right shrink-0">
              <Delta delta={row.delta ?? null} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CraftedHealthMetrics({
  sleep,
  recovery,
  activity,
}: {
  sleep: MetricRow[]
  recovery: MetricRow[]
  activity: MetricRow[]
}) {
  return (
    <div className="crafted-only space-y-3">
      <Group title="Sleep" rows={sleep} />
      <Group title="Recovery" rows={recovery} />
      <Group title="Activity" rows={activity} />
    </div>
  )
}

export const craftedMetricIcons = {
  sleep: <Moon className="h-4 w-4" />,
  heart: <Heart className="h-4 w-4" />,
  hrv: <Activity className="h-4 w-4" />,
  spo2: <Wind className="h-4 w-4" />,
  readiness: <Shield className="h-4 w-4" />,
  weight: <Scale className="h-4 w-4" />,
  steps: <Footprints className="h-4 w-4" />,
  active: <Zap className="h-4 w-4" />,
}
