"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { Star, Sparkles, FlaskConical, Ruler, Search, X, ChevronDown, ChevronRight } from "lucide-react"
import { InfoNote } from "@/components/ui/info-note"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { CategoryGlyph } from "@/components/insights/category-icons"
import { rankAndMergePatterns, type RelatedEffect } from "@/lib/pattern-ranking"
import { useInsightsPrefs } from "@/components/dashboard/insightsControls"
import { WatchedPatterns } from "@/components/dashboard/WatchedPatterns"
import { DriftCard } from "@/components/dashboard/DriftCard"
import PlaceCorrelations from "@/components/location/PlaceCorrelations"
import { BaselineAlerts } from "@/components/dashboard/BaselineAlerts"
import { DailyScoreCard } from "@/components/dashboard/DailyScoreCard"
import { experimentSuggestion } from "@/lib/experiment-suggest"
import { weaknessReason } from "@/lib/insight-weakness"
import { noPatternsYet, PERIOD_DAYS } from "@/lib/pattern-rules"
import { DeltaPill, GroupChips, TierBadge } from "@/components/insights/InsightParts"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { rememberPatternTitles } from "@/lib/pattern-label"

// ─── Types ────────────────────────────────────────────────────────────────────

type Category = "sleep" | "stress" | "habits" | "caffeine" | "recovery" | "screen" | "tags" | "calendar" | "food" | "supplements" | "interactions" | "symptoms" | "fitness" | "music" | "money" | "focus" | "fasting" | "custom" | "places" | "work" | "heart" | "week" | "consistency" | "streaks" | "absence" | "body"

interface InsightResult {
  id: string
  category: Category
  emoji: string
  title: string
  finding: string
  delta: number
  highGroupLabel: string
  lowGroupLabel: string
  highGroupAvg: number
  lowGroupAvg: number
  highGroupN: number
  lowGroupN: number
  confident: boolean
  pValue?: number
  tier?: "strong" | "suggestive" | "noise"
  qValue?: number
  effectSize?: number
  relatedEffects?: RelatedEffect[]
  mergedIds?: string[]
  weekendDriven?: boolean
  weekdayDelta?: number
  coverage?: string
  confounded?: string
}

interface CorrelationsData {
  insights: InsightResult[]
  dataRange: { days: number }
  computedAt?: string
  cached?: boolean
}

// ─── Category metadata ────────────────────────────────────────────────────────

const CATEGORY_META: Record<Category, { label: string; emoji: string; color: string }> = {
  sleep:       { label: "Sleep",    emoji: "🌙", color: "text-indigo-400" },
  recovery:    { label: "Recovery", emoji: "❤️", color: "text-rose-400" },
  heart:       { label: "Blood Pressure", emoji: "🩺", color: "text-red-400" },
  week:        { label: "Weekend Rhythm", emoji: "📆", color: "text-amber-400" },
  places:      { label: "Places & Travel", emoji: "🧳", color: "text-sky-400" },
  work:        { label: "Work", emoji: "💼", color: "text-slate-400" },
  stress:      { label: "Stress",   emoji: "😤", color: "text-orange-400" },
  food:        { label: "Food & Hydration", emoji: "🍽️", color: "text-orange-400" },
  supplements: { label: "Supplements", emoji: "💊", color: "text-violet-400" },
  interactions:{ label: "Combinations", emoji: "🔀", color: "text-fuchsia-400" },
  symptoms:    { label: "Symptoms", emoji: "🩹", color: "text-red-400" },
  fitness:     { label: "Workouts", emoji: "🏃", color: "text-emerald-400" },
  fasting:     { label: "Fasting",  emoji: "⏳", color: "text-yellow-400" },
  habits:      { label: "Habits",   emoji: "✅", color: "text-green-400" },
  custom:      { label: "Your trackers", emoji: "📐", color: "text-lime-400" },
  focus:       { label: "Focus",    emoji: "🎯", color: "text-red-400" },
  caffeine:    { label: "Caffeine", emoji: "☕", color: "text-amber-400" },
  screen:      { label: "Screen Time", emoji: "📱", color: "text-cyan-400" },
  music:       { label: "Music",    emoji: "🎵", color: "text-pink-400" },
  money:       { label: "Money",    emoji: "💸", color: "text-teal-400" },
  calendar:    { label: "Calendar", emoji: "🗓️", color: "text-blue-400" },
  tags:        { label: "Tags",     emoji: "🏷️", color: "text-primary" },
  consistency: { label: "Regularity", emoji: "🎚️", color: "text-teal-300" },
  streaks:     { label: "Streaks",  emoji: "🔁", color: "text-purple-400" },
  absence:     { label: "Missing lately", emoji: "🕳️", color: "text-slate-400" },
  body:        { label: "Body Measurements", emoji: "⚖️", color: "text-orange-300" },
}

const CATEGORY_ORDER: Category[] = ["absence", "sleep", "consistency", "streaks", "recovery", "heart", "body", "stress", "food", "symptoms", "supplements", "interactions", "fitness", "places", "week", "fasting", "habits", "custom", "focus", "caffeine", "screen", "work", "music", "money", "calendar", "tags"]

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function InsightSkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      {[1, 2, 3].map(i => (
        <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-5 w-5 rounded bg-secondary" />
            <div className="h-4 w-40 rounded bg-secondary" />
            <div className="ml-auto h-5 w-14 rounded-full bg-secondary" />
          </div>
          <div className="h-4 w-full rounded bg-secondary" />
          <div className="h-4 w-3/4 rounded bg-secondary" />
          <div className="flex gap-2">
            <div className="h-8 flex-1 rounded-lg bg-secondary" />
            <div className="h-8 flex-1 rounded-lg bg-secondary" />
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Insight Card ─────────────────────────────────────────────────────────────

function InsightCard({ insight }: { insight: InsightResult }) {
  // The Watched card on this page says "tap the ⭐ on any pattern", and until
  // now the only star was on the dashboard widget — this page had none.
  const { pinned, togglePin } = useInsightsPrefs()
  const isPinned = pinned.has(insight.id) || (insight.mergedIds?.some(id => pinned.has(id)) ?? false)
  // An association the user can act on gets a way to test it properly.
  const suggestion = experimentSuggestion(insight)
  // A weak card says WHY it's weak: a group too thin to test (keep logging)
  // is a different story from a gap that's simply within chance (if it's
  // real, it's small) — and only one of them is an instruction.
  const weakness = weaknessReason(insight)
  return (
    <Card className="border-border bg-card">
      <CardContent className="p-4 space-y-3">
        {/* Header */}
        <div className="flex items-start gap-2 flex-wrap">
          <span className="shrink-0 pt-0.5" aria-label={insight.category}>
            <CategoryGlyph category={insight.category} emoji={insight.emoji} className="h-4 w-4" emojiClassName="text-lg leading-none" />
          </span>
          <span className="font-semibold text-sm flex-1 min-w-0 leading-snug pt-0.5">{insight.title}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => togglePin(insight.id)}
              className={cn("transition-colors", isPinned ? "text-amber-400" : "text-muted-foreground/30 hover:text-muted-foreground/70")}
              title={isPinned ? "Stop watching this pattern" : "Watch this pattern — get told when it changes"}
              aria-pressed={isPinned}
              aria-label={isPinned ? "Unwatch pattern" : "Watch pattern"}
            >
              <Star className={cn("h-3.5 w-3.5", isPinned && "fill-current")} />
            </button>
            <DeltaPill delta={insight.delta} />
            <TierBadge tier={insight.tier} confident={insight.confident} />
            {insight.weekendDriven && (
              // Not just suspicion — say how much survives without weekends,
              // so "the weekend did most of this" is a number, not a vibe.
              <Badge variant="secondary" className="text-[10px] font-semibold px-1.5 text-sky-400">
                Weekend pattern?
                {insight.weekdayDelta != null &&
                  ` · weekdays only ${insight.weekdayDelta >= 0 ? "+" : ""}${insight.weekdayDelta.toFixed(1)}%`}
              </Badge>
            )}
          </div>
        </div>

        {/* Finding text */}
        <p className="text-sm text-muted-foreground leading-relaxed">{insight.finding}</p>
        {insight.relatedEffects && insight.relatedEffects.length > 0 && (
          <div className="rounded-lg border border-border/60 bg-secondary/30 px-3 py-2 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Also affects</p>
            {insight.relatedEffects.map(eff => (
              <div key={eff.id} className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-foreground/90 font-medium">{eff.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-foreground/80">
                  {eff.delta > 0 ? "+" : ""}{eff.delta.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        )}
        {(weakness || insight.confounded || insight.coverage) && (
          <InfoNote label="Why this card reads this way">
            {weakness && <p>{weakness}</p>}
            {insight.confounded && (
              // Not a weakness in the data and not a verdict on the effect — a
              // statement that the two sides differ in something else too. The
              // card still shows its number; the reader gets to discount it.
              <p>{insight.confounded}</p>
            )}
            {insight.coverage && (
              // Not a weakness in the effect — a limit on what the diary can
              // answer. Shown on every tier, because a solid card built on
              // thirty-two logged days out of ninety is still a card about
              // thirty-two days.
              <p>{insight.coverage}</p>
            )}
          </InfoNote>
        )}
        {suggestion && (
          <Link
            href={`/dashboard/experiments?${new URLSearchParams({ name: suggestion.name, action: suggestion.action, outcome: suggestion.outcome })}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary underline underline-offset-2"
          >
            <CraftedGlyph icon={FlaskConical} emoji="🧪" className="h-3.5 w-3.5" /> Run this as an experiment
          </Link>
        )}

        <GroupChips
          high={{ label: insight.highGroupLabel, avg: insight.highGroupAvg, n: insight.highGroupN }}
          low={{ label: insight.lowGroupLabel, avg: insight.lowGroupAvg, n: insight.lowGroupN }}
        />
      </CardContent>
    </Card>
  )
}

// ─── Empty state ─────────────────────────────────────────────────────────────

// Why there is nothing to show, in days — the same sentence the dashboard
// panel uses, built from the engine's own bars (lib/pattern-rules), so the
// page never asks for more logging where more logging can't help.
function EmptyState({ days, windowDays }: { days: number | null; windowDays: number }) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-16 text-center">
        <div className="mb-3 leading-none select-none">
          <CraftedGlyph icon={Sparkles} emoji="✨" className="h-10 w-10" emojiClassName="text-5xl" />
        </div>
        <h3 className="text-base font-semibold text-foreground">No patterns yet</h3>
        <p className="mt-2 text-sm text-muted-foreground max-w-xs">{noPatternsYet(days, windowDays)}</p>
      </CardContent>
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────


const PERIODS = [
  { key: "week", label: "7 days" },
  { key: "month", label: "30 days" },
  { key: "overall", label: "90 days" },
  // A quarter cannot see a season. Imported history goes back years, so the
  // question a year of data exists for — "am I worse in winter" — is finally
  // askable. It is the slowest to compute and deliberately not the default.
  { key: "year", label: "1 year" },
] as const
type Period = (typeof PERIODS)[number]["key"]

export default function InsightsPage() {
  // The result is stored together with the period it belongs to, so "loading"
  // is derived rather than a second piece of state the effect has to set
  // synchronously (which cascades a render before the fetch even starts).
  const [entry, setEntry] = useState<{ period: Period; data: CorrelationsData } | null>(null)
  const [recomputing, setRecomputing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The engine has always supported three windows; nothing ever offered them.
  const [period, setPeriod] = useState<Period>("overall")
  // Weak patterns are hidden by default. The engine already tiers them with a
  // permutation test and false-discovery control, but listing a "Could be
  // chance" card between two solid ones lets a five-day fluke read as a
  // finding — "your morning mood averages 3 vs 3" is not news. They stay one
  // tap away rather than being deleted, because "nothing found" and "nothing
  // survived the filter" are different answers and the user deserves both.
  const [showWeak, setShowWeak] = useState(false)
  const [query, setQuery] = useState("")
  const [collapsed, setCollapsed] = useState<Partial<Record<Category, boolean>>>({})

  const load = useCallback((p: Period, refresh = false) => {
    return fetch(`/api/insights/correlations?period=${p}${refresh ? "&refresh=1" : ""}`)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<CorrelationsData>
      })
      .then(d => { rememberPatternTitles(d.insights ?? []); setEntry({ period: p, data: d }); setError(null) })
      .catch(e => setError(String(e)))
  }, [])

  useEffect(() => {
    let cancelled = false
    load(period).then(() => { if (cancelled) return })
    return () => { cancelled = true }
  }, [load, period])

  const data = entry?.period === period ? entry.data : null
  const loading = data == null && error == null

  const allInsights = rankAndMergePatterns(data?.insights ?? [])
  const weakCount = allInsights.filter(i => i.tier === "noise").length
  const visible = showWeak ? allInsights : allInsights.filter(i => i.tier !== "noise")
  const needle = query.trim().toLowerCase()
  const searched = needle
    ? visible.filter(i => {
        const hay = [
          i.title, i.finding, i.category, CATEGORY_META[i.category]?.label,
          i.highGroupLabel, i.lowGroupLabel, i.coverage, i.confounded,
        ].filter(Boolean).join(" ").toLowerCase()
        return hay.includes(needle)
      })
    : visible

  // Group insights by category (preserving sort order within each group)
  const grouped: Partial<Record<Category, InsightResult[]>> = {}
  for (const insight of searched) {
    if (!grouped[insight.category]) grouped[insight.category] = []
    grouped[insight.category]!.push(insight)
  }

  const hasAnyInsights = searched.length > 0

  return (
    <div className="space-y-6">
      <CraftedHeader />
      {/* ── Header ── */}
      <div>
        <div className="original-only">
        <h1 className="text-2xl font-bold">Insights</h1>
        </div>
        <p className="text-muted-foreground text-sm mt-0.5">
          {/* `dataRange.days` is how much data EXISTS, not the window that was
              asked for. Printing it alone put "your last 30 days of data"
              directly under a highlighted "90 days" button, which reads as a
              contradiction. When the two differ, say both. */}
          {data
            ? data.dataRange.days < PERIOD_DAYS[period]
              ? `${data.dataRange.days} days of data so far, in a ${PERIOD_DAYS[period]}-day window`
              : `Patterns found in your last ${data.dataRange.days} days of data`
            : "Patterns found in your last 90 days"}
        </p>

        <div className="flex items-center justify-between gap-2 mt-3 flex-wrap">
          <div className="flex rounded-lg border border-border overflow-hidden">
            {PERIODS.map(p => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={cn(
                  "px-3 py-1.5 text-xs transition-colors",
                  period === p.key
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {data?.computedAt && (
              <span className="text-[10px] text-muted-foreground/60">
                {/* A run from yesterday is served while today's is computed, so the day has to show. */}
                computed {new Date(data.computedAt).toDateString() === new Date().toDateString()
                  ? new Date(data.computedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
                  : new Date(data.computedAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
              </span>
            )}
            {weakCount > 0 && (
              <button
                onClick={() => setShowWeak(v => !v)}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                {showWeak ? `Hide ${weakCount} weaker patterns` : `Show ${weakCount} weaker patterns`}
              </button>
            )}
            <button
              onClick={() => { setRecomputing(true); load(period, true).finally(() => setRecomputing(false)) }}
              disabled={recomputing || loading}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
            >
              {recomputing ? "Recomputing…" : "Recompute"}
            </button>
          </div>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          type="text"
          inputMode="search"
          autoComplete="off"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search patterns — coffee, sleep, HRV…"
          aria-label="Search patterns"
          className="h-9 w-full rounded-xl border border-border bg-card pl-9 pr-9 text-sm outline-none focus:ring-1 focus:ring-primary/40"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* ── Today vs your own baseline ── */}
      <DailyScoreCard />
      <BaselineAlerts />

      {/* ── What moved over the last month, and the question it raises ── */}
      <DriftCard />

      {/* ── Watched (pinned) patterns ── */}
      <WatchedPatterns />

      {/* ── Content ── */}
      {loading ? (
        <InsightSkeleton />
      ) : error ? (
        <Card className="border-dashed border-red-500/30">
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <p className="text-sm text-muted-foreground">Failed to load insights. Please try refreshing.</p>
          </CardContent>
        </Card>
      ) : needle && visible.length > 0 && searched.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-10 text-center gap-2">
            <p className="text-sm text-muted-foreground">
              No patterns match “{query.trim()}”.
            </p>
            <button type="button" onClick={() => setQuery("")} className="text-xs text-primary hover:underline">
              Clear search
            </button>
          </CardContent>
        </Card>
      ) : !hasAnyInsights ? (
        weakCount > 0 ? (
          // Not the same as having no data: patterns were found, none of them
          // beat their own null distribution. Saying so is more useful — and
          // more honest — than an empty page implying nothing happened.
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-10 text-center gap-2">
              <p className="text-sm text-muted-foreground">
                Nothing solid this period. {weakCount} pattern{weakCount === 1 ? "" : "s"} turned up
                that could just as easily be chance.
              </p>
              <button onClick={() => setShowWeak(true)} className="text-xs text-primary hover:underline">
                Show them anyway
              </button>
            </CardContent>
          </Card>
        ) : (
          <EmptyState days={data?.dataRange.days ?? null} windowDays={PERIOD_DAYS[period]} />
        )
      ) : (
        <div className="space-y-8">
          {CATEGORY_ORDER.map(category => {
            const categoryInsights = grouped[category]
            if (!categoryInsights || categoryInsights.length === 0) return null
            const meta = CATEGORY_META[category]
            const open = needle ? true : !collapsed[category]
            const Chevron = open ? ChevronDown : ChevronRight

            return (
              <section key={category}>
                <button
                  type="button"
                  onClick={() => setCollapsed(c => ({ ...c, [category]: !c[category] }))}
                  aria-expanded={open}
                  className="mb-3 flex w-full items-center gap-2 text-left"
                >
                  <span className={cn("text-sm font-semibold uppercase tracking-widest flex items-center gap-2 insight-cat flex-1", meta.color)}>
                    <CategoryGlyph category={category} emoji={meta.emoji} className="h-3.5 w-3.5" emojiClassName="text-sm" />
                    {meta.label}
                    <span className="text-[11px] font-normal normal-case tracking-normal text-muted-foreground tabular-nums">
                      {categoryInsights.length}
                    </span>
                  </span>
                  <Chevron className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                </button>
                {open && (
                  <div className="space-y-3">
                    {categoryInsights.map(insight => (
                      <InsightCard key={insight.id} insight={insight} />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
          {!grouped.custom?.length && (
            <p className="text-xs text-muted-foreground/50">
              <CraftedGlyph icon={Ruler} emoji="📐" className="inline h-3 w-3 align-[-1px]" /> Custom trackers join once one has ~10 logged days ·{" "}
              <Link href="/dashboard/custom" className="underline underline-offset-2 hover:text-muted-foreground">
                Trackers
              </Link>
            </p>
          )}
        </div>
      )}

      {/* ── By place — visit-night deltas per saved place, from the retired
          Place patterns page. Below the battery deliberately: these carry a
          simpler confidence label, and the footnote inside says so. ── */}
      <section className="original-only">
        <CardHeader className="px-0 pb-3 pt-0">
          <CardTitle className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2 text-sky-400 insight-cat">
            <CategoryGlyph category="places" emoji="📍" className="h-3.5 w-3.5" emojiClassName="text-sm" />
            By place
          </CardTitle>
        </CardHeader>
        <PlaceCorrelations />
      </section>
    </div>
  )
}
