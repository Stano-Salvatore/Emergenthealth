// Shared trust-first ranking and same-cause merging for Patterns.
//
// Used by the Patterns page, contextual page cards, daily watch alerts,
// Emergy chat, daily brief, weekly review, doctor's report and MCP so every
// surface ranks and groups findings the exact same way.

export interface RelatedEffect {
  id: string
  label: string
  finding: string
  delta: number
  tier?: string
  pValue?: number
  qValue?: number
}

export interface RankableInsight {
  id?: string
  category?: string
  emoji?: string
  title?: string
  finding?: string
  delta?: number
  tier?: string
  pValue?: number
  qValue?: number
  effectSize?: number
  weekendDriven?: boolean
  confident?: boolean
  highGroupN?: number
  lowGroupN?: number
  coverage?: string
  confounded?: string
  relatedEffects?: RelatedEffect[]
  mergedIds?: string[]
}

const TIER_ORDER: Record<string, number> = {
  strong: 0,
  suggestive: 1,
  noise: 2,
}

function tierRank(tier: string | undefined): number {
  return tier && tier in TIER_ORDER ? TIER_ORDER[tier] : 3
}

/**
 * Practical effect size: Cohen's d when computed by the engine, or a damped
 * fallback from delta for older cached payloads so huge percentages on tiny
 * baselines never dominate.
 */
function practicalEffect(ins: RankableInsight): number {
  if (typeof ins.effectSize === "number" && Number.isFinite(ins.effectSize)) {
    return Math.abs(ins.effectSize)
  }
  const d = Math.abs(Number(ins.delta ?? 0))
  return Math.min(d / 25, 2)
}

/**
 * Trust-first ranking:
 * 1. Rating tier (Solid > Suggestive > Could be chance)
 * 2. Lower BH-adjusted q-value (falling back to p-value)
 * 3. Lower raw p-value
 * 4. Larger practical effect size (Cohen's d, not raw % difference)
 * 5. Non-weekend-driven preferred over weekend-driven
 * 6. Larger sample size
 */
export function comparePatterns(a: RankableInsight, b: RankableInsight): number {
  const ta = tierRank(a.tier)
  const tb = tierRank(b.tier)
  if (ta !== tb) return ta - tb

  const qa = typeof a.qValue === "number" ? a.qValue : (typeof a.pValue === "number" ? a.pValue : 1)
  const qb = typeof b.qValue === "number" ? b.qValue : (typeof b.pValue === "number" ? b.pValue : 1)
  if (Math.abs(qa - qb) > 1e-6) return qa - qb

  const pa = typeof a.pValue === "number" ? a.pValue : 1
  const pb = typeof b.pValue === "number" ? b.pValue : 1
  if (Math.abs(pa - pb) > 1e-6) return pa - pb

  const ea = practicalEffect(a)
  const eb = practicalEffect(b)
  if (Math.abs(ea - eb) > 1e-4) return eb - ea

  const wa = a.weekendDriven ? 1 : 0
  const wb = b.weekendDriven ? 1 : 0
  if (wa !== wb) return wa - wb

  const na = (a.highGroupN ?? 0) + (a.lowGroupN ?? 0)
  const nb = (b.highGroupN ?? 0) + (b.lowGroupN ?? 0)
  return nb - na
}

export function rankPatterns<T extends RankableInsight>(insights: readonly T[]): T[] {
  return [...insights].sort(comparePatterns)
}

const SLEEP_PANEL_ASPECT_RE = /^sleep_panel_(.+)_(duration|latency|efficiency|deep|rem|restless)$/
const SLEEP_PANEL_GATE_RE = /^sleep_panel_(.+)$/
const BREATH_CAUSE_RE = /^breath_(.+)_(spo2|rate|rough)$/

/**
 * Group key for findings that share the exact same cause and closely related
 * outcomes (e.g. Late Bedtime -> sleep length / score / efficiency / restless).
 */
export function causeGroupKey(ins: RankableInsight): string | null {
  const id = ins.id
  if (!id) return null
  const aspectMatch = SLEEP_PANEL_ASPECT_RE.exec(id)
  if (aspectMatch) return `sleep_panel:${aspectMatch[1]}`
  const gateMatch = SLEEP_PANEL_GATE_RE.exec(id)
  if (gateMatch) return `sleep_panel:${gateMatch[1]}`
  if (id === "slept_away_sleep" || id === "slept_away_duration") return "slept_away:sleep"
  // Overnight breathing cards join the card for the same cause, so e.g.
  // "Alcohol & Breathing Rate" is listed under the Alcohol sleep card.
  const breath = BREATH_CAUSE_RE.exec(id)
  if (breath) {
    const cause = breath[1]
    if (cause === "alcohol" || cause === "caffeine" || cause === "late_caffeine" || cause === "bedtime") return `sleep_panel:${cause}`
    if (cause === "slept_away") return "slept_away:sleep"
    return `breath:${cause}`
  }
  return null
}

function outcomeLabel(ins: RankableInsight): string {
  const title = ins.title ?? ""
  const amp = title.lastIndexOf("&")
  if (amp >= 0 && amp < title.length - 1) {
    return title.slice(amp + 1).trim()
  }
  const arrow = title.lastIndexOf("→")
  if (arrow >= 0 && arrow < title.length - 1) {
    return title.slice(arrow + 1).trim()
  }
  return title || ins.id || "Effect"
}

export type MergedInsight<T extends RankableInsight> = T & {
  relatedEffects?: RelatedEffect[]
  mergedIds?: string[]
}

/**
 * Rank patterns trust-first and merge cards that share the same cause and
 * closely related outcomes into a single card listing the secondary effects.
 *
 * Non-noise cards only merge with non-noise cards so weak/noise results never
 * clutter a Solid or Suggestive card.
 */
export function rankAndMergePatterns<T extends RankableInsight>(
  insights: readonly T[],
): MergedInsight<T>[] {
  const ranked = rankPatterns(insights)
  const out: MergedInsight<T>[] = []
  const groupPrimary = new Map<string, MergedInsight<T>>()

  for (const ins of ranked) {
    const baseKey = causeGroupKey(ins)
    if (!baseKey) {
      out.push({ ...ins })
      continue
    }
    const bucket = ins.tier === "noise" ? "noise" : "shown"
    const key = `${bucket}:${baseKey}`
    const primary = groupPrimary.get(key)
    if (!primary) {
      const copy: MergedInsight<T> = {
        ...ins,
        mergedIds: ins.id ? [ins.id] : [],
      }
      groupPrimary.set(key, copy)
      out.push(copy)
    } else {
      if (ins.id) {
        primary.mergedIds = [...(primary.mergedIds ?? []), ins.id]
      }
      const effects = primary.relatedEffects ? [...primary.relatedEffects] : []
      effects.push({
        id: ins.id ?? "",
        label: outcomeLabel(ins),
        finding: ins.finding ?? ins.title ?? "",
        delta: Number(ins.delta ?? 0),
        tier: ins.tier,
        pValue: ins.pValue,
        qValue: ins.qValue,
      })
      primary.relatedEffects = effects
    }
  }

  return out
}
