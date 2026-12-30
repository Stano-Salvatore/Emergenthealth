// Anomaly detection against the user's own baseline.
//
// The correlation engine answers "what generally affects what". This answers a
// different question: "is today unusual for me?" — the one a person actually
// wants pushed to their phone. A resting heart rate of 62 means nothing in the
// abstract; 62 when you have run 54 for a month means something.
//
// Median and MAD rather than mean and standard deviation, because physiological
// series are full of legitimate outliers (one terrible night, one hard workout)
// and a mean-based baseline lets those outliers widen the band until nothing
// ever looks unusual again. MAD ignores them.

export type Direction = "higher-is-worse" | "lower-is-worse"

export interface MetricSpec {
  key: string
  label: string
  unit: string
  direction: Direction
  emoji: string
  /** Ignore wobbles smaller than this in raw units — statistical significance isn't clinical relevance. */
  minAbsShift: number
}

export const TRACKED_METRICS: MetricSpec[] = [
  { key: "restingHR",      label: "Resting heart rate", unit: "bpm", direction: "higher-is-worse", emoji: "❤️", minAbsShift: 3 },
  { key: "hrv",            label: "HRV",                unit: "ms",  direction: "lower-is-worse",  emoji: "💓", minAbsShift: 5 },
  { key: "sleepScore",     label: "Sleep score",        unit: "",    direction: "lower-is-worse",  emoji: "🌙", minAbsShift: 6 },
  { key: "readinessScore", label: "Readiness",          unit: "",    direction: "lower-is-worse",  emoji: "🔋", minAbsShift: 6 },
  { key: "sleepDuration",  label: "Sleep duration",     unit: "h",   direction: "lower-is-worse",  emoji: "😴", minAbsShift: 0.8 },
  { key: "steps",          label: "Steps",              unit: "",    direction: "lower-is-worse",  emoji: "🚶", minAbsShift: 2000 },
  { key: "breathingRate",  label: "Breathing rate",     unit: "/min", direction: "higher-is-worse", emoji: "🫁", minAbsShift: 1 },
  // Stored on 91% of nights since the ring was connected and never watched.
  // Both move for reasons a person can act on — caffeine, a late drink, a
  // racing head — which is exactly what makes a shift worth surfacing. The
  // floors are set from real spread: latency swings 6 to 56 minutes in a
  // normal week, so a 10-minute shift is the least that means anything, and
  // efficiency lives in a tight 85-95 band where 4 points is a real move.
  { key: "sleepLatency",   label: "Time to fall asleep", unit: "min", direction: "higher-is-worse", emoji: "⏳", minAbsShift: 10 },
  { key: "sleepEfficiency", label: "Sleep efficiency",   unit: "%",   direction: "lower-is-worse",  emoji: "⚡", minAbsShift: 4 },
  { key: "skinTemp",       label: "Skin temperature",   unit: "°C",  direction: "higher-is-worse", emoji: "🌡️", minAbsShift: 0.4 },
  // Read every night and shown on the vitals panel, but never watched — a
  // 93.7% night against a usual 96–98% raised nothing. Ring SpO₂ sits in a
  // band about two points wide, so a point and a half is a real move.
  { key: "spo2",           label: "Blood oxygen",       unit: "%",   direction: "lower-is-worse",  emoji: "🩸", minAbsShift: 1.5 },
]

export interface Anomaly {
  metric: string
  label: string
  emoji: string
  unit: string
  value: number
  baseline: number
  /** Robust z-score: how many MAD-scaled deviations from the user's own median. */
  z: number
  direction: "above" | "below"
  /** True when the shift is in the unhelpful direction for this metric. */
  concerning: boolean
  /** Consecutive days (including this one) on the same side beyond 1 deviation. */
  runLength: number
  date: string
  summary: string
  /** Set on a composite: the metric keys it was built from (and stands in for). */
  parts?: string[]
}

/** Minimum history before a baseline means anything. */
export const MIN_HISTORY_DAYS = 14
export const Z_THRESHOLD = 2
const RUN_Z_THRESHOLD = 1
const MIN_RUN = 3

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]
}

/** Median absolute deviation, scaled so it's comparable to a standard deviation. */
export function mad(values: number[], center?: number): number {
  if (values.length === 0) return 0
  const m = center ?? median(values)
  return median(values.map(v => Math.abs(v - m))) * 1.4826
}

export interface DayValue { date: string; value: number }

/**
 * Detect anomalies in the most recent day of a series. `history` must be
 * ordered oldest-first and include the day being tested as its last element.
 */
export function detectAnomaly(spec: MetricSpec, history: DayValue[]): Anomaly | null {
  if (history.length < MIN_HISTORY_DAYS + 1) return null

  const today = history[history.length - 1]
  const past = history.slice(0, -1).map(d => d.value)
  const baseline = median(past)
  const spread = mad(past, baseline)
  // A flat series has no meaningful notion of "unusual"; guard against dividing
  // by a zero spread rather than reporting infinite significance.
  if (spread <= 0) return null

  const z = (today.value - baseline) / spread
  const shift = Math.abs(today.value - baseline)

  // How long has it been drifting? A three-day run of mild deviation is more
  // interesting than one dramatic day, which is usually just a bad night.
  let runLength = 0
  for (let i = history.length - 1; i >= 0; i--) {
    const zi = (history[i].value - baseline) / spread
    if (Math.sign(zi) === Math.sign(z) && Math.abs(zi) >= RUN_Z_THRESHOLD) runLength++
    else break
  }

  const isSpike = Math.abs(z) >= Z_THRESHOLD
  const isDrift = runLength >= MIN_RUN
  if (!isSpike && !isDrift) return null

  // Relevance floor, so statistical significance can't masquerade as clinical
  // meaning — a metronomic series makes a 1 bpm wobble look enormous in z
  // terms. A sustained drift earns a lower bar than a one-day spike: the same
  // small shift means more when it has held for days.
  const floor = isDrift && !isSpike ? spec.minAbsShift / 2 : spec.minAbsShift
  if (shift < floor) return null

  const direction: "above" | "below" = z > 0 ? "above" : "below"
  const concerning = spec.direction === "higher-is-worse" ? direction === "above" : direction === "below"

  const summary = describeDeviation({
    metric: spec.key,
    label: spec.label,
    unit: spec.unit,
    value: today.value,
    baseline,
    direction,
    runDays: isDrift && !isSpike ? runLength : null,
  })
  const r = (n: number) => Math.round(n * 10) / 10

  return {
    metric: spec.key,
    label: spec.label,
    emoji: spec.emoji,
    unit: spec.unit,
    value: r(today.value),
    baseline: r(baseline),
    z: r(z),
    direction,
    concerning,
    runLength,
    date: today.date,
    summary,
  }
}

/**
 * One sentence for "today vs your usual", with the three numbers kept apart:
 * what was measured, how far that is from usual, and what usual is.
 *
 * The old shape — "Sleep duration is 3.9h below your usual 6.9h (3h)" — put
 * the gap first and the actual value in brackets, so it read as if 3.9h was
 * the night's sleep (or as if the bracket was the gap). Now the measured
 * value leads and the gap is named as a gap:
 *   "You slept 3h, about 3.9h less than your usual 6.9h."
 */
export function describeDeviation(d: {
  metric: string
  label: string
  unit: string
  value: number
  baseline: number
  direction: "above" | "below"
  /** Set for a multi-day drift; null for a one-day spike. */
  runDays?: number | null
}): string {
  const r = (n: number) => Math.round(n * 10) / 10
  const u = d.unit
  const value = `${r(d.value)}${u}`
  const usual = `${r(d.baseline)}${u}`
  const gap = `${r(Math.abs(d.value - d.baseline))}${u}`
  const above = d.direction === "above"
  const sleep = d.metric === "sleepDuration"

  if (d.runDays != null) {
    const subject = sleep ? "Your sleep" : d.label
    return `${subject} has stayed ${above ? "above" : "below"} your usual ${usual} for ${d.runDays} days, most recently at ${value}`
  }

  const lead = sleep ? `You slept ${value}` : `${d.label} ${d.metric === "steps" ? "were" : "was"} ${value}`
  const cmp = sleep
    ? (above ? "more" : "less")
    : d.metric === "steps"
      ? (above ? "more" : "fewer")
      : (above ? "higher" : "lower")
  return `${lead}, about ${gap} ${cmp} than your usual ${usual}`
}

// ── The night question ────────────────────────────────────────────────────────
//
// An unusual night — in either direction — is the one moment someone will
// tell you what they did. The ring apps ask "did something happen?" after a
// bad night for exactly that reason, and the answer is a tag the engine can
// use later; a statement ("sleep score 12 below usual") gets read and
// forgotten. Good nights are asked about too: "what did I do right" is the
// half of the data nobody logs unprompted.

/** Metrics that describe the night just ended, so the question makes sense. */
export const NIGHT_METRICS = new Set(["sleepScore", "sleepDuration", "hrv"])

export function isNightAnomaly(a: Anomaly): boolean {
  return NIGHT_METRICS.has(a.metric) && a.runLength <= 1
}

function nightLabel(dateISO: string): string {
  const d = new Date(dateISO + "T00:00:00Z")
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
}

/**
 * The push for a one-night anomaly, phrased as a question and pinned to the
 * night it is about — the date is what lets the answer be filed on the right
 * day when it comes back hours later. Null for anything that isn't one night.
 */
export function nightQuestion(a: Anomaly): string | null {
  if (!isNightAnomaly(a)) return null
  const night = `night to ${nightLabel(a.date)}`
  return a.concerning
    ? `${a.summary} (${night}). Did something happen yesterday — late night, a drink, stress, feeling off?`
    : `${a.summary} (${night}). Did you do anything differently yesterday? Worth knowing what worked.`
}

/**
 * Whether a message is one of nightQuestion's — so a reply to it can be kept
 * off the quick-log path, which would file "two beers" at now rather than on
 * the night being asked about. Matches after sayAsEmergy's whitespace collapse.
 */
export function isNightQuestion(text: string): boolean {
  return /\(night to [^)]+\)\. Did (?:something happen|you do anything differently) yesterday/.test(text)
}

// ── Illness onset ─────────────────────────────────────────────────────────────
//
// Skin temperature, breathing rate and resting heart rate up, HRV down, on
// the same night: the signature the ring sees a day before the throat does.
// Reported one metric at a time it arrived as up to two separate "off your
// baseline" pushes that the reader had to assemble; as one composite it is
// the sentence a person actually wants: "you might be coming down with
// something — take it easy today."

const ILLNESS_PARTS: { key: string; direction: "above" | "below" }[] = [
  { key: "skinTemp", direction: "above" },
  { key: "breathingRate", direction: "above" },
  { key: "restingHR", direction: "above" },
  { key: "hrv", direction: "below" },
]
/** How many of the four have to move together. Two is a hard workout; three is a pattern. */
export const ILLNESS_MIN_PARTS = 3

function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("")
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

/**
 * The illness signals this person's data can speak to: those with enough
 * history to be judged. Counted over the window rather than one night, so a
 * ring that missed a single reading does not lower the bar.
 */
export function availableIllnessParts(seriesByMetric: Record<string, DayValue[]>): string[] {
  return ILLNESS_PARTS.map(p => p.key).filter(k => (seriesByMetric[k]?.length ?? 0) > MIN_HISTORY_DAYS)
}

/**
 * With only two or three signals measurable (most Health Connect sources send
 * resting heart rate and HRV alone), two can be enough, on stricter terms:
 * both clearly off on the same night, and either held for a second night or
 * both far off. One rough night after a hard workout stays below that.
 */
function twoAreEnough(hits: Anomaly[]): boolean {
  const clear = hits.every(h => Math.abs(h.z) >= Z_THRESHOLD &&
    Math.abs(h.value - h.baseline) >= (TRACKED_METRICS.find(m => m.key === h.metric)?.minAbsShift ?? 0))
  if (!clear) return false
  return hits.every(h => h.runLength >= 2) || hits.every(h => Math.abs(h.z) >= 3)
}

/** `available` is availableIllnessParts(); left out, all four are assumed. */
export function illnessSignal(anomalies: Anomaly[], available?: string[]): Anomaly | null {
  const hits = ILLNESS_PARTS
    .map(p => anomalies.find(a => a.metric === p.key && a.direction === p.direction))
    .filter((a): a is Anomaly => a != null)
  const total = available ? Math.max(hits.length, ILLNESS_PARTS.filter(p => available.includes(p.key)).length) : ILLNESS_PARTS.length
  const reduced = total < ILLNESS_PARTS.length
  if (hits.length < ILLNESS_MIN_PARTS && !(reduced && hits.length === 2 && twoAreEnough(hits))) return null
  // The same night, or it is two unrelated stories.
  const date = hits[0].date
  if (!hits.every(h => h.date === date)) return null
  const names = hits.map((h, i) => {
    const lower = h.label.toLowerCase()
    const word = h.metric === "hrv" ? "HRV" : lower
    return i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word
  })
  return {
    metric: "illness",
    label: "Coming down with something?",
    emoji: "🤒",
    unit: "",
    value: hits.length,
    baseline: total,
    z: Math.max(...hits.map(h => Math.abs(h.z))),
    direction: "above",
    concerning: true,
    runLength: Math.min(...hits.map(h => h.runLength)),
    date,
    summary: `${listWords(names)} ${hits.length === 2 ? "both" : "all"} moved the way they do at the start of an infection last night (${hits.length} of ${total} signs) — take it easy today. A pattern ${reduced ? "in your readings" : "the ring sees"}, not a diagnosis.`,
    parts: hits.map(h => h.metric),
  }
}

/** Every tracked metric's own anomaly, strongest first, with no composite standing in. */
export function detectEach(seriesByMetric: Record<string, DayValue[]>): Anomaly[] {
  const found: Anomaly[] = []
  for (const spec of TRACKED_METRICS) {
    const series = seriesByMetric[spec.key]
    if (!series || series.length === 0) continue
    const anomaly = detectAnomaly(spec, series)
    if (anomaly) found.push(anomaly)
  }
  // Concerning ones first, then by how far out they are
  found.sort((a, b) =>
    (Number(b.concerning) - Number(a.concerning)) || (Math.abs(b.z) - Math.abs(a.z)))
  return found
}

/** Run every tracked metric over a map of series, strongest first. */
export function detectAll(seriesByMetric: Record<string, DayValue[]>): Anomaly[] {
  return withComposites(detectEach(seriesByMetric), availableIllnessParts(seriesByMetric))
}

export function withComposites(found: Anomaly[], available?: string[]): Anomaly[] {
  // One composite stands in for its parts, so a push says "coming down with
  // something" once rather than "skin temp up" and "HRV down" separately.
  const illness = illnessSignal(found, available)
  if (!illness) return found
  return [illness, ...found.filter(a => !illness.parts!.includes(a.metric))]
}
