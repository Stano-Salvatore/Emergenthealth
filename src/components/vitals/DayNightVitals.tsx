import { HeartPulse } from "lucide-react"
import { loadDayNight } from "@/lib/ringconn-cards-load"

const dayLabel = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })

/** Day and night averages side by side. A metric without daytime readings shows only its night value. */
export async function DayNightVitals({ userId }: { userId: string }) {
  const r = await loadDayNight(userId).catch(() => null)
  if (!r || r.rows.length === 0) return null
  const hasDay = r.rows.some(x => x.day != null)
  const cols = hasDay ? "grid-cols-[1fr_64px_64px]" : "grid-cols-[1fr_64px]"

  return (
    <section className="mt-4" aria-label="Day and night">
      <div className={`grid ${cols} items-baseline gap-2 pb-1.5 border-b border-border`}>
        <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <HeartPulse className="h-3.5 w-3.5" aria-hidden />
          Day and night · {dayLabel(r.nightDate)}
        </span>
        {hasDay && <span className="text-right text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Day</span>}
        <span className="text-right text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Night</span>
      </div>
      {r.rows.map((x, i) => (
        <div key={x.key} className={`grid ${cols} items-center gap-2 py-2 ${i === r.rows.length - 1 ? "" : "border-b border-[var(--crafted-rule-soft,var(--border))]"}`}>
          <span className="text-[13px] leading-snug">{x.label}</span>
          {hasDay && (
            <span className="text-right text-[13px] font-semibold tabular-nums text-foreground">
              {x.day != null ? `${x.day}${x.unit}` : <span className="font-normal text-muted-foreground">—</span>}
            </span>
          )}
          <span className="text-right text-[13px] font-semibold tabular-nums text-foreground">
            {x.night != null ? `${x.night}${x.unit}` : <span className="font-normal text-muted-foreground">—</span>}
          </span>
        </div>
      ))}
    </section>
  )
}
