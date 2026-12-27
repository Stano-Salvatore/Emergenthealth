// A watched pattern is stored as an id. When the current windows have too
// little data to rebuild the card, the empty state still has to name what
// the user is watching — "this pattern" is not a name.

const SLEEP_CAUSE: Record<string, string> = {
  bedtime: "Late Bedtime",
  caffeine: "Caffeine",
  late_caffeine: "Late Caffeine",
  alcohol: "Alcohol",
}

const SLEEP_ASPECT: Record<string, string> = {
  duration: "Sleep length",
  latency: "Time to fall asleep",
  efficiency: "Sleep efficiency",
  deep: "Deep sleep",
  rem: "REM sleep",
  restless: "Restless periods",
}

/** Best-effort title from a correlation id, used when no cached card exists. */
export function patternLabelFromId(id: string): string {
  const aspect = id.match(/^sleep_panel_([a-z_]+?)_(duration|latency|efficiency|deep|rem|restless)$/)
  if (aspect) {
    const cause = SLEEP_CAUSE[aspect[1]] ?? titleCase(aspect[1])
    return `${cause} & ${SLEEP_ASPECT[aspect[2]]}`
  }
  const gate = id.match(/^sleep_panel_([a-z_]+)$/)
  if (gate) {
    const cause = SLEEP_CAUSE[gate[1]] ?? titleCase(gate[1])
    return `${cause} & Sleep`
  }
  return titleCase(id.replace(/_/g, " "))
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, c => c.toUpperCase())
}

export const PATTERN_TITLE_CACHE_KEY = "insights_pattern_titles"

export function readPatternTitleCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PATTERN_TITLE_CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object") return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export function rememberPatternTitles(items: { id: string; title?: string }[]): void {
  if (typeof window === "undefined" || items.length === 0) return
  try {
    const next = { ...readPatternTitleCache() }
    let changed = false
    for (const it of items) {
      if (!it.id || !it.title?.trim()) continue
      if (next[it.id] !== it.title) {
        next[it.id] = it.title
        changed = true
      }
    }
    if (changed) localStorage.setItem(PATTERN_TITLE_CACHE_KEY, JSON.stringify(next))
  } catch { /* private mode */ }
}

export function watchedPatternTitle(
  id: string,
  known?: string | null,
  cache?: Record<string, string>,
): string {
  if (known?.trim()) return known.trim()
  const cached = cache?.[id]
  if (cached?.trim()) return cached.trim()
  return patternLabelFromId(id)
}
