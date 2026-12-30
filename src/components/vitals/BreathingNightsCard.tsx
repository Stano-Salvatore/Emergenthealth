import { Wind } from "lucide-react"
import { InfoNote } from "@/components/ui/info-note"
import { loadBreathing } from "@/lib/ringconn-cards-load"
import { breathingHeadline, reasonText } from "@/lib/breathing-nights"

const dayLabel = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })

/** Overnight breathing: rough nights against the user's own usual, last 30 nights. */
export async function BreathingNightsCard({ userId }: { userId: string }) {
  const s = await loadBreathing(userId).catch(() => null)
  if (!s || s.measured30 === 0) return null
  const rough = s.nights.filter(n => n.rough).reverse()

  return (
    <section className="rounded-2xl border border-border bg-card px-3.5 py-3" aria-label="Overnight breathing">
      <div className="flex items-center gap-1.5 pb-1.5 border-b border-border">
        <Wind className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Overnight breathing</span>
      </div>
      <p className="pt-2.5 text-sm text-foreground">{breathingHeadline(s)}</p>
      {(s.usualSpo2 != null || s.usualBreathing != null) && (
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          Your usual:{" "}
          {[
            s.usualSpo2 != null ? `blood oxygen ${s.usualSpo2.toFixed(1)}%` : null,
            s.usualBreathing != null ? `breathing ${s.usualBreathing.toFixed(1)} /min` : null,
          ].filter(Boolean).join(" · ")}
        </p>
      )}

      <div className="mt-3 flex items-end gap-[3px]" aria-hidden>
        {s.nights.map(n => (
          <span
            key={n.date}
            title={`${dayLabel(n.date)}${n.rough ? ": rough" : ""}`}
            className={`h-5 flex-1 rounded-[2px] ${n.rough ? "bg-status-watch" : "bg-[var(--crafted-track,var(--border))]"}`}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10.5px] text-muted-foreground">
        <span>{s.nights.length ? dayLabel(s.nights[0].date) : ""}</span>
        <span>Last 30 nights</span>
        <span>{s.nights.length ? dayLabel(s.nights[s.nights.length - 1].date) : ""}</span>
      </div>

      {rough.length > 0 && (
        <ul className="mt-2 divide-y divide-border/60">
          {rough.slice(0, 5).map(n => (
            <li key={n.date} className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
              <span className="text-muted-foreground shrink-0">{dayLabel(n.date)}</span>
              <span className="text-right text-foreground tabular-nums">
                {[
                  n.spo2 != null ? `${n.spo2.toFixed(1)}%` : null,
                  n.breathingRate != null ? `${n.breathingRate.toFixed(1)} /min` : null,
                ].filter(Boolean).join(" · ")}
                <span className="block text-muted-foreground">{reasonText(n.reasons)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2">
        <InfoNote label="How rough breathing nights are found">
          <p>A night counts as rough when its average blood oxygen is at least 2.5 points below your own usual (or under 92%), or your breathing rate is at least 1.5 breaths a minute faster than usual, or the ring saw clearly more breathing disturbances than usual. Your usual is the middle value of your earlier nights. Nights shorter than 3 hours are not judged, and nothing is flagged until there is about a week of readings.</p>
          <p>Rings store one average per night, so short dips within a night are not visible here. This is a pattern in your own data, not a diagnosis. If you snore or wake up tired, talk to a doctor.</p>
        </InfoNote>
      </div>
    </section>
  )
}
