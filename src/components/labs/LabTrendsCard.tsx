"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { ChevronDown, TrendingUp, TrendingDown, Minus, Microscope, Info } from "lucide-react"

// What moved between draws, and what was going on in between.
//
// The wording is deliberately co-occurrence, never cause: one person with no
// control group can't establish that a supplement moved a marker, and the
// honest version of that sentence is the useful one anyway — it's what you
// take to the appointment.

interface Habit {
  name: string
  daysTaken: number
  coverage: number
  cadenceLabel: string
  newSince: boolean
}

interface Behaviour {
  key: string
  label: string
  changePct: number
  direction: "up" | "down"
  phrase: string
}

interface Trend {
  marker: string
  unit: string
  latest: { value: number; date: string }
  previous: { value: number; date: string } | null
  status: "in-range" | "below" | "above" | "unknown"
  changePct: number | null
  direction: "up" | "down" | "flat" | null
  significant: boolean | null
  rcvPct: number | null
  crossed: "into range" | "out of range" | null
  intervalDays: number | null
  taken: Habit[]
  behaviours: Behaviour[]
  summary: string
  converted: { from: string; to: string; previousAs: number } | null
  unitMismatch: boolean
}

const STATUS_STYLE: Record<Trend["status"], string> = {
  "above": "text-status-off",
  "below": "text-status-watch",
  "in-range": "text-status-on",
  "unknown": "text-muted-foreground",
}

function DirectionIcon({ d }: { d: Trend["direction"] }) {
  if (d === "up") return <TrendingUp className="h-3.5 w-3.5" />
  if (d === "down") return <TrendingDown className="h-3.5 w-3.5" />
  if (d === "flat") return <Minus className="h-3.5 w-3.5" />
  return null
}

export function LabTrendsCard() {
  const [data, setData] = useState<{ trends: Trend[]; notable: Trend[] } | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [showInfo, setShowInfo] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/labs/trends")
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d && !d.error) setData(d) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!data || data.trends.length === 0) return null

  const shown = showAll ? data.trends : (data.notable.length > 0 ? data.notable : data.trends.slice(0, 3))
  const hidden = data.trends.length - shown.length

  return (
    <Card className="border-border bg-card">
      <CardContent className="pt-3 pb-3 space-y-2.5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <Microscope className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              What changed since last time
            </p>
            <button
              type="button"
              onClick={() => setShowInfo(v => !v)}
              aria-label="About blood work comparisons"
              aria-expanded={showInfo}
              className="text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {data.notable.length > 0 && !showAll
              ? `${data.notable.length} marker${data.notable.length === 1 ? "" : "s"} outside the range your report printed, or newly crossed it`
              : `${data.trends.length} marker${data.trends.length === 1 ? "" : "s"} on file`}
          </p>
        </div>

        <div className="space-y-1.5">
          {shown.map(t => (
            <div key={t.marker} className="rounded-lg border border-border/60 bg-card/60 px-2.5 py-2">
              <div className="flex items-start gap-2">
                <span className={cn("mt-0.5 shrink-0", STATUS_STYLE[t.status])}>
                  <DirectionIcon d={t.direction} />
                </span>
                <p className="text-[11px] leading-snug flex-1">{t.summary}</p>
              </div>
              {(t.taken.length > 0 || (t.behaviours ?? []).length > 0) && (
                <div className="mt-1.5 ml-5 flex flex-wrap gap-1">
                  {t.taken.map(h => (
                    <span
                      key={h.name}
                      className={cn(
                        "rounded-md border px-1.5 py-0.5 text-[10px]",
                        h.newSince
                          ? "border-primary/40 bg-primary/10 text-foreground"
                          : "border-border bg-secondary/40 text-muted-foreground",
                      )}
                    >
                      {h.newSince && "new · "}{h.name} · {h.cadenceLabel}
                    </span>
                  ))}
                  {/* What daily life was doing over the same window. The full
                      phrase is in the tooltip; the chip is the headline. */}
                  {(t.behaviours ?? []).map(b => (
                    <span
                      key={b.key}
                      title={`${b.label} ${b.phrase}`}
                      className="rounded-md border border-border bg-secondary/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {b.label} {b.direction === "up" ? "↑" : "↓"}{Math.abs(b.changePct)}%
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {hidden > 0 && (
          <button
            onClick={() => setShowAll(true)}
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className="h-3 w-3" /> Show the other {hidden}
          </button>
        )}

        {showInfo && (
          <p className="text-[11px] text-muted-foreground leading-snug rounded-lg border border-border/60 bg-secondary/20 px-2.5 py-2">
            Two facts side by side, not a cause: one person without a control group can&apos;t show
            that a supplement moved a marker. Reference ranges are the ones printed on your own
            reports. Whether a change counts is judged against how much that marker naturally
            varies between draws — a published population estimate, not yours. Take anything here
            to the doctor who ordered the test.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
