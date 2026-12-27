"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Star } from "lucide-react"
import { useInsightsPrefs } from "./insightsControls"
import {
  readPatternTitleCache, rememberPatternTitles, watchedPatternTitle,
} from "@/lib/pattern-label"

type CorrelationItem = { id: string; emoji: string; title?: string; finding: string; delta: number; confident?: boolean }

// The same words the page's own period selector uses — these read "Overall /
// 30d / 7d" while the selector eight inches up said "90 days / 30 days /
// 7 days", for the identical three windows.
const PERIODS: { key: "week" | "month" | "overall" | "year"; label: string }[] = [
  { key: "overall", label: "90 days" },
  { key: "month",   label: "30 days" },
  { key: "week",    label: "7 days" },
]
const YEAR_PERIOD = { key: "year" as const, label: "1 year" }

// All the correlations the user has pinned (⭐), gathered across every period
// into one place — so the pin-&-watch feature has a home. Pulls the widest
// window that still contains each pinned pattern for its current value.
export function WatchedPatterns() {
  const { pinned, togglePin } = useInsightsPrefs()
  const [byId, setById] = useState<Map<string, CorrelationItem & { periodLabel: string }>>(new Map())
  const [titles, setTitles] = useState<Record<string, string>>(() =>
    typeof window === "undefined" ? {} : readPatternTitleCache(),
  )
  const [loaded, setLoaded] = useState(false)

  // Three engine runs are not worth paying for a panel with nothing pinned.
  const hasPinned = pinned.size > 0
  useEffect(() => {
    if (!hasPinned) return
    let cancelled = false
    const ingest = (
      map: Map<string, CorrelationItem & { periodLabel: string }>,
      found: { id: string; title?: string }[],
      items: CorrelationItem[],
      periodLabel: string,
    ) => {
      rememberPatternTitles(items)
      for (const it of items) {
        if (it.title) found.push({ id: it.id, title: it.title })
        if (!map.has(it.id)) map.set(it.id, { ...it, periodLabel })
      }
    }
    Promise.allSettled(
      PERIODS.map(p => fetch(`/api/insights/correlations?period=${p.key}`).then(r => r.json())),
    ).then(async results => {
      if (cancelled) return
      const map = new Map<string, CorrelationItem & { periodLabel: string }>()
      const found: { id: string; title?: string }[] = []
      // Iterate widest → narrowest; first hit (widest window) wins per id.
      results.forEach((res, i) => {
        if (res.status !== "fulfilled") return
        ingest(map, found, res.value?.insights ?? [], PERIODS[i].label)
      })
      const missing = [...pinned].some(id => !map.has(id))
      if (missing) {
        const year = await fetch(`/api/insights/correlations?period=${YEAR_PERIOD.key}`).then(r => r.json()).catch(() => null)
        if (!cancelled && year) ingest(map, found, year.insights ?? [], YEAR_PERIOD.label)
      }
      if (cancelled) return
      setById(map)
      setTitles(prev => {
        const next = { ...prev, ...readPatternTitleCache() }
        for (const it of found) if (it.title) next[it.id] = it.title
        return next
      })
      setLoaded(true)
    })
    return () => { cancelled = true }
  }, [hasPinned, pinned])

  // Nothing pinned yet — show a gentle hint instead of an empty card.
  if (pinned.size === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="pt-4 pb-4">
          <p className="text-sm font-medium flex items-center gap-1.5">
            <Star className="h-4 w-4 text-amber-400" /> Watched patterns
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Tap the star on any pattern to watch it. You&apos;ll get a notification if a watched pattern
            changes direction, becomes solid, or moves a long way.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-amber-400/25 bg-amber-400/[0.03]">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-1.5">
          <Star className="h-4 w-4 text-amber-400 fill-current" /> Watched patterns
          <span className="text-xs text-muted-foreground font-normal">({pinned.size})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {!loaded && byId.size === 0 ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (
          [...pinned].map(id => {
            const item = byId.get(id)
            const title = watchedPatternTitle(id, item?.title, titles)
            return (
              <div key={id} className="flex items-start gap-2">
                <button
                  onClick={() => togglePin(id)}
                  className="shrink-0 mt-0.5 text-amber-400 hover:text-amber-300 transition-colors"
                  title="Stop watching"
                  aria-label={`Stop watching ${title}`}
                >
                  <Star className="h-3.5 w-3.5 fill-current" />
                </button>
                {item ? (
                  <>
                    <span className="text-sm shrink-0 leading-relaxed original-only">{item.emoji}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-foreground leading-snug">{title}</p>
                      <p className="text-xs text-muted-foreground leading-relaxed">{item.finding}</p>
                    </div>
                    <span className="text-[9px] text-muted-foreground/50 shrink-0 mt-1 uppercase tracking-wide">{item.periodLabel}</span>
                    <span className={`text-[10px] font-semibold shrink-0 tabular-nums mt-0.5 log-ink ${item.delta > 0 ? "text-green-400 log-good" : "text-red-400 log-off"}`}>
                      {item.delta > 0 ? "+" : ""}{item.delta.toFixed(0)}%
                    </span>
                  </>
                ) : (
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-foreground leading-snug">{title}</p>
                    <p className="text-xs text-muted-foreground/70 leading-relaxed">
                      {loaded ? "Not enough recent data right now" : "Loading…"}
                    </p>
                  </div>
                )}
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
