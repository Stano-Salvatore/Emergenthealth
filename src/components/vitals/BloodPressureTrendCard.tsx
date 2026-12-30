"use client"

import { useEffect, useState } from "react"
import { HeartPulse } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { InfoNote } from "@/components/ui/info-note"

interface BpWindow { count: number; systolic: number | null; diastolic: number | null }
interface TrendData {
  trend: "rising" | "falling" | "stable" | "unknown"
  recent: BpWindow
  previous: BpWindow
  morning: BpWindow | null
  evening: BpWindow | null
  latest: { systolic: number; diastolic: number } | null
  sentence: string
}

const TREND_LABEL = { rising: "Rising", falling: "Falling", stable: "Stable", unknown: "Not enough readings" } as const

const pair = (w: BpWindow) =>
  w.systolic != null && w.diastolic != null ? `${Math.round(w.systolic)}/${Math.round(w.diastolic)}` : "—"
const countText = (n: number) => `${n} reading${n === 1 ? "" : "s"}`

/** Blood pressure trend, shown on the Body page above the blood pressure log. */
export function BloodPressureTrendCard({ reloadToken = 0 }: { reloadToken?: number }) {
  const [r, setR] = useState<TrendData | null>(null)
  useEffect(() => {
    let active = true
    fetch("/api/blood-pressure/trend")
      .then(res => (res.ok ? res.json() : null))
      .then(d => { if (active) setR(d) })
      .catch(() => {})
    return () => { active = false }
  }, [reloadToken])

  if (!r || (r.recent.count === 0 && r.previous.count === 0)) return null

  return (
    <Card>
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <HeartPulse className="h-3.5 w-3.5" aria-hidden />
            Blood pressure trend
          </span>
          <span className="text-xs font-semibold text-foreground">{TREND_LABEL[r.trend]}</span>
        </div>
        <p className="text-sm text-foreground">{r.sentence}</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[11px] text-muted-foreground">Last 14 days</p>
            <p className="text-base font-semibold tabular-nums text-foreground">{pair(r.recent)}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">{countText(r.recent.count)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">30 days before</p>
            <p className="text-base font-semibold tabular-nums text-foreground">{pair(r.previous)}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">{countText(r.previous.count)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Latest</p>
            <p className="text-base font-semibold tabular-nums text-foreground">{r.latest ? `${r.latest.systolic}/${r.latest.diastolic}` : "—"}</p>
          </div>
        </div>
        {r.morning && r.evening && (
          <p className="text-xs text-muted-foreground tabular-nums">
            Morning readings typically {pair(r.morning)} ({r.morning.count}) · evening readings typically {pair(r.evening)} ({r.evening.count})
          </p>
        )}
        <InfoNote label="How the blood pressure trend is worked out">
          <p>Each figure is the middle reading (median) of its period, so one unusual reading does not move it. The trend compares the last 14 days with the 30 days before, and needs at least 3 readings in each. It counts as rising or falling when the upper number moves by 5 mmHg or more, or the lower number by 3 mmHg or more.</p>
          <p>This describes your own readings over time; it is not a diagnosis. For what readings mean for you, and the thresholds in medical guidelines, ask a doctor.</p>
        </InfoNote>
      </CardContent>
    </Card>
  )
}
