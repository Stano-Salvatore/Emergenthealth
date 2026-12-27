import { vitalText } from "@/lib/vital-format"
import { baselineTickPos } from "@/lib/crafted-rings"
import type { Vital } from "@/lib/anomaly-scan"

const STATUS_COLOR = {
  good: "var(--crafted-good, var(--status-on))",
  watch: "var(--status-watch)",
  off: "var(--status-off)",
} as const

export function CraftedVitalsTable({
  title,
  status,
  statusTone = "good",
  vitals,
  staleNote,
}: {
  title: string
  status?: string
  statusTone?: "good" | "watch" | "off"
  vitals: Vital[]
  staleNote?: string
}) {
  const measured = vitals.filter(v => v.value != null)
  if (staleNote) {
    return (
      <div className="crafted-only">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground pb-2 border-b border-border">
          {title}
        </p>
        <p className="pt-3 text-sm text-muted-foreground">{staleNote}</p>
      </div>
    )
  }
  if (measured.length === 0) return null

  return (
    <div className="crafted-only">
      <div className="flex items-baseline justify-between pb-1.5 border-b border-border">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</span>
        {status && (
          <span className="text-[11.5px] font-semibold" style={{ color: STATUS_COLOR[statusTone] }}>
            {status}
          </span>
        )}
      </div>
      {measured.map((v, idx) => {
        const pos = baselineTickPos(v.value, v.baseline, v.z)
        return (
          <div
            key={v.key}
            className={`grid grid-cols-[1fr_44px_72px_52px] items-center gap-2 py-2 ${
              idx === measured.length - 1 ? "" : "border-b border-[var(--crafted-rule-soft,var(--border))]"
            }`}
          >
            <span className="text-[13px] leading-snug">{v.label}</span>
            <div className="relative h-0.5 w-10 bg-[var(--crafted-track,var(--border))]">
              <span
                className="absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  left: `${pos}%`,
                  background: v.flagged ? "var(--status-watch)" : "var(--crafted-good, var(--status-on))",
                }}
              />
            </div>
            <span className="text-right text-[13px] font-semibold tabular-nums">
              {vitalText(v.key, v.value!, v.unit)}
            </span>
            <span className="text-right text-[11.5px] text-muted-foreground tabular-nums">
              {vitalText(v.key, v.baseline, v.unit)}
            </span>
          </div>
        )
      })}
    </div>
  )
}
