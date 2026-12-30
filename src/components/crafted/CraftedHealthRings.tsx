import { CraftedRingArc, ringToneColor } from "@/components/crafted/CraftedRingArc"
import { craftedRings, ringColumns, type RingSource } from "@/lib/crafted-rings"

export function CraftedHealthRings({
  dateLabel,
  source,
  goals,
}: {
  dateLabel: string
  source: RingSource
  goals: { sleepH: number; steps: number }
}) {
  const rings = craftedRings(source, goals)
  if (rings.every(r => r.score == null && r.primary === "—")) return null
  return (
    <div className="crafted-only rounded-2xl border border-border bg-card px-2.5 py-3">
      <div className="mb-2 flex items-center justify-between px-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{dateLabel}</span>
        <span className="text-[11px] text-muted-foreground tabular-nums">Latest synced</span>
      </div>
      <div className={`grid ${ringColumns(rings.length)} gap-1`}>
        {rings.map(ring => (
          <div key={ring.key} className="px-1 py-1 text-center">
            <CraftedRingArc score={ring.score} color={ringToneColor(ring.tone)} />
            <p className="mt-1 text-xs font-medium text-muted-foreground">{ring.label}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">{ring.primary}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
