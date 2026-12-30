"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, Sparkles } from "lucide-react"
import { CategoryGlyph } from "@/components/insights/category-icons"
import { DeltaPill, TierBadge, type Tier } from "@/components/insights/InsightParts"
import { rankAndMergePatterns, type MergedInsight, type RankableInsight } from "@/lib/pattern-ranking"

interface ApiInsight extends RankableInsight {
  id: string
  category: string
  emoji: string
  title: string
  finding: string
  delta: number
  tier?: Tier
  confident?: boolean
}

// Module-level memo so navigating or mounting two sections doesn't re-fetch.
let cachedPromise: Promise<MergedInsight<ApiInsight>[]> | null = null
let cachedAt = 0
const CLIENT_TTL_MS = 60_000

function loadMergedOverall(): Promise<MergedInsight<ApiInsight>[]> {
  const now = Date.now()
  if (cachedPromise && now - cachedAt < CLIENT_TTL_MS) return cachedPromise
  cachedAt = now
  cachedPromise = fetch("/api/insights/correlations?period=overall")
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      const list: ApiInsight[] = Array.isArray(data?.insights) ? data.insights : []
      return rankAndMergePatterns(list).filter(i => i.tier === "strong" || i.tier === "suggestive")
    })
    .catch(() => [])
  return cachedPromise
}

export function RelevantPatterns({
  categories,
  keywords,
  limit = 2,
  eyebrow = "Patterns",
  className = "",
}: {
  categories?: string[]
  keywords?: string[]
  limit?: number
  eyebrow?: string
  className?: string
}) {
  const [items, setItems] = useState<MergedInsight<ApiInsight>[]>([])
  const catKey = categories?.join(",") ?? ""
  const kwKey = keywords?.join(",") ?? ""

  useEffect(() => {
    const cats = catKey ? catKey.split(",") : null
    const kws = kwKey ? kwKey.split(",") : null
    let active = true
    loadMergedOverall().then(all => {
      if (!active) return
      const filtered = all.filter(ins => {
        if (!cats && !kws) return true
        if (cats && cats.includes(ins.category)) return true
        if (kws && kws.length > 0) {
          const hay = `${ins.title} ${ins.finding}`.toLowerCase()
          if (kws.some(k => hay.includes(k.toLowerCase()))) return true
        }
        return false
      })
      setItems(filtered.slice(0, limit))
    })
    return () => { active = false }
  }, [catKey, kwKey, limit])

  if (items.length === 0) return null

  return (
    <section className={`rounded-2xl border border-border bg-card px-3.5 py-3 ${className}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {eyebrow}
          </span>
        </div>
        <Link
          href="/dashboard/insights"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          All patterns
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
      <div className="divide-y divide-border/60">
        {items.map(ins => (
          <Link
            key={ins.id}
            href="/dashboard/insights"
            className="block py-2 first:pt-0.5 last:pb-0.5 group"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <CategoryGlyph
                  category={ins.category}
                  emoji={ins.emoji}
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  emojiClassName="text-sm leading-none"
                />
                <span className="text-[13px] font-medium text-foreground truncate group-hover:underline">
                  {ins.title}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <DeltaPill delta={ins.delta} />
                <TierBadge tier={ins.tier} confident={ins.confident} />
              </div>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground line-clamp-2">
              {ins.finding}
            </p>
            {ins.relatedEffects && ins.relatedEffects.length > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground/80 tabular-nums">
                Also:{" "}
                {ins.relatedEffects
                  .map(e => `${e.label} (${e.delta > 0 ? "+" : ""}${e.delta.toFixed(1)}%)`)
                  .join(" · ")}
              </p>
            )}
          </Link>
        ))}
      </div>
    </section>
  )
}
