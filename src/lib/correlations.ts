import { prisma } from "@/lib/prisma"
import { subDays, format } from "date-fns"
import { classifyOuraTag } from "@/lib/oura-tag-classify"
import { phoneNightSeries } from "@/lib/phone-day"
import { normalizeSupplement, cleanLabel } from "@/lib/supplement-normalize"
import { supplementInfoFor } from "@/lib/supplement-info"
import { hydrationMl, HYDRATING_TYPES } from "@/lib/hydration"
import { getGoals } from "@/lib/goals"
import { computeTargets } from "@/lib/targets"
import { estimateHome, summariseDays, AWAY_KM } from "@/lib/day-location"
import { loadCoarsePoints } from "@/lib/day-location-load"
import { bedtimeMinutesLate, hhmm } from "@/lib/caffeine-cutoff"
import { ALCOHOL_TYPES, ethanolGrams } from "@/lib/body-load"
import { localDateStr } from "@/lib/local-date"
import { CONFIDENT_N, MIN_GROUP_DAYS, PERIOD_DAYS } from "@/lib/pattern-rules"
import { rankPatterns } from "@/lib/pattern-ranking"
import { judgeNights, type BreathNight } from "@/lib/breathing-nights"

// Shared correlation engine, used by both the /api/insights/correlations route
// (interactive dashboard) and the correlation-watch cron (pin & watch alerts).

type DayData = {
  date: string
  sleepScore?: number
  sleepDuration?: number // hours
  /** Minutes from lights-out to asleep. Stored for months and never read until now. */
  sleepLatencyMin?: number
  /** Share of time in bed actually asleep, 0-100. */
  sleepEfficiency?: number
  /** Local minutes past midnight the night began — 23:08 is 1388, 01:20 is 80 + 1440. */
  bedtimeMin?: number
  readiness?: number
  restingHR?: number
  stressHighMin?: number
  hrv?: number
  steps?: number
  activityScore?: number
  screenTimeMin?: number
  firstUnlockMin?: number
  energy?: number
  mood?: number
  habitCount?: number
  caffeineMg?: number
  /** The part of the day's caffeine taken after 16:00 — the dose the night still has to clear. */
  lateCaffeineMg?: number
  /**
   * Grams of ethanol, which is the only number that means anything.
   *
   * The volume is deliberately not kept. Beer and wine already reach this
   * engine as fluid through HYDRATING_TYPES, discounted 0.8 and 0.4; a second
   * millilitre figure here had no reader once every threshold moved to grams,
   * and a field that is written and never read is how sleep latency sat in the
   * database for months.
   *
   * 300ml of beer and 300ml of wine are the same millilitres and not the same
   * evening. Every threshold in this file is in grams for that reason, and the
   * per-drink ABV comes from the note where the log carries one ("Beer 4.8%")
   * and from the type where it does not.
   */
  alcoholG?: number
  /**
   * Names of places checked into on this day, accent-folded (see foldPlace).
   * A visit is a fact about the day the same way a coffee is.
   */
  places?: string[]
  /**
   * The user wrote something down today — a drink, a meal, a mood, a check-in.
   *
   * Absence of a caffeine log is not evidence of no caffeine unless the diary
   * was open. On this account 26 days have caffeine, 6 have something else
   * logged and no caffeine, and 58 have nothing at all: read as zeroes, those
   * 58 turn "coffee vs no coffee" into "days I used the app vs days I didn't".
   */
  logged?: boolean
  tags?: string[]
  precipMm?: number
  tempMaxC?: number
  weatherCode?: number
  eventCount?: number      // calendar events on this day
  eventTitles?: string[]   // their titles (for per-activity discovery)
  waterMl?: number         // total fluid, weighted by type (see lib/hydration)
  calories?: number        // meals logged on the Food tab
  proteinG?: number
  sugarG?: number
  lastMealMin?: number     // minutes after local midnight of the day's last meal
  supplements?: string[]   // normalized supplement names taken (Oura tags)
  symptoms?: Record<string, number> // symptom name -> worst severity that day (1-5)
  custom?: Record<string, number>   // custom tracker values by metric id (logged days only)
  deepSleepMin?: number    // sleep architecture (Oura)
  remSleepMin?: number
  /** Times the night was disturbed enough for the ring to call it restless. */
  restlessPeriods?: number
  workoutMin?: number      // Strava moving time that day
  focusMin?: number        // completed focus-session minutes
  listeningMin?: number    // Last.fm music listening (estimated: tracks × 3min)
  lateTracks?: number      // scrobbles between 22:00 and 04:00 local
  musicGenre?: string      // majority genre of the day's plays (top artist on old rows)
  uvIndex?: number
  pressureMslHpa?: number   // day-mean sea-level pressure (WeatherLog, cron rows)
  fastH?: number           // longest completed fast ending this day
  presence?: "home" | "local" | "away" // coarse GPS day-fact (lib/day-location)
  sleptAway?: boolean      // where the night ENDING this morning was spent
  walkMin?: number         // minutes recognised as walking (ActivitySpan); 0 on tracked days
  vehicleMin?: number      // minutes in a vehicle or on transit (ActivitySpan); 0 on tracked days
  productiveH?: number     // RescueTime productive hours
  distractingH?: number    // RescueTime distracting hours
  systolic?: number        // blood pressure — the day's average systolic
  weightKg?: number        // a weigh-in recorded on this day (BodyMeasurement)
  waistCm?: number
  breathingDisturbance?: number // Oura's sleep breathing disturbance index for the night ending this morning
  /** A workout of 20+ min that was hard (45+ min, or effort 7+/10) or started at 19:00 or later. */
  hardOrLateWorkout?: boolean
  /**
   * Screen-ons and unlocks between 22:00 and the phone going down, for the
   * night ENDING this morning (lib/phone-day). Absent — never zero — on
   * nights without a qualifying quiet gap: a phone left in another room
   * says nothing about phone use in bed.
   */
  nightPickups?: number
}

export type InsightResult = {
  id: string
  category: "sleep" | "stress" | "habits" | "caffeine" | "recovery" | "screen" | "tags" | "calendar" | "food" | "supplements" | "interactions" | "symptoms" | "fitness" | "music" | "money" | "focus" | "fasting" | "custom" | "places" | "work" | "heart" | "week" | "consistency" | "streaks" | "absence" | "body"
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
  /** Permutation-test p-value: how often random group shuffles produce a difference this large. */
  pValue: number
  /** Benjamini-Hochberg adjusted false-discovery q-value within this insight's pool. */
  qValue?: number
  /** Standardized practical effect size (Cohen's d) so tiny baselines do not dominate ranking. */
  effectSize?: number
  /**
   * Trust tier after Benjamini-Hochberg false-discovery control across the
   * whole run: "strong" survives FDR at q=0.10, "suggestive" has raw p ≤ 0.10,
   * "noise" is indistinguishable from chance. With ~70 candidate insights,
   * several will always look interesting by luck — this is what separates them.
   */
  tier: "strong" | "suggestive" | "noise"
  /**
   * Which false-discovery family this insight is judged inside.
   *
   * Unset means the main battery, where every test competes with every other
   * — the right default, and the reason a single interesting finding among
   * ninety-seven does not get to call itself strong.
   *
   * A pool is only granted where the test was pre-registered BEHIND a
   * gatekeeper: the sleep panel asks one question per cause first, in the main
   * battery, and only opens the six-aspect breakdown if that question is
   * answered. Six tests you were licensed to run are a smaller family than
   * ninety-seven you might have, and the bar moves with it — 0.10/97 versus
   * 0.10/6 at rank one. Without this, a cause with a real effect on latency
   * is rejected for the sole reason that the engine also asked about music.
   */
  pool?: string
  /**
   * Set where the comparison rests on days the user may simply not have logged.
   * Rendered as a caveat, never silently absorbed into the delta.
   */
  coverage?: string
  /**
   * The two groups differ in something else large enough to explain the gap.
   *
   * Same purpose as weekendDriven, said as a sentence rather than a flag,
   * because the confounder here is continuous: on this account the nights
   * after caffeine-past-four begin at 02:43 and the nights after an early cup
   * at 00:17. Two and a half hours of bedtime is a bigger lever on a sleep
   * score than the coffee is, and a card that reports the coffee without
   * saying so is telling the truth and misleading anyway.
   */
  confounded?: string
  /** True when the effect collapses or flips once weekends are excluded — the classic confounder. */
  weekendDriven?: boolean
  /** The same comparison on weekdays only — set alongside weekendDriven so the
   * card can show HOW MUCH of the effect was the weekend, not just that some was. */
  weekdayDelta?: number
}

/** The windows a user can ask for — defined in lib/pattern-rules, which the browser can import. */
export { PERIOD_DAYS }

/**
 * Bump when the insight battery gains or loses sources, or when a group
 * definition moves — a cached card carries the label it was computed with,
 * so a stale run would advertise a threshold the engine no longer applies.
 * Cached runs stamped with an older version are recomputed on the next read
 * instead of served, so the change appears immediately rather than after the
 * cache TTL happens to expire.
 */
export const ENGINE_VERSION = 28

/**
 * Both sides need CONFIDENT_N days before a card is called confident, and
 * MIN_GROUP_DAYS before it is tested at all.
 *
 * `insight-weakness.ts` used to declare its own copy of the first and write
 * sentences about it. Two constants meaning one thing is how a card comes to
 * say "under 10 days a side" while the engine has moved to a different bar.
 * Both now live in lib/pattern-rules, which the onboarding and the empty
 * states also quote — and which, unlike this file, is safe in the browser.
 */
export { CONFIDENT_N }

function avg(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

function r1(n: number): number {
  return Math.round(n * 10) / 10
}

function nextDateStr(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z")
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function median(arr: number[]): number {
  const sorted = [...arr].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/**
 * A day-level source split into "high" and "low", and whether the cut came
 * from the user or from a textbook.
 */
type Cut = { at: number; personal: boolean }

/**
 * A cut needs this many days behind it before a personal median is trusted
 * over a fixed one, and this share of them on its thinner side before the
 * fixed one is trusted at all.
 */
const CUT_MIN_DAYS = 20
const CUT_MIN_SIDE = 0.25

/**
 * Where to cut a source into high and low days.
 *
 * Some thresholds in this engine are borrowed from physiology rather than
 * from the data: 200mg of caffeine, 25°C, an hour of high stress. While days
 * fall on both sides of one, it is the better cut — it means something
 * outside this dataset, and the card can say so.
 *
 * What it cannot survive is a climate or a habit it wasn't written for. In a
 * Central European year, "25°C+" picks out seven days against fifty-seven;
 * that isn't a comparison, it's an average of seven numbers, and no effect
 * however real clears a permutation test from a group that size. The same
 * borrowed number that carries meaning for one person quietly deletes the
 * family for the next.
 *
 * So: keep the borrowed number while it splits the days somewhere near the
 * middle, and fall back to the person's own median when it doesn't. Either
 * way the label prints the number actually used, so a card never claims a
 * threshold it didn't apply.
 */
export function balancedCut(raw: (number | undefined)[], fixed: number): Cut {
  const vals = raw.filter((v): v is number => v != null)
  const fixedCut: Cut = { at: fixed, personal: false }
  if (vals.length < CUT_MIN_DAYS) return fixedCut

  const thinnerSide = (cut: number): number => {
    const high = vals.filter(v => v >= cut).length
    return Math.min(high, vals.length - high)
  }
  if (thinnerSide(fixed) >= Math.max(8, vals.length * CUT_MIN_SIDE)) return fixedCut

  const sorted = [...vals].sort((a, b) => a - b)
  const mid = median(sorted)
  // A median sitting on the floor of the distribution — the zero-caffeine
  // days outnumbering the rest — splits nothing, because every value is
  // ">= mid". Step up to the next distinct value so both sides have days.
  const cut = mid > sorted[0] ? mid : sorted.find(v => v > sorted[0])
  // Falling back to a median that is itself lopsided buys nothing, and costs
  // the borrowed number's meaning. Keep the textbook.
  if (cut == null || thinnerSide(cut) < 5) return fixedCut
  return { at: cut, personal: true }
}

/**
 * One standard drink, in grams of ethanol — the line between "had a drink"
 * and "had a sip of someone else's".
 *
 * It replaces a 50 ml volume threshold that meant nothing: fifty millilitres
 * is two grams of ethanol in beer and five in wine, so the same number was
 * two different questions depending on what was in the glass. Ten grams is
 * the WHO/NIAAA standard-drink figure, give or take the country, and it is
 * roughly a 250 ml glass of 5% beer.
 */
const STANDARD_DRINK_G = 10

/**
 * Whether day D counts as a drinking day for the sleep, HRV and resting-HR
 * cards: true for a logged drink, false for a day that logged something but
 * no drink, null for a day that logged nothing at all. The null is the point.
 * Four cards used to read a silent day as sober — the same mistake as reading
 * it as decaf, which the sleep panel already refuses to make — and they cut
 * at one standard drink where the panel cuts at any, so the same account got
 * two answers to one question. One definition, shared with the panel.
 *
 * The blood-pressure card and the symptom suspects still cut at
 * STANDARD_DRINK_G — a real drink rather than a sip — but they set silent
 * days aside the same way: a day nothing was logged on is not a sober one.
 */
const drankDay = (d: DayData): boolean | null => (d.logged ? (d.alcoholG ?? 0) > 0 : null)

/**
 * After this o'clock, local, a dose still has most of its work to do by
 * bedtime. Sixteen hundred is the number the Caffeine page already quotes.
 */
const LATE_CAFFEINE_MIN = 16 * 60

/**
 * One café, one key. Accents, case and stray punctuation are the difference
 * between "Kaviareň Vták" and "Kaviaren Vtak", and nothing else is.
 */
export function foldPlace(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/**
 * A day needs this many genre-tagged plays before a majority means anything.
 * Two plays cannot outvote each other into a label worth grouping days by.
 */
const MIN_TAGGED_PLAYS = 3

/**
 * The genre of a day, from the share of its plays.
 *
 * The old label was the genre of the day's single top artist — and on a real
 * year of listening, 118 days were owned by 44 artists, 28 of them exactly
 * once. A 3-track day was labelled by an act with 2 plays; a day of 20 folk
 * songs topped by one untagged obscurity got no label at all. Groups of 6
 * and 9 days came out of that, and no permutation test clears groups that
 * size however real the effect.
 *
 * A genre earns the day only by holding a MAJORITY of its tagged plays.
 * Deliberately not a plurality: "mostly folk" is a claim about the day;
 * "folk, narrowly, out of five genres" is a claim about the tie-break. A day
 * with full counts and no majority gets NO label — falling back to the top
 * artist there would reintroduce the fragile label exactly where the data
 * says it isn't representative. The fallback exists only for rows written
 * before per-artist counts did.
 */
export function dominantGenre(
  plays: Record<string, unknown> | null | undefined,
  genreByArtist: Map<string, string>,
): string | null {
  if (!plays || typeof plays !== "object") return null
  const byGenre = new Map<string, number>()
  let tagged = 0
  for (const [artist, raw] of Object.entries(plays)) {
    const count = Number(raw)
    if (!Number.isFinite(count) || count <= 0) continue
    const genre = genreByArtist.get(artist.toLowerCase())
    if (!genre) continue
    tagged += count
    byGenre.set(genre, (byGenre.get(genre) ?? 0) + count)
  }
  if (tagged < MIN_TAGGED_PLAYS) return null
  for (const [genre, count] of byGenre) {
    if (count * 2 > tagged) return genre
  }
  return null
}

// Deterministic RNG (mulberry32) so permutation p-values are reproducible in
// tests and stable across the two engine passes (all days / weekdays only).
function seededRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a += 0x6d2b79f5
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const PERMUTATIONS = 1000

// Off during the weekday-only guard pass (see the end of computeCorrelations):
// that pass exists for its deltas alone, and 1000 shuffles per family for
// p-values nobody reads was most of the engine's run time.
let permutationsOn = true

/**
 * A family's observations in DAY ORDER — the order is the point. Every family
 * used to collect two bare arrays, which threw away how high and low days
 * interleave in time; the block permutation test below needs that interleaving
 * back, so families now collect one sequence and the split is derived.
 */
export class Split {
  readonly obs: { v: number; hi: boolean }[] = []
  add(hi: boolean, v: number): void {
    this.obs.push({ v, hi })
  }
  get high(): number[] {
    return this.obs.filter(o => o.hi).map(o => o.v)
  }
  get low(): number[] {
    return this.obs.filter(o => !o.hi).map(o => o.v)
  }
}

/**
 * How long a block to hold together, given n observations. Longer blocks
 * respect longer-range autocorrelation; more blocks give the null
 * distribution enough distinct arrangements for small p-values to exist at
 * all — with 3 blocks there are six orderings and nothing under ~0.17 is
 * reachable. n/12 keeps at least ~12 blocks; 7 is enough for the
 * correlation lengths daily physiology shows; 3 is the floor below which a
 * "block" stops meaning anything.
 */
function blockLength(n: number): number {
  return Math.max(3, Math.min(7, Math.floor(n / 12)))
}

/**
 * Block permutation: shuffle week-scale runs of days, not days.
 *
 * The plain shuffle below assumes days are exchangeable, and they aren't —
 * heat comes in waves, stress in weeks, HRV carries yesterday inside it.
 * Shuffling single days destroys that structure in the null while the
 * observed data keeps it, which makes coincidental alignment of two slow
 * curves look like signal. Measured on AR(1) pairs at the autocorrelation
 * daily weather and physiology actually show (phi 0.5–0.7), the day-shuffle
 * rejects 9–17% of TRUE nulls at p<0.05 — two to three times its nominal
 * rate. Shuffling contiguous blocks keeps the short-range structure in the
 * null too, and the same measurement comes back at 5–8%.
 *
 * The cost is honest and small: ~98% power stays ~98% on strong effects;
 * borderline ones lose most of the excess that was never real. The
 * observations must arrive in day order — Split preserves it — and label
 * counts are preserved by construction, so groups can never come back empty.
 * Days a family skipped (nulls) compress out of the sequence, so a "block"
 * is adjacent observations, not strictly adjacent dates; the approximation
 * is noted rather than hidden.
 *
 * `blockLen` overrides the run length for a caller that knows the scale of
 * its own structure — an experiment knows how long its blocks are.
 */
export function blockPermutationP(obs: { v: number; hi: boolean }[], seedKey: string, blockLen?: number): number {
  const n = obs.length
  const labels = obs.map(o => o.hi)
  const values = obs.map(o => o.v)

  const diffFor = (lab: boolean[]): number => {
    let sh = 0, nh = 0, sl = 0, nl = 0
    for (let i = 0; i < n; i++) {
      if (lab[i]) { sh += values[i]; nh++ } else { sl += values[i]; nl++ }
    }
    return Math.abs(sh / nh - sl / nl)
  }
  const observed = diffFor(labels)

  const b = Math.max(1, Math.round(blockLen ?? blockLength(n)))
  const nBlocks = Math.ceil(n / b)
  const idx = Array.from({ length: nBlocks }, (_, i) => i)
  const rng = seededRng(hashString(seedKey))
  const permuted: boolean[] = new Array(n)

  let atLeast = 0
  for (let p = 0; p < PERMUTATIONS; p++) {
    shuffleInPlace(idx, rng)
    let at = 0
    for (const bi of idx) {
      for (let k = bi * b; k < Math.min((bi + 1) * b, n); k++) permuted[at++] = labels[k]
    }
    if (diffFor(permuted) >= observed - 1e-12) atLeast++
  }
  // +1 correction: a permutation p-value is never exactly 0
  return (atLeast + 1) / (PERMUTATIONS + 1)
}

/**
 * Day-shuffle permutation test. No longer what compareGroups runs — it
 * assumes exchangeable days, and blockPermutationP above documents the
 * measured cost of that assumption — but kept exported as the honest
 * baseline the calibration test compares against.
 */
export function permutationP(high: number[], low: number[], seedKey: string): number {
  const observed = Math.abs(avg(high) - avg(low))
  const pool = [...high, ...low]
  const nHigh = high.length
  const rng = seededRng(hashString(seedKey))
  let atLeast = 0
  for (let p = 0; p < PERMUTATIONS; p++) {
    shuffleInPlace(pool, rng)
    const diff = Math.abs(meanOfSlice(pool, 0, nHigh) - meanOfSlice(pool, nHigh, pool.length))
    if (diff >= observed - 1e-12) atLeast++
  }
  // +1 correction: a permutation p-value is never exactly 0
  return (atLeast + 1) / (PERMUTATIONS + 1)
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  // Fisher-Yates
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
}

/** Mean of arr[from..to), without allocating a slice per permutation. */
function meanOfSlice(arr: number[], from: number, to: number): number {
  let sum = 0
  for (let i = from; i < to; i++) sum += arr[i]
  return sum / (to - from)
}

/**
 * Permutation test for a two-way interaction: the difference between two
 * differences, which is the thing an interaction card actually claims.
 *
 * The null here is narrower than the one `permutationP` tests, and the
 * difference matters. "Nothing in this table matters" is easy to reject and
 * would be the wrong question — a moderator with a large effect of its own
 * (a workout lifts HRV whether or not you drank) would clear it every time
 * and every interaction card would look significant. The null being tested
 * is only "the moderator does not change the predictor's effect".
 *
 * So the shuffle moves the MODERATOR label within each predictor level
 * separately, holding all four cell counts fixed. A main effect of either
 * variable shifts both cells of a level equally and cancels in the
 * difference-of-differences, so it cannot manufacture a small p-value; only
 * a genuine change in the effect survives the shuffle.
 *
 * Where the moderator does have a main effect it stays in the pool being
 * shuffled, widening the null distribution and pushing the p-value up. The
 * test is conservative in exactly the cases most likely to fool a reader,
 * which is the right direction to be wrong in.
 */
export function interactionPermutationP(
  onYes: number[], onNo: number[],
  offYes: number[], offNo: number[],
  seedKey: string,
): number {
  const observed = Math.abs((avg(offYes) - avg(offNo)) - (avg(onYes) - avg(onNo)))
  // One pool per predictor level; the first n entries stand in for "moderator on".
  const yesPool = [...onYes, ...offYes]
  const noPool = [...onNo, ...offNo]
  const nOnYes = onYes.length
  const nOnNo = onNo.length
  const rng = seededRng(hashString(seedKey))
  let atLeast = 0
  for (let p = 0; p < PERMUTATIONS; p++) {
    shuffleInPlace(yesPool, rng)
    shuffleInPlace(noPool, rng)
    const on = meanOfSlice(yesPool, 0, nOnYes) - meanOfSlice(noPool, 0, nOnNo)
    const off = meanOfSlice(yesPool, nOnYes, yesPool.length) - meanOfSlice(noPool, nOnNo, noPool.length)
    if (Math.abs(off - on) >= observed - 1e-12) atLeast++
  }
  return (atLeast + 1) / (PERMUTATIONS + 1)
}

/**
 * Benjamini-Hochberg false-discovery control at q=0.10, assigning each insight
 * its trust tier in place.
 *
 * Applied within each `pool` rather than across the run. Everything without a
 * pool is one family — the main battery — and the pools that exist are the
 * gatekept ones: tests the engine was only allowed to run because a question
 * asked in the main battery came back answered. Correcting those against the
 * whole run would charge them for the ninety-odd tests they were never in.
 */
export function assignTiers(insights: InsightResult[]): void {
  const pools = new Map<string, InsightResult[]>()
  for (const ins of insights) {
    const key = ins.pool ?? ""
    const list = pools.get(key)
    if (list) list.push(ins)
    else pools.set(key, [ins])
  }
  for (const pool of pools.values()) {
    const sorted = [...pool].sort((a, b) => a.pValue - b.pValue)
    const m = sorted.length
    if (m === 0) continue
    const qVals = new Array<number>(m)
    qVals[m - 1] = Math.min(1, sorted[m - 1].pValue)
    for (let i = m - 2; i >= 0; i--) {
      qVals[i] = Math.min(qVals[i + 1], Math.min(1, (sorted[i].pValue * m) / (i + 1)))
    }
    sorted.forEach((ins, idx) => {
      ins.qValue = Math.round(qVals[idx] * 10000) / 10000
      const isSolid = ins.pValue <= 0.05 && qVals[idx] <= 0.10
      ins.tier = isSolid ? "strong" : ins.pValue <= 0.10 ? "suggestive" : "noise"
    })
  }
}

function isWeekendDate(dateStr: string): boolean {
  const dow = new Date(dateStr + "T12:00:00Z").getUTCDay()
  return dow === 0 || dow === 6
}

/**
 * A group's name, in the two forms it has to serve.
 *
 * `chip` heads a stat column on the card — ALL-CAPS, truncated, so it wants a
 * bare noun phrase. `phrase` goes inside a sentence, where it needs whatever
 * article or preposition makes that sentence read.
 *
 * One string could not do both, and the damage was the doubled preposition:
 * the template hard-coded "After …" while the chip already began "after
 * 16:00", so the card said "After some caffeine after 16:00 the night scores
 * 62.9". `COMBO_CONDITIONS` has carried the same short/label split for this
 * reason since it was written; this generalises it.
 *
 * A plain string still means both — which is most call sites, and they are
 * right to stay that way.
 */
type GroupLabel = string | { chip: string; phrase: string }

const chipOf = (l: GroupLabel) => (typeof l === "string" ? l : l.chip)
const phraseOf = (l: GroupLabel) => (typeof l === "string" ? l : l.phrase)

/**
 * A finding sentence for each way the two printed averages can fall.
 *
 * Seventeen templates had two branches: the effect they expected, and
 * "doesn't change / doesn't show up" for everything else — so busy days
 * followed by energy 3.8 against 3.2 printed "Busy days don't change your
 * next-day energy" under a green +18.8% Solid badge, and the brief quoted it
 * as an established pattern. "No change" is only true when the two numbers
 * print the same; `same` is the only place that sentence may go.
 */
const byDirection = (h: number, l: number, s: { higher: string; lower: string; same: string }): string =>
  h > l ? s.higher : h < l ? s.lower : s.same

/**
 * Compare two groups on a metric. Returns an insight if both groups have >= minN days
 * (MIN_GROUP_DAYS unless the family asks for more).
 */
function compareGroups(opts: {
  id: string
  category: InsightResult["category"]
  emoji: string
  title: string
  highGroupLabel: GroupLabel
  lowGroupLabel: GroupLabel
  /** The family's observations in day order — see Split. */
  series: Split
  higherIsBetter?: boolean
  /** `label` carries the PHRASE forms — the ones that belong in a sentence. */
  findingTemplate: (
    highAvg: number,
    lowAvg: number,
    label: { high: string; low: string },
  ) => string
  minN?: number
}): InsightResult | null {
  const {
    id, category, emoji, title,
    highGroupLabel, lowGroupLabel,
    series,
    higherIsBetter = true,
    findingTemplate,
    minN = MIN_GROUP_DAYS,
  } = opts
  const highValues = series.high
  const lowValues = series.low

  if (highValues.length < minN || lowValues.length < minN) return null

  const highAvg = r1(avg(highValues))
  const lowAvg = r1(avg(lowValues))

  // A zero baseline used to abort the comparison, because the percentage
  // change is undefined. For scores that never reach zero this never came up,
  // but symptoms live there: "headache 4/5 the day after drinking, 0 the rest
  // of the time" is the single most useful thing this engine can say, and it
  // was being discarded. Measuring against whichever side is non-zero makes
  // "only ever happens in this group" a clean 100%.
  if (highAvg === 0 && lowAvg === 0) return null
  const base = Math.abs(lowAvg) || Math.abs(highAvg)

  const rawDelta = ((highAvg - lowAvg) / base) * 100
  const delta = higherIsBetter ? rawDelta : -rawDelta

  const meanH = avg(highValues)
  const meanL = avg(lowValues)
  const varH = highValues.reduce((acc, v) => acc + (v - meanH) ** 2, 0) / Math.max(1, highValues.length - 1)
  const varL = lowValues.reduce((acc, v) => acc + (v - meanL) ** 2, 0) / Math.max(1, lowValues.length - 1)
  const pooledSd = Math.sqrt(
    ((highValues.length - 1) * varH + (lowValues.length - 1) * varL) /
    Math.max(1, highValues.length + lowValues.length - 2),
  )
  const effectSize = pooledSd > 1e-9 ? Math.round((Math.abs(meanH - meanL) / pooledSd) * 100) / 100 : 0

  return {
    id,
    category,
    emoji,
    title,
    finding: findingTemplate(highAvg, lowAvg, { high: phraseOf(highGroupLabel), low: phraseOf(lowGroupLabel) }),
    delta: Math.round(delta * 10) / 10,
    // The chip form is what leaves this function, so `InsightResult` keeps the
    // plain strings every consumer already reads — the page, the weakness
    // note, and the experiment suggester that parses them.
    highGroupLabel: chipOf(highGroupLabel),
    lowGroupLabel: chipOf(lowGroupLabel),
    highGroupAvg: highAvg,
    lowGroupAvg: lowAvg,
    highGroupN: highValues.length,
    lowGroupN: lowValues.length,
    confident: highValues.length >= CONFIDENT_N && lowValues.length >= CONFIDENT_N,
    pValue: permutationsOn ? blockPermutationP(series.obs, id) : 1,
    effectSize,
    tier: "noise", // provisional — assignTiers() sets the real tier per run
  }
}

/**
 * Compute all correlation insights for a user over the last `windowDays` days,
 * sorted by absolute effect size (strongest first).
 */
export async function computeCorrelations(
  userId: string,
  windowDays: number,
): Promise<{ insights: InsightResult[]; totalDays: number }> {
  const since60 = subDays(new Date(), windowDays - 1)
  const since60str = format(since60, "yyyy-MM-dd")

  const [healthLogs, checkIns, habitCompletions, caffeineRows, alcoholRows, tagPrefs, weatherLogs, screenRows, deviceEvents] = await Promise.all([
    prisma.healthLog.findMany({
      where: { userId, date: { gte: since60 } },
      orderBy: { date: "asc" },
      select: {
        date: true,
        sleepScore: true,
        sleepDuration: true,
        readinessScore: true,
        restingHR: true,
        stressHigh: true,
        hrv: true,
        breathingDisturbance: true,
        steps: true,
        activityScore: true,
        deepSleep: true,
        remSleep: true,
        sleepLatency: true,
        sleepEfficiency: true,
        sleepStart: true,
        restlessPeriods: true,
      },
    }),

    prisma.$queryRaw<{ date: string; energy: number; mood: number }[]>`
      SELECT "date", "energy", "mood"
      FROM "MorningCheckIn"
      WHERE "userId" = ${userId}
        AND "date" >= ${since60str}
    `.catch(() => [] as { date: string; energy: number; mood: number }[]),

    prisma.habitCompletion.findMany({
      where: { userId, date: { gte: since60 } },
      select: { date: true },
    }).catch(() => [] as { date: Date }[]),

    // Raw timestamps, summed per LOCAL day further down (next to water and
    // meals). The SQL used to GROUP BY the UTC date, so a nightcap at 00:30
    // Prague time counted for the day before — the one night it could not
    // have affected.
    prisma.caffeineLog.findMany({
      where: { userId, loggedAt: { gte: since60 } },
      select: { loggedAt: true, caffeineMg: true },
    }).catch(() => [] as { loggedAt: Date; caffeineMg: number }[]),

    prisma.intakeLog.findMany({
      // Not `type: "alcohol"`. That is one of four alcohol types and the least
      // used of them — the Intake screen has its own buttons for beer, wine and
      // spirits, so nobody taps the generic one. See ALCOHOL_TYPES.
      where: { userId, type: { in: [...ALCOHOL_TYPES] }, loggedAt: { gte: since60 } },
      select: { loggedAt: true, amountMl: true, type: true, note: true },
    }).catch(() => [] as { loggedAt: Date; amountMl: number; type: string; note: string | null }[]),

    prisma.$queryRaw<{ key: string; value: string }[]>`
      SELECT "key", "value"
      FROM "UserPreference"
      WHERE "userId" = ${userId}
        AND "key" LIKE 'daily_tags:%'
    `.catch(() => [] as { key: string; value: string }[]),

    prisma.weatherLog.findMany({
      where: { userId, date: { gte: since60str } },
      select: { date: true, precipMm: true, tempMaxC: true, weatherCode: true, uvIndex: true, pressureMslHpa: true },
    }).catch(() => [] as { date: string; precipMm: number | null; tempMaxC: number | null; weatherCode: number | null; uvIndex: number | null; pressureMslHpa: number | null }[]),

    prisma.screenTimeLog.findMany({
      where: { userId, date: { gte: since60str } },
      select: { date: true, totalMin: true, firstUnlockMin: true },
    }).catch(() => [] as { date: string; totalMin: number; firstUnlockMin: number | null }[]),

    // Past calendar events in the window — for calendar-load + per-activity
    // correlations. Capped at midnight today so future events don't count.
    prisma.deviceCalendarEvent.findMany({
      where: { userId, start: { gte: since60, lte: new Date() } },
      select: { title: true, start: true },
    }).catch(() => [] as { title: string; start: Date }[]),
  ])

  const [waterRows, foodRows, ouraTagRows, tzRow, placeCheckIns] = await Promise.all([
    prisma.intakeLog.findMany({
      where: { userId, type: { in: HYDRATING_TYPES }, loggedAt: { gte: since60 } },
      select: { loggedAt: true, amountMl: true, type: true },
    }).catch(() => [] as { loggedAt: Date; amountMl: number; type: string }[]),

    prisma.foodLog.findMany({
      where: { userId, loggedAt: { gte: since60 } },
      select: { loggedAt: true, calories: true, proteinG: true, sugarG: true },
    }).catch(() => [] as { loggedAt: Date; calories: number; proteinG: number | null; sugarG: number | null }[]),

    // Supplements the user logs in the Oura app (drinks are mirrored into
    // IntakeLog by the sync; med-kind tags are the supplement signal)
    prisma.ouraTag.findMany({
      where: { userId, day: { gte: since60str } },
      select: { day: true, tagName: true, text: true },
    }).catch(() => [] as { day: string; tagName: string | null; text: string | null }[]),

    prisma.userPreference.findUnique({
      where: { userId_key: { userId, key: "timezone" } },
    }).catch(() => null),

    // Where you were. The places page had its own copy of this question and
    // answered it out of a Google Timeline import run once in August; the
    // engine never asked it at all. These are the live check-ins — the same
    // rows the location page reads — so a place can finally face the same
    // gates as a coffee.
    prisma.$queryRaw<{ checkedAt: Date; place: string; isAuto: boolean }[]>`
      SELECT "checkedAt", "place", "isAuto" FROM "CheckIn"
      WHERE "userId" = ${userId} AND "checkedAt" >= ${since60}
    `.catch(() => [] as { checkedAt: Date; place: string; isAuto: boolean }[]),
  ])

  // Sources that used to live only in the /api/stats mini-engine (music, money,
  // focus) or nowhere at all (standalone mood logs, Strava, fasting).
  const [moodRows, stravaRows, focusRows, lastfmRows, fastPref, symptomRows, customMetricRows, customLogRows, locPoints, travelSpans, rescueRows, bpRows, bodyRows, bodyLogRows, firstSymptom, firstFocus] = await Promise.all([
    prisma.moodLog.findMany({
      where: { userId, date: { gte: since60 } },
      select: { date: true, mood: true },
    }).catch(() => [] as { date: Date; mood: number }[]),

    prisma.stravaActivity.findMany({
      where: { userId, day: { gte: since60str } },
      select: { day: true, movingTimeSec: true, startDate: true, rpe: true },
    }).catch(() => [] as { day: string; movingTimeSec: number; startDate: Date; rpe: number | null }[]),

    prisma.focusSession.findMany({
      where: { userId, type: "focus", endedAt: { gte: since60 } },
      select: { endedAt: true, durationMin: true },
    }).catch(() => [] as { endedAt: Date; durationMin: number }[]),

    // Last.fm lives in a raw-DDL table with no Prisma model
    prisma.$queryRaw<{ date: string; listeningMin: number; lateTracks: number | null; topArtist: string | null; artistPlays: Record<string, number> | null }[]>`
      SELECT "date", "listeningMin", "lateTracks", "topArtist", "artistPlays" FROM "LastfmLog"
      WHERE "userId" = ${userId} AND "date" >= ${since60str}
    `.catch(() => [] as { date: string; listeningMin: number; lateTracks: number | null; topArtist: string | null; artistPlays: Record<string, number> | null }[]),

    prisma.userPreference.findUnique({
      where: { userId_key: { userId, key: "fast:history" } },
    }).catch(() => null),

    prisma.symptomLog.findMany({
      where: { userId, day: { gte: since60str } },
      select: { day: true, name: true, severity: true },
    }).catch(() => [] as { day: string; name: string; severity: number }[]),

    // Custom trackers also live in raw-DDL tables with no Prisma model
    prisma.$queryRaw<{ id: string; name: string; emoji: string; type: string }[]>`
      SELECT "id", "name", "emoji", "type" FROM "CustomMetric" WHERE "userId" = ${userId}
    `.catch(() => [] as { id: string; name: string; emoji: string; type: string }[]),

    prisma.$queryRaw<{ metricId: string; date: string; value: number }[]>`
      SELECT "metricId", "date"::text as "date", "value" FROM "CustomMetricLog"
      WHERE "userId" = ${userId} AND "date" >= ${since60str}
    `.catch(() => [] as { metricId: string; date: string; value: number }[]),

    // GPS fixes, thinned to one per source per quarter hour — enough to say
    // home / in town / away and where the night was spent (lib/day-location),
    // which is the grain sleep and mood are recorded at anyway.
    loadCoarsePoints(userId, since60).catch(() => ({ points: [], countsBySource: {}, truncated: false })),

    // Recognised movement spans. All modes are loaded, not just walking: a day
    // with spans but no walk is a real zero-walking day, while a day with no
    // spans at all just wasn't tracked — and only the spans themselves can
    // tell those apart.
    prisma.activitySpan.findMany({
      where: { userId, start: { gte: since60 } },
      select: { start: true, end: true, mode: true },
    }).catch(() => [] as { start: Date; end: Date; mode: string }[]),

    prisma.rescuetimeLog.findMany({
      where: { userId, date: { gte: since60str } },
      select: { date: true, productiveH: true, distractingH: true },
    }).catch(() => [] as { date: string; productiveH: number | null; distractingH: number | null }[]),

    prisma.bloodPressureLog.findMany({
      where: { userId, loggedAt: { gte: since60 } },
      select: { loggedAt: true, systolic: true },
    }).catch(() => [] as { loggedAt: Date; systolic: number }[]),

    prisma.bodyMeasurement.findMany({
      where: { userId, date: { gte: since60 } },
      orderBy: { date: "asc" },
      select: { date: true, weightKg: true, waistCm: true },
    }).catch(() => [] as { date: Date; weightKg: number | null; waistCm: number | null }[]),

    // The OTHER body table. The measurement form on the Body page writes
    // waist/chest/hips into BodyMeasurementLog through /api/body-measurements,
    // and until now nothing here read it — so a person could log their waist
    // for a year and the waist family would keep reporting too few
    // measurements to say anything (audit A2). Only waist is taken: it is the
    // column the series already carries, and body fat stays excluded on
    // purpose — impedance scales track hydration more than fat.
    prisma.bodyMeasurementLog.findMany({
      where: { userId, loggedAt: { gte: since60 }, waistCm: { not: null } },
      orderBy: { loggedAt: "asc" },
      select: { loggedAt: true, waistCm: true },
    }).catch(() => [] as { loggedAt: Date; waistCm: number | null }[]),

    // Where symptom and focus tracking BEGAN, ever — not the first row in the
    // window. A headache every three weeks has a first in-window entry weeks
    // after the window opens, and the tracked zero days before it are real.
    // A failed lookup reads as "no row", and the first in-window row stands in.
    Promise.resolve()
      .then(() => prisma.symptomLog.findFirst({ where: { userId }, orderBy: { day: "asc" }, select: { day: true } }))
      .catch(() => null),
    Promise.resolve()
      .then(() => prisma.focusSession.findFirst({ where: { userId, type: "focus" }, orderBy: { endedAt: "asc" }, select: { endedAt: true } }))
      .catch(() => null),
  ])

  // Genres for the artists this user's days were topped by — the ArtistGenre
  // table is global (an artist is the same band for everyone), filled in by
  // the Last.fm sync and the YT Music import.
  // The whole tagged table, not just this user's day-toppers: a day's genre
  // is decided by the share of ALL its plays now, and the artists that swing
  // a majority are precisely the ones that never topped a day. The table is
  // one small global row per artist ever seen — cheaper to load whole than to
  // join against JSON keys.
  const genreRows = await prisma.$queryRaw<{ artist: string; genre: string }[]>`
    SELECT "artist", "genre" FROM "ArtistGenre" WHERE "genre" IS NOT NULL
  `.catch(() => [] as { artist: string; genre: string }[])

  const dayMap = new Map<string, DayData>()

  function getOrCreate(dateStr: string): DayData {
    if (!dayMap.has(dateStr)) dayMap.set(dateStr, { date: dateStr })
    return dayMap.get(dateStr)!
  }

  // Days the diary was actually open. Set by every source the user types in —
  // never by a sync, never by an automatic check-in, both of which happen
  // whether or not anyone was paying attention. See DayData.logged.
  const markLogged = (dateStr: string) => { getOrCreate(dateStr).logged = true }

  for (const l of healthLogs) {
    const dateStr = l.date.toISOString().slice(0, 10)
    const d = getOrCreate(dateStr)
    if (l.sleepScore != null) d.sleepScore = l.sleepScore
    if (l.sleepDuration != null) d.sleepDuration = l.sleepDuration / 60
    if (l.readinessScore != null) d.readiness = l.readinessScore
    if (l.restingHR != null) d.restingHR = l.restingHR
    if (l.stressHigh != null) d.stressHighMin = l.stressHigh
    if (l.hrv != null) d.hrv = l.hrv
    if (l.breathingDisturbance != null) d.breathingDisturbance = l.breathingDisturbance
    if (l.steps != null) d.steps = l.steps
    if (l.activityScore != null) d.activityScore = l.activityScore
    if (l.deepSleep != null) d.deepSleepMin = l.deepSleep
    if (l.remSleep != null) d.remSleepMin = l.remSleep
    if (l.sleepLatency != null) d.sleepLatencyMin = l.sleepLatency
    if (l.sleepEfficiency != null) d.sleepEfficiency = l.sleepEfficiency
    if (l.restlessPeriods != null) d.restlessPeriods = l.restlessPeriods
    // Bedtime as a number the engine can correlate on, wrapped past midnight so
    // 01:20 reads as later than 23:08 rather than twenty-two hours earlier.
    // Without the wrap, a run of late nights straddling midnight averages out
    // to the middle of the afternoon.
  }

  for (const c of checkIns) {
    const d = getOrCreate(c.date)
    d.energy = c.energy
    d.mood = c.mood
    d.logged = true
  }

  // Standalone mood logs (the mood button, Emergy's log_mood tool). The engine
  // only ever read morning-checkin mood, so these moods correlated with
  // nothing. Check-in mood wins when both exist on a day.
  for (const m of moodRows) {
    const dateStr = m.date.toISOString().slice(0, 10)
    const d = getOrCreate(dateStr)
    if (d.mood == null) d.mood = m.mood
    d.logged = true
  }

  for (const cl of customLogRows) {
    const d = getOrCreate(cl.date.slice(0, 10))
    if (!d.custom) d.custom = {}
    d.custom[cl.metricId] = Number(cl.value)
    d.logged = true
  }

  const habitCountByDay: Record<string, number> = {}
  for (const hc of habitCompletions) {
    const dateStr = hc.date instanceof Date ? hc.date.toISOString().slice(0, 10) : String(hc.date).slice(0, 10)
    habitCountByDay[dateStr] = (habitCountByDay[dateStr] ?? 0) + 1
  }
  for (const [dateStr, count] of Object.entries(habitCountByDay)) {
    getOrCreate(dateStr).habitCount = count
    markLogged(dateStr)
  }


  for (const w of weatherLogs) {
    const d = getOrCreate(w.date)
    if (w.precipMm != null) d.precipMm = w.precipMm
    if (w.tempMaxC != null) d.tempMaxC = w.tempMaxC
    if (w.weatherCode != null) d.weatherCode = w.weatherCode
    if (w.uvIndex != null) d.uvIndex = w.uvIndex
    if (w.pressureMslHpa != null) d.pressureMslHpa = w.pressureMslHpa
  }

  for (const s of (screenRows as { date: string; totalMin: number; firstUnlockMin: number | null }[])) {
    if (s.totalMin != null) getOrCreate(s.date).screenTimeMin = s.totalMin
    if (s.firstUnlockMin != null) getOrCreate(s.date).firstUnlockMin = s.firstUnlockMin
  }

  for (const pref of tagPrefs) {
    const dateStr = pref.key.slice("daily_tags:".length)
    if (dateStr < since60str) continue
    try {
      const tags = JSON.parse(pref.value)
      if (Array.isArray(tags) && tags.length > 0) {
        getOrCreate(dateStr).tags = tags as string[]
      }
    } catch {
      // malformed JSON — skip
    }
  }

  // Which day a timestamp belongs to, in the user's own time.
  //
  // Date-only columns are safe to slice out of an ISO string — Prisma returns
  // them at UTC midnight, which is exactly how they were stored. Timestamps are
  // not: slicing one buckets it by UTC day, so for anyone ahead of UTC
  // everything logged between local midnight and their offset was filed under
  // the previous day.
  //
  // That matters more here than anywhere else in the app. This engine joins
  // sources by day and then tests whether one moves another. A drink logged at
  // 00:30 landing on the day before is not a missing number — it is a number
  // attached to the wrong night, which is how an association nobody lived gets
  // published as a pattern.
  const tz = tzRow?.value || "UTC"

  // Bedtime needs the user's clock, which only resolves here — so it is filled
  // in a second pass rather than in the loop above. Late is always a bigger
  // number (see bedtimeMinutesLate), or a week straddling midnight correlates
  // against nonsense.
  for (const l of healthLogs) {
    if (l.sleepStart == null) continue
    getOrCreate(l.date.toISOString().slice(0, 10)).bedtimeMin = bedtimeMinutesLate(l.sleepStart, tz)
  }
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz })
  const localDay = (d: Date): string => dayFmt.format(d)

  // Phone nights need the user's clock too (the 20:00→11:00 window is local),
  // so they load here rather than in the first batch. Keyed by the MORNING —
  // the same day the night's HealthLog row and check-in describe.
  for (const night of await phoneNightSeries(userId, windowDays, tz).catch(() => [])) {
    getOrCreate(night.morningISO).nightPickups = night.pickupsAfter22
  }

  /**
   * Is `date` inside what this source can speak about?
   *
   * `from` is the earliest day the source produced anything in the window —
   * null when it produced nothing at all, in which case it covers no day, and
   * every question asked of it is unanswerable rather than answered "no".
   */
  const coversFrom = (from: string | null, date: string): boolean => from != null && date >= from

  /** The earliest of a source's days, or null if it has none in the window. */
  const earliest = (days: (string | null | undefined)[]): string | null => {
    let first: string | null = null
    for (const d of days) if (d != null && (first == null || d < first)) first = d
    return first
  }

  const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false })
  const localMinutes = (date: Date): number => {
    const [h, m] = timeFmt.format(date).split(":").map(Number)
    return (h % 24) * 60 + m
  }

  // The earliest synced event marks where calendar knowledge begins. A day
  // with no events after that point is a genuinely quiet day; a day before it
  // is simply unknown, and the calendar-load family must not file it under
  // "quiet" — that turned every pre-sync day into the control group.
  //
  // That sentence is true of every source that gets CONNECTED rather than
  // always having been there. Strava starts the day it was linked; so does
  // screen time. Every day before that reads as a rest day, or a day without
  // screens — and those days are all OLDER, so the comparison quietly becomes
  // "recently, versus back then". It was written here for the calendar and
  // then used by exactly one family. `sourceCovers` below carries it to the
  // rest, because the bug does not care which source it is.
  let calendarFrom: string | null = null
  for (const ev of (deviceEvents as { title: string; start: Date }[])) {
    const dateStr = localDay(ev.start)
    const d = getOrCreate(dateStr)
    d.eventCount = (d.eventCount ?? 0) + 1
    ;(d.eventTitles ??= []).push((ev.title ?? "").trim())
    if (calendarFrom == null || dateStr < calendarFrom) calendarFrom = dateStr
  }
  const calendarCovers = (date: string): boolean => coversFrom(calendarFrom, date)

  for (const w of waterRows) {
    const dateStr = localDay(w.loggedAt)
    const d = getOrCreate(dateStr)
    d.waterMl = (d.waterMl ?? 0) + hydrationMl(w.type, w.amountMl)
    d.logged = true
  }

  for (const c of caffeineRows) {
    const d = getOrCreate(localDay(c.loggedAt))
    d.caffeineMg = (d.caffeineMg ?? 0) + Number(c.caffeineMg)
    // Timing is its own lever and the timestamps have carried it all along.
    // A 200mg day that finished at 09:00 and a 200mg day whose second cup was
    // at 18:30 are the same number and not the same night.
    if (localMinutes(c.loggedAt) >= LATE_CAFFEINE_MIN) {
      d.lateCaffeineMg = (d.lateCaffeineMg ?? 0) + Number(c.caffeineMg)
    }
    d.logged = true
  }

  for (const a of alcoholRows) {
    const d = getOrCreate(localDay(a.loggedAt))
    d.alcoholG = (d.alcoholG ?? 0) + ethanolGrams(a.type, Number(a.amountMl), a.note ?? undefined)
    d.logged = true
  }

  // Places, folded so one café is one place. This account checks in at
  // "Kaviareň Vták", "Kaviaren Vtak" and "Kaviareň vták" — eleven days that
  // read as three places of nine, one and one, two of which are too small to
  // test and the third of which is missing a fifth of its evidence.
  const placeLabels = new Map<string, string>()
  for (const c of placeCheckIns) {
    const raw = (c.place ?? "").trim()
    if (!raw) continue
    const key = foldPlace(raw)
    if (!key) continue
    if (!placeLabels.has(key)) placeLabels.set(key, raw)
    const d = getOrCreate(localDay(c.checkedAt))
    if (!d.places) d.places = []
    if (!d.places.includes(key)) d.places.push(key)
    // A check-in you tapped is a diary entry; one the phone filed for you is not.
    if (!c.isAuto) d.logged = true
  }

  // Food-tab meals: day totals, plus the local clock time of the day's last
  // meal (meal *timing* is a sleep lever the timestamps give us for free)
  for (const f of foodRows) {
    const dateStr = localDay(f.loggedAt)
    const d = getOrCreate(dateStr)
    d.calories = (d.calories ?? 0) + f.calories
    if (f.proteinG != null) d.proteinG = (d.proteinG ?? 0) + f.proteinG
    if (f.sugarG != null) d.sugarG = (d.sugarG ?? 0) + f.sugarG
    const min = localMinutes(f.loggedAt)
    if (d.lastMealMin == null || min > d.lastMealMin) d.lastMealMin = min
    d.logged = true
  }

  for (const t of ouraTagRows) {
    const label = ((t.tagName ?? t.text) ?? "").trim()
    if (!label || classifyOuraTag(label).kind !== "med") continue
    // cleanLabel, not the raw text: "Frontin 0,5 mg" and "Frontin" have to be
    // one substance or each half sits below the 5-day threshold and neither
    // ever produces an insight.
    const name = normalizeSupplement(label) ?? cleanLabel(label)
    const d = getOrCreate(t.day)
    d.supplements ??= []
    if (!d.supplements.includes(name)) d.supplements.push(name)
  }

  for (const sy of symptomRows) {
    const d = getOrCreate(sy.day)
    d.symptoms ??= {}
    if ((d.symptoms[sy.name] ?? 0) < sy.severity) d.symptoms[sy.name] = sy.severity
    d.logged = true
  }

  for (const a of stravaRows) {
    const d = getOrCreate(a.day)
    d.workoutMin = (d.workoutMin ?? 0) + Math.round(a.movingTimeSec / 60)
    const mins = Math.round(a.movingTimeSec / 60)
    const hard = mins >= 45 || (a.rpe != null && a.rpe >= 7)
    const late = a.startDate != null && localMinutes(a.startDate) >= 19 * 60
    if (mins >= 20 && (hard || late)) d.hardOrLateWorkout = true
  }

  for (const f of focusRows) {
    const dateStr = localDay(f.endedAt)
    const d = getOrCreate(dateStr)
    d.focusMin = (d.focusMin ?? 0) + f.durationMin
  }

  const genreByArtist = new Map(genreRows.map(g => [g.artist, g.genre]))
  for (const l of lastfmRows) {
    if (l.listeningMin != null) getOrCreate(l.date).listeningMin = Number(l.listeningMin)
    if (l.lateTracks != null) getOrCreate(l.date).lateTracks = Number(l.lateTracks)
    // Full counts decide; the top artist speaks only for rows that predate
    // artistPlays. A day WITH counts but no majority stays unlabelled on
    // purpose — see dominantGenre.
    const genre = l.artistPlays != null
      ? dominantGenre(l.artistPlays, genreByArtist)
      : l.topArtist ? genreByArtist.get(l.topArtist.toLowerCase()) ?? null : null
    if (genre) getOrCreate(l.date).musicGenre = genre
  }

  // Completed fasts (fasting page history — a JSON blob in UserPreference).
  // Attributed to the day the fast ended.
  let fastingFrom: string | null = null
  try {
    const fastHistory = JSON.parse(fastPref?.value ?? "[]") as { endedAt?: string; durationH?: number }[]
    if (Array.isArray(fastHistory)) {
      for (const rec of fastHistory) {
        if (!rec?.endedAt || typeof rec.durationH !== "number") continue
        const dateStr = localDateStr(tz, new Date(rec.endedAt))
        if (fastingFrom == null || dateStr < fastingFrom) fastingFrom = dateStr
        if (dateStr < since60str) continue
        const d = getOrCreate(dateStr)
        if (d.fastH == null || rec.durationH > d.fastH) d.fastH = rec.durationH
      }
    }
  } catch { /* malformed blob — skip fasting */ }

  // Where each day was, coarsely. "unknown" days stay unset — silence is a gap
  // in tracking, never evidence of a day at home (see lib/day-location).
  const home = estimateHome(locPoints.points, tz)
  for (const dl of summariseDays(locPoints.points, tz, home)) {
    if (dl.date < since60str) continue
    const d = getOrCreate(dl.date)
    if (dl.presence !== "unknown") d.presence = dl.presence
    if (dl.slept !== "unknown") d.sleptAway = dl.slept === "away"
  }

  // Walking minutes — but only on days movement recognition was running at
  // all. A tracked day without a walk span is a genuine 0; an untracked day
  // is unknown and stays out of both groups.
  const walkByDay = new Map<string, number>()
  // Drive, transit and train together: the phone cannot tell a bus from a
  // car, and for the question being asked — how much of the day went to
  // being carried somewhere — the difference does not matter. Flights stay
  // out; a flight day is an away day, and the places families already own it.
  const vehicleByDay = new Map<string, number>()
  const movementTracked = new Set<string>()
  for (const s of travelSpans) {
    const dateStr = localDay(s.start)
    if (dateStr < since60str) continue
    movementTracked.add(dateStr)
    const min = Math.max(0, (s.end.getTime() - s.start.getTime()) / 60_000)
    if (s.mode === "walk") {
      walkByDay.set(dateStr, (walkByDay.get(dateStr) ?? 0) + min)
    } else if (s.mode === "drive" || s.mode === "transit" || s.mode === "train") {
      vehicleByDay.set(dateStr, (vehicleByDay.get(dateStr) ?? 0) + min)
    }
  }
  for (const dateStr of movementTracked) {
    getOrCreate(dateStr).walkMin = Math.round(walkByDay.get(dateStr) ?? 0)
    getOrCreate(dateStr).vehicleMin = Math.round(vehicleByDay.get(dateStr) ?? 0)
  }

  for (const r of rescueRows) {
    const d = getOrCreate(r.date)
    if (r.productiveH != null) d.productiveH = r.productiveH
    if (r.distractingH != null) d.distractingH = r.distractingH
  }

  // Blood pressure: a day's average systolic. Multiple readings a day are
  // common (morning + evening cuffs) and averaging beats picking one.
  const bpAgg = new Map<string, { sum: number; n: number }>()
  for (const b of bpRows) {
    const dateStr = localDay(b.loggedAt)
    const a = bpAgg.get(dateStr) ?? { sum: 0, n: 0 }
    a.sum += b.systolic
    a.n += 1
    bpAgg.set(dateStr, a)
  }
  for (const [dateStr, a] of bpAgg) {
    getOrCreate(dateStr).systolic = Math.round(a.sum / a.n)
  }

  // A weigh-in is a date-only column, so the UTC slice is the day it was
  // recorded for — no timezone shift to undo.
  for (const b of bodyRows) {
    const d = getOrCreate(b.date.toISOString().slice(0, 10))
    if (b.weightKg != null) d.weightKg = b.weightKg
    if (b.waistCm != null) d.waistCm = b.waistCm
  }

  // Unlike the date-only column above, loggedAt is a real timestamp from the
  // measurement form, so it goes through the user's timezone the same way the
  // travel spans do — an evening measurement in CEST is not tomorrow's.
  // Where both tables speak for one day, the form's entry wins: it is the one
  // the person typed with their own hands, ordered ascending so the latest
  // entry of a day is the one that stays.
  for (const b of bodyLogRows) {
    if (b.waistCm == null) continue
    const dateStr = localDay(b.loggedAt)
    if (dateStr < since60str) continue
    getOrCreate(dateStr).waistCm = b.waistCm
  }

  // Overnight breathing, for the breathing patterns below. The rough-night
  // flag compares each night with the nights before it, so this reaches 45
  // days further back than the window: otherwise the first week of the
  // window would have no "usual" to compare against. HealthLog already holds
  // the source chosen for blood oxygen and breathing rate in Settings.
  const breathHistory = await prisma.healthLog.findMany({
    where: { userId, date: { gte: subDays(since60, 45) } },
    orderBy: { date: "asc" },
    select: { date: true, spo2: true, breathingRate: true, breathingDisturbance: true, sleepDuration: true },
  }).catch(() => [] as { date: Date; spo2: number | null; breathingRate: number | null; breathingDisturbance: number | null; sleepDuration: number | null }[])
  const judgedBreath = judgeNights(breathHistory.map((r): BreathNight => ({
    date: r.date.toISOString().slice(0, 10),
    spo2: r.spo2,
    breathingRate: r.breathingRate,
    disturbance: r.breathingDisturbance,
    sleepMinutes: r.sleepDuration,
  })))
  const breathByDate = new Map(judgedBreath.map(n => [n.date, n]))

  const allDays = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date))
  const totalDays = allDays.length

  // The whole insight battery, runnable on any subset of days — it runs twice:
  // once on everything, once on weekdays only (the weekend confounder guard).
  // Custom-tracker group definitions come from the FULL window, not from
  // whichever day-subset a pass happens to see: recomputing the median (or
  // the binary detection) on weekdays-only would make the weekend guard
  // compare two structurally different splits, and re-applying the 10-day
  // gate on the smaller weekday set would silently skip the guard for
  // exactly the weekend-clustered trackers it exists to catch. Qualification
  // happens here; inside each pass compareGroups' per-group minimums decide,
  // same as every built-in source.
  const customDefs = customMetricRows.flatMap(metric => {
    const vals = allDays.filter(d => d.custom?.[metric.id] != null).map(d => d.custom![metric.id])
    if (vals.length < 10) return []
    const isBinary = metric.type === "boolean" || vals.every(v => v === 0 || v === 1)
    const valMedian = median(vals)
    return [{
      id: metric.id,
      name: metric.name,
      emoji: metric.emoji,
      isHigh: (v: number) => (isBinary ? v >= 1 : v >= valMedian),
      // The chip carries the threshold because it is the only place a reader
      // can check what the split was; the phrase drops it, because
      // "(3+)" mid-sentence is a parenthesis nobody reads aloud.
      highLabel: isBinary
        ? { chip: `${metric.name} days`, phrase: `${metric.name} days` }
        : { chip: `higher ${metric.name} days (${r1(valMedian)}+)`, phrase: `higher ${metric.name} days` },
      lowLabel: isBinary
        ? { chip: `days without ${metric.name}`, phrase: "days without it" }
        : { chip: `lower ${metric.name} days`, phrase: "lower ones" },
    }]
  })

  // Water is the one source where the app already knows the right number and
  // wasn't using it: computeTargets() scales the daily goal to body mass
  // (35 ml/kg), the Intake screen shows that figure, and this engine used to
  // group days at a flat 2000. At 80kg the target is 2800, so a 2.1L day was
  // filed under "2L+ water days" on the same day Intake called it 700ml short.
  // One app, two answers, and this was the half drawing conclusions.
  //
  // Only the two sites that mean "hit your daily goal" move. The symptom
  // battery's "under 1.5L" is a dehydration marker, not a goal, and scaling it
  // would be inventing a rule nobody wrote down.
  const goals = await getGoals(userId).catch(() => null)
  const targets = computeTargets({
    weightKg: goals?.weightKg ?? null,
    heightCm: goals?.heightCm ?? null,
    birthYear: goals?.birthYear ?? null,
    sex: goals?.sex === "male" || goals?.sex === "female" ? goals.sex : null,
  })

  // When each connected source's knowledge begins.
  //
  // Read once, here, after every loader has run — not per family, because a
  // family that forgot to ask is precisely the failure this exists to stop.
  // A source with no rows in the window covers no day at all, so a question
  // about it comes back null everywhere and the family drops out rather than
  // filing every day under "didn't".
  //
  // The ring, the diary and the weather are deliberately absent from this
  // list. A missing ring night is already null on every field it would have
  // written; a silent diary day is what `DayData.logged` is for; and the
  // weather column is filled nightly by its own cron for every day the user
  // existed, so it has no "before it was connected".
  //
  // Symptoms, focus sessions and fasts are diary features rather than
  // connections, but they start the same way: on the day somebody first used
  // them. Before that a symptom is not severity 0, a day is not a zero-minute
  // focus day and nobody chose not to fast. A new medication started the same
  // week as symptom logging otherwise reads as "nausea 1.5 on it, 0 without",
  // which is the logging, not the drug.
  const SOURCE_FROM = {
    calendar: calendarFrom,
    workout: earliest(stravaRows.map(a => a.day)),
    screen: earliest((screenRows as { date: string }[]).map(r => r.date)),
    symptoms: firstSymptom?.day ?? earliest(symptomRows.map(r => r.day)),
    focus: firstFocus ? localDay(firstFocus.endedAt) : earliest(focusRows.map(f => localDay(f.endedAt))),
    fasting: fastingFrom,
  } as const
  type SourceKey = keyof typeof SOURCE_FROM
  const sourceCovers = (src: SourceKey, date: string): boolean => coversFrom(SOURCE_FROM[src], date)

  // Three sources are still cut at a borrowed number rather than a personal
  // one. Like customDefs above, the cut is decided on the FULL window and not
  // per-pass — recomputing it on weekdays-only would let the weekend guard
  // compare two structurally different splits.
  const cuts = {
    // The label already said "25°C+" while the code tested `> 25`; the cut is
    // inclusive on both sides now.
    heat: balancedCut(allDays.map(d => d.tempMaxC), 25),
    caffeine: balancedCut(allDays.map(d => d.caffeineMg), 200),
    stress: balancedCut(allDays.map(d => d.stressHighMin), 60),
    // The borrowed number here is your own target, so `personal` stays false
    // until even that fails to split the days and the median takes over.
    water: balancedCut(allDays.map(d => d.waterMl), targets.waterMl),
    // Minutes where later is always the bigger number (see bedtimeMinutesLate),
    // so 23:30 is 1410 and 00:30 is 1470 rather than twenty-three hours
    // earlier. The borrowed number is 23:30 — the one clock time every "go to
    // bed earlier" article names — and on a late chronotype it splits nothing,
    // at which point the personal median takes over, as it should: the
    // question is whether YOUR late nights cost you, not whether you keep
    // someone else's hours.
    bedtime: balancedCut(allDays.map(d => d.bedtimeMin), 23 * 60 + 30),
  }
  const bedtimeLabel = hhmm(cuts.bedtime.at)
  const waterLabel = cuts.water.at >= 1000
    ? `${(cuts.water.at / 1000).toFixed(cuts.water.at % 1000 === 0 ? 0 : 1)}L`
    : `${Math.round(cuts.water.at)}ml`
  const heatLabel = `${Math.round(cuts.heat.at)}°C+`
  const cafLabel = `${Math.round(cuts.caffeine.at)}mg+`
  const cafUnderLabel = `under ${Math.round(cuts.caffeine.at)}mg`
  const stressLabel = `${Math.round(cuts.stress.at)}+ min high stress`
  const stressMinLabel = `${Math.round(cuts.stress.at)}+ min`

  // ── What the sleep panel is allowed to ask about ─────────────────────────
  //
  // Decided on the full window and not per-pass, for the same reason the cuts
  // above are: the weekend guard re-runs the battery on weekdays only, and a
  // place that qualifies on one pass and not the other would have the guard
  // comparing two different questions.
  const placeVisitDays = new Map<string, number>()
  const placeCaffeineDays = new Map<string, number>()
  let caffeineDayCount = 0
  for (const d of allDays) {
    const hadCaffeine = (d.caffeineMg ?? 0) > 0
    if (hadCaffeine) caffeineDayCount++
    for (const key of d.places ?? []) {
      placeVisitDays.set(key, (placeVisitDays.get(key) ?? 0) + 1)
      if (hadCaffeine) placeCaffeineDays.set(key, (placeCaffeineDays.get(key) ?? 0) + 1)
    }
  }
  const loggedDayCount = allDays.filter(d => d.logged).length
  const unknownCaffeineDays = allDays.length - loggedDayCount
  // Shown on every card that sets silent days aside — the sleep panel's
  // gates, the alcohol HRV card, the pre-registered deep and REM cards.
  // Takes the noun, because the same count is attached to the caffeine card
  // and the alcohol one. It used to end "a day without it", where "it" was
  // whatever the reader guessed — and on the alcohol card the guess was wrong.
  const coverageNote = (what: string) => unknownCaffeineDays >= 5
    ? `${unknownCaffeineDays} of ${allDays.length} days had nothing logged at all. ` +
      `They are left out: a silent day is not a day without ${what}.`
    : undefined

  /** Places with days on both sides of the question, strongest first, capped. */
  const pickPlaces = (counts: Map<string, number>, universe: number, cap: number): string[] =>
    Array.from(counts.entries())
      .filter(([, n]) => n >= 5 && universe - n >= 5)
      .sort((a, b) => b[1] - a[1])
      .slice(0, cap)
      .map(([key]) => key)

  // A place needs five days present AND five days absent, so somewhere you go
  // essentially every day has no other side and drops out.
  //
  // This comment used to claim that caught city-granularity check-ins, naming
  // "Bratislava, Bratislava" at 53 days as an example. It does not: 53 of 90
  // leaves 37 days absent, comfortably over the bar, so that place is tested
  // and rendered like any other. It would need ~86 of 90 to be dropped. The
  // real fragmentation risk is upstream — `foldPlace` normalises accents and
  // punctuation but not repeated tokens, so "Bratislava, Bratislava" and
  // "Bratislava" are two separate series that never see each other.
  const placesToTest = pickPlaces(placeVisitDays, allDays.length, 3)
  const caffeinePlaces = pickPlaces(placeCaffeineDays, caffeineDayCount, 2)
  const placeName = (key: string) => placeLabels.get(key) ?? key


  // Non-Oura fallbacks: when sleep score or readiness is absent, fall back to
  // sleep length (and deep/REM via the sleep panel) and check-in energy/mood.
  const hasSleepScore = allDays.filter(d => d.sleepScore != null).length >= 2 * MIN_GROUP_DAYS
  const hasReadiness = allDays.filter(d => d.readiness != null).length >= 2 * MIN_GROUP_DAYS
  const hasEnergy = allDays.filter(d => d.energy != null).length >= 2 * MIN_GROUP_DAYS
  const hasMood = allDays.filter(d => d.mood != null).length >= 2 * MIN_GROUP_DAYS
  const fmtSleepH = (v: number) => `${Math.floor(v)}h ${Math.round((v % 1) * 60)}m`
  const sleepDurVals = allDays.map(d => d.sleepDuration).filter((v): v is number => v != null)
  const hasSleepDuration = sleepDurVals.length >= 2 * MIN_GROUP_DAYS && new Set(sleepDurVals).size >= 2
  const sleepOut = (d: DayData | undefined): number | undefined =>
    hasSleepScore ? d?.sleepScore : hasSleepDuration ? d?.sleepDuration : undefined
  const sleepOutLabel = hasSleepScore ? "sleep score" : "sleep length"
  const sleepOutFmt = (v: number) => (hasSleepScore ? String(v) : fmtSleepH(v))
  const recoveryOut = (d: DayData | undefined): number | undefined =>
    hasReadiness ? d?.readiness : hasEnergy ? d?.energy : hasMood ? d?.mood : undefined
  const recoveryOutLabel = hasReadiness ? "readiness" : hasEnergy ? "energy" : "mood"
  const recoveryTitleLabel = hasReadiness ? "Readiness" : hasEnergy ? "Energy" : "Mood"

  const deriveInsights = (days: DayData[]): InsightResult[] => {
  const insights: InsightResult[] = []
  const byDate = Object.fromEntries(days.map(d => [d.date, d]))

  // Oura's sleep record dated D is the night that ENDED on morning D — the
  // record, its resting HR, its deep/REM minutes, and the readiness derived
  // from it all describe the night before day D. So for anything that
  // happened DURING day D (a coffee, a workout, a stressful afternoon, an
  // evening of screens), "that night's sleep" is the record dated D+1. Ten
  // families used to read the record dated D instead, which scored the
  // afternoon coffee against the sleep that had already happened.
  const tonight = (d: DayData): DayData | undefined => byDate[nextDateStr(d.date)]


  // 1. Sleep duration → next-day energy / mood
  const sleepDurEnergy = new Split()
  const sleepDurMood = new Split()
  // The check-in dated D is the morning that the sleep record dated D ended
  // on — the same morning, not the next one. Reading the check-in from D+1
  // compared each night with how the user felt after the FOLLOWING night.
  for (const d of days) {
    if (d.sleepDuration == null) continue
    const isHigh = d.sleepDuration >= 7
    if (d.energy != null) { if (isHigh) sleepDurEnergy.add(true, d.energy); else sleepDurEnergy.add(false, d.energy) }
    if (d.mood != null) { if (isHigh) sleepDurMood.add(true, d.mood); else sleepDurMood.add(false, d.mood) }
  }
  const ins_sleepDur_energy = compareGroups({
    id: "sleep_duration_energy", category: "sleep", emoji: "🌙", title: "Sleep Duration & Morning Energy",
    highGroupLabel: "7h+ sleep nights", lowGroupLabel: "under 7h sleep nights",
    series: sleepDurEnergy,
    findingTemplate: (h, l) => `After 7h+ sleep, your morning energy averages ${h} vs ${l} on shorter nights`,
  })
  if (ins_sleepDur_energy) insights.push(ins_sleepDur_energy)
  const ins_sleepDur_mood = compareGroups({
    id: "sleep_duration_mood", category: "sleep", emoji: "😊", title: "Sleep Duration & Morning Mood",
    highGroupLabel: "7h+ sleep nights", lowGroupLabel: "under 7h sleep nights",
    series: sleepDurMood,
    findingTemplate: (h, l) => `After 7h+ sleep, your morning mood averages ${h} vs ${l} after shorter nights`,
  })
  if (ins_sleepDur_mood) insights.push(ins_sleepDur_mood)

  // 2. Sleep score → next-day energy & mood
  const sleepScoreEnergy = new Split()
  const sleepScoreMood = new Split()
  for (const d of days) {
    if (d.sleepScore == null) continue
    const isHigh = d.sleepScore >= 80
    if (d.energy != null) { if (isHigh) sleepScoreEnergy.add(true, d.energy); else sleepScoreEnergy.add(false, d.energy) }
    if (d.mood != null) { if (isHigh) sleepScoreMood.add(true, d.mood); else sleepScoreMood.add(false, d.mood) }
  }
  const ins_sleepScore_energy = compareGroups({
    id: "sleep_score_energy", category: "sleep", emoji: "⚡", title: "Sleep Score & Morning Energy",
    highGroupLabel: "80+ sleep score nights", lowGroupLabel: "below 80 sleep score nights",
    series: sleepScoreEnergy,
    findingTemplate: (h, l) => `On high sleep score nights (80+), morning energy averages ${h} vs ${l}`,
  })
  if (ins_sleepScore_energy) insights.push(ins_sleepScore_energy)
  const ins_sleepScore_mood = compareGroups({
    id: "sleep_score_mood", category: "sleep", emoji: "🌟", title: "Sleep Score & Morning Mood",
    highGroupLabel: "80+ sleep score nights", lowGroupLabel: "below 80 sleep score nights",
    series: sleepScoreMood,
    findingTemplate: (h, l) => `After a night scoring 80+, morning mood averages ${h}; after a lower-scoring night, ${l}`,
  })
  if (ins_sleepScore_mood) insights.push(ins_sleepScore_mood)

  // 3. Stress → same-night sleep score & next-day mood
  const stressSleep = new Split()
  const stressMood = new Split()
  for (const d of days) {
    if (d.stressHighMin == null) continue
    const isHigh = d.stressHighMin >= cuts.stress.at
    const next = tonight(d)
    const sv = sleepOut(next); if (sv != null) { if (isHigh) stressSleep.add(true, sv); else stressSleep.add(false, sv) }
    if (next?.mood != null) { if (isHigh) stressMood.add(true, next.mood); else stressMood.add(false, next.mood) }
  }
  const ins_stress_sleep = compareGroups({
    id: "stress_sleep", category: "stress", emoji: "😤", title: "High Stress & Sleep Quality",
    highGroupLabel: `${stressLabel} days`, lowGroupLabel: "low stress days",
    series: stressSleep, higherIsBetter: true,
    findingTemplate: (h, l) => `On high-stress days (${stressMinLabel}), your ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on calmer days`,
  })
  if (ins_stress_sleep) insights.push(ins_stress_sleep)
  const ins_stress_mood = compareGroups({
    id: "stress_mood", category: "stress", emoji: "🧘", title: "High Stress & Next-Day Mood",
    highGroupLabel: `${stressLabel} days`, lowGroupLabel: "low stress days",
    series: stressMood, higherIsBetter: true,
    findingTemplate: (h, l) => `After high-stress days (${stressMinLabel}), next-day mood averages ${h} vs ${l} after calm days`,
  })
  if (ins_stress_mood) insights.push(ins_stress_mood)

  // 4. Habit count → same-day mood & energy
  const habitCounts = days.filter(d => d.habitCount != null).map(d => d.habitCount!)
  const habitMedian = habitCounts.length >= 3 ? median(habitCounts) : 3
  const habitThreshold = Math.max(3, habitMedian)
  const habitMood = new Split()
  const habitEnergy = new Split()
  for (const d of days) {
    if (d.habitCount == null) continue
    const isHigh = d.habitCount >= habitThreshold
    if (d.mood != null) { if (isHigh) habitMood.add(true, d.mood); else habitMood.add(false, d.mood) }
    if (d.energy != null) { if (isHigh) habitEnergy.add(true, d.energy); else habitEnergy.add(false, d.energy) }
  }
  const habitLabel = `${habitThreshold}+ habits completed`
  const ins_habit_mood = compareGroups({
    id: "habits_mood", category: "habits", emoji: "✅", title: "Habit Completion & Mood",
    highGroupLabel: habitLabel, lowGroupLabel: `fewer than ${habitThreshold} habits`,
    series: habitMood,
    findingTemplate: (h, l) => `On days you finish ${habitThreshold}+ habits, mood averages ${h}; on days you finish fewer, ${l}`,
  })
  if (ins_habit_mood) insights.push(ins_habit_mood)
  const ins_habit_energy = compareGroups({
    id: "habits_energy", category: "habits", emoji: "🎯", title: "Habit Completion & Energy",
    highGroupLabel: habitLabel, lowGroupLabel: `fewer than ${habitThreshold} habits`,
    series: habitEnergy,
    findingTemplate: (h, l) => `On days you finish ${habitThreshold}+ habits, morning energy averages ${h}; on days you finish fewer, ${l}`,
  })
  if (ins_habit_energy) insights.push(ins_habit_energy)

  // 5 and the sleep half of 6 are gone. "Caffeine Intake & Sleep Quality"
  // and "Alcohol & Sleep Quality" were the sleep panel's caffeine and alcohol
  // gates asked a second time in the main battery — same cut, same night —
  // and each extra test raises the bar every other card must clear. The
  // alcohol one also read a silent day as sober and had its delta sign
  // inverted, so a drink that lowered the score showed as a green plus.

  // 6. Alcohol → next-day HRV
  const alcoholHrv = new Split()
  for (const d of days) {
    const drank = drankDay(d)
    if (drank == null) continue
    const next = byDate[nextDateStr(d.date)]
    if (next?.hrv != null) alcoholHrv.add(drank, next.hrv)
  }
  const ins_alcohol_hrv = compareGroups({
    id: "alcohol_hrv", category: "recovery", emoji: "🍷", title: "Alcohol & Next-Day HRV",
    highGroupLabel: "days with a drink", lowGroupLabel: "days without",
    // HRV is a higher-is-better number. This card said the opposite, and the
    // engine negates the delta when told so — a drink that lowered HRV was
    // shown as an improvement, and the watch cron read the flip as news.
    series: alcoholHrv,
    findingTemplate: (h, l) =>
      `Mornings after a drink, HRV averages ${h}ms; after a sober night, ${l}ms`,
  })
  if (ins_alcohol_hrv) { ins_alcohol_hrv.coverage = coverageNote("a drink"); insights.push(ins_alcohol_hrv) }

  // 5b. Alcohol & the night's breathing. Oura has written a breathing
  // disturbance index on every ring night since the v2 sync and nothing here
  // ever read it — the column's first reader. Alcohol relaxes the upper
  // airway, and worse breathing after drinking is one of the better-evidenced
  // effects in sleep medicine; unlike HRV it is also a number people have
  // never seen moved by their own behaviour, because nothing ever showed them.
  const alcoholBreathing = new Split()
  for (const d of days) {
    const drank = drankDay(d)
    if (drank == null) continue
    const next = byDate[nextDateStr(d.date)]
    if (next?.breathingDisturbance != null) alcoholBreathing.add(drank, next.breathingDisturbance)
  }
  const ins_alcohol_breathing = compareGroups({
    id: "alcohol_breathing", category: "recovery", emoji: "🫁", title: "Alcohol & Breathing During Sleep",
    highGroupLabel: "nights after a drink", lowGroupLabel: "sober nights",
    series: alcoholBreathing,
    // A disturbance index: more of it is worse, so a rise must read as a loss.
    higherIsBetter: false,
    findingTemplate: (h, l) => byDirection(h, l, {
      higher: `Nights after a drink, breathing disturbances index at ${h} vs ${l} on sober nights`,
      lower: `Nights after a drink, breathing disturbances index lower — ${h} vs ${l} on sober nights`,
      same: `Drinking doesn't show up in your sleep breathing — ${h} vs ${l}`,
    }),
  })
  if (ins_alcohol_breathing) { ins_alcohol_breathing.coverage = coverageNote("a drink"); insights.push(ins_alcohol_breathing) }

  // 6a/6b. Sleep duration & alcohol → next-day resting HR
  const sleepRhr = new Split()
  const alcoholRhrDrinkSplit = new Split()
  for (const d of days) {
    // Resting HR on record D was measured during the night record D
    // describes — the same night as its sleep duration, not the one after.
    if (d.sleepDuration != null && d.restingHR != null) {
      if (d.sleepDuration >= 7) sleepRhr.add(true, d.restingHR)
      else sleepRhr.add(false, d.restingHR)
    }
    const next = tonight(d)
    if (!next || next.restingHR == null) continue
    // A ring record is not a log: a day with a night's data and nothing
    // typed used to count as sober here. Same gate as the sleep panel.
    const drank = drankDay(d)
    if (drank != null) alcoholRhrDrinkSplit.add(drank, next.restingHR)
  }
  const ins_sleep_rhr = compareGroups({
    id: "sleep_resting_hr", category: "recovery", emoji: "❤️", title: "Sleep Duration & Resting Heart Rate",
    highGroupLabel: "nights of 7h+", lowGroupLabel: "nights under 7h",
    series: sleepRhr, higherIsBetter: false,
    findingTemplate: (h, l) =>
      `After 7h+ sleep, your resting heart rate averages ${h} bpm; after a shorter night, ${l} bpm`,
  })
  if (ins_sleep_rhr) insights.push(ins_sleep_rhr)
  const ins_alcohol_rhr = compareGroups({
    id: "alcohol_resting_hr", category: "recovery", emoji: "🍷", title: "Alcohol & Resting Heart Rate",
    highGroupLabel: "days with a drink", lowGroupLabel: "days without",
    series: alcoholRhrDrinkSplit, higherIsBetter: false,
    findingTemplate: (h, l) =>
      h > l
        ? `After drinking, your resting HR rises to ${h} bpm vs ${l} bpm on sober nights`
        : `Drinking days don't elevate your resting HR — ${h} bpm vs ${l} bpm`,
  })
  if (ins_alcohol_rhr) insights.push(ins_alcohol_rhr)

  // 6c. Activity (steps) → that-night sleep & next-day readiness
  const STEP_HIGH = 8000
  const activeSleep = new Split()
  const activeReadiness = new Split()
  for (const d of days) {
    if (d.steps == null) continue
    const isActive = d.steps >= STEP_HIGH
    const next = tonight(d)
    const sv = sleepOut(next); if (sv != null) { if (isActive) activeSleep.add(true, sv); else activeSleep.add(false, sv) }
    const rv = recoveryOut(next); if (rv != null) { if (isActive) activeReadiness.add(true, rv); else activeReadiness.add(false, rv) }
  }
  const ins_active_sleep = compareGroups({
    id: "activity_sleep", category: "recovery", emoji: "🚶", title: "Activity Load & Sleep Quality",
    highGroupLabel: "active days (8k+ steps)", lowGroupLabel: "lower-activity days",
    series: activeSleep, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h > l
        ? `On active days (8k+ steps), your ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on quieter days`
        : `More steps don't improve your ${sleepOutLabel} — ${sleepOutFmt(h)} vs ${sleepOutFmt(l)}`,
  })
  if (ins_active_sleep) insights.push(ins_active_sleep)
  const ins_active_readiness = compareGroups({
    id: "activity_readiness", category: "recovery", emoji: "🔋", title: `Activity Load & Next-Day ${recoveryTitleLabel}`,
    highGroupLabel: "active days (8k+ steps)", lowGroupLabel: "lower-activity days",
    series: activeReadiness, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h >= l
        ? `After active days (8k+ steps), next-day ${recoveryOutLabel} averages ${h}; after quieter days, ${l}`
        : `After active days (8k+ steps), next-day ${recoveryOutLabel} drops to ${h}; after quieter days, ${l}`,
  })
  if (ins_active_readiness) insights.push(ins_active_readiness)

  // 6d. High stress → next-morning HRV
  // Oura's stress for day D is read from that day's heart rate and HRV, so it
  // is measured AFTER the HRV on record D. Joined to it, a poor night that
  // made the next day read as stressful was presented as stress lowering
  // HRV — cause and effect the wrong way round.
  const stressHrv = new Split()
  for (const d of days) {
    if (d.stressHighMin == null) continue
    const hrv = tonight(d)?.hrv
    if (hrv == null) continue
    stressHrv.add(d.stressHighMin >= cuts.stress.at, hrv)
  }
  const ins_stress_hrv = compareGroups({
    id: "stress_hrv", category: "recovery", emoji: "💓", title: "High Stress & Next-Morning HRV",
    highGroupLabel: stressLabel, lowGroupLabel: "calmer days",
    series: stressHrv, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h < l
        ? `After high-stress days, next-morning HRV averages ${h}ms vs ${l}ms after calmer days`
        : `High-stress days don't lower your next-morning HRV — ${h}ms vs ${l}ms`,
  })
  if (ins_stress_hrv) insights.push(ins_stress_hrv)

  // 6e. Caffeine → next-day readiness
  const caffeineReadiness = new Split()
  for (const d of days) {
    if (d.caffeineMg == null) continue
    const next = byDate[nextDateStr(d.date)]
    const rv = recoveryOut(next); if (rv == null) continue
    if (d.caffeineMg >= cuts.caffeine.at) caffeineReadiness.add(true, rv)
    else caffeineReadiness.add(false, rv)
  }
  const ins_caffeine_readiness = compareGroups({
    id: "caffeine_readiness", category: "recovery", emoji: "☕", title: `Caffeine & Next-Day ${recoveryTitleLabel}`,
    highGroupLabel: `${cafLabel} caffeine days`, lowGroupLabel: `${cafUnderLabel} days`,
    series: caffeineReadiness, higherIsBetter: true,
    findingTemplate: (h, l) => byDirection(h, l, {
      higher: `After ${cafLabel} caffeine, next-day ${recoveryOutLabel} runs higher — ${h} vs ${l} on lower-caffeine days`,
      lower: `After ${cafLabel} caffeine, next-day ${recoveryOutLabel} averages ${h} vs ${l} on lower-caffeine days`,
      same: `Higher caffeine days don't change your ${recoveryOutLabel} — ${h} vs ${l}`,
    }),
  })
  if (ins_caffeine_readiness) insights.push(ins_caffeine_readiness)

  // 7. Tag insights — top 5 most common tags
  const tagCounts: Record<string, number> = {}
  for (const d of days) {
    for (const tag of d.tags ?? []) tagCounts[tag] = (tagCounts[tag] ?? 0) + 1
  }
  const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([tag]) => tag)
  for (const tag of topTags) {
    const tagMood = new Split()
    const tagEnergy = new Split()
    for (const d of days) {
      const hasTag = (d.tags ?? []).includes(tag)
      if (d.mood != null) { if (hasTag) tagMood.add(true, d.mood); else tagMood.add(false, d.mood) }
      if (d.energy != null) { if (hasTag) tagEnergy.add(true, d.energy); else tagEnergy.add(false, d.energy) }
    }
    const safeTag = tag.toLowerCase().replace(/[^a-z0-9]/g, "_")
    const ins_tag_mood = compareGroups({
      id: `tag_${safeTag}_mood`, category: "tags", emoji: "🏷️", title: `"${tag}" Days & Mood`,
      highGroupLabel: `${tag} days`, lowGroupLabel: `non-${tag} days`,
      series: tagMood,
      findingTemplate: (h, l) => `On "${tag}" days, mood averages ${h} vs ${l} on other days`,
    })
    if (ins_tag_mood) insights.push(ins_tag_mood)
    const ins_tag_energy = compareGroups({
      id: `tag_${safeTag}_energy`, category: "tags", emoji: "⚡", title: `"${tag}" Days & Energy`,
      highGroupLabel: `${tag} days`, lowGroupLabel: `non-${tag} days`,
      series: tagEnergy,
      findingTemplate: (h, l) => `On "${tag}" days, morning energy averages ${h} vs ${l} on other days`,
    })
    if (ins_tag_energy) insights.push(ins_tag_energy)
  }

  // 8. Weather
  const daysWithWeather = days.filter(d => d.precipMm != null || d.tempMaxC != null)
  if (daysWithWeather.length >= 10) {
    const rainSleepSplit = new Split()
    const rainMoodSplit = new Split()
    for (const d of daysWithWeather) {
      if (d.precipMm == null) continue
      const isRainy = d.precipMm > 1
      const next = tonight(d)
      const sv = sleepOut(next); if (sv != null) { if (isRainy) rainSleepSplit.add(true, sv); else rainSleepSplit.add(false, sv) }
      if (next?.mood != null) { if (isRainy) rainMoodSplit.add(true, next.mood); else rainMoodSplit.add(false, next.mood) }
    }
    const ins_rain_sleep = compareGroups({
      id: "rain_sleep", category: "tags", emoji: "🌧️", title: "Rainy Days & Sleep Quality",
      highGroupLabel: "rainy days", lowGroupLabel: "dry days",
      series: rainSleepSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h > l
          ? `You sleep better on rainy nights — sleep score ${h} vs ${l} on dry nights`
          : `Rainy nights don't improve sleep — score ${h} vs ${l} on dry nights`,
    })
    if (ins_rain_sleep) insights.push(ins_rain_sleep)
    const ins_rain_mood = compareGroups({
      id: "rain_mood", category: "tags", emoji: "⛅", title: "Weather & Morning Mood",
      highGroupLabel: "rainy days", lowGroupLabel: "dry days",
      // Mood is higher-is-better; the flag said otherwise and inverted the sign.
      series: rainMoodSplit, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After rainy days, morning mood runs higher — ${h} vs ${l} after dry days`,
        lower: `After rainy days, morning mood averages ${h} vs ${l} after dry days`,
        same: `Rainy days don't change your mood — ${h} vs ${l} on dry days`,
      }),
    })
    if (ins_rain_mood) insights.push(ins_rain_mood)
    const hotStepsSplit = new Split()
    for (const d of daysWithWeather) {
      if (d.tempMaxC == null || d.steps == null) continue
      if (d.tempMaxC >= cuts.heat.at) hotStepsSplit.add(true, d.steps)
      else hotStepsSplit.add(false, d.steps)
    }
    const ins_heat_steps = compareGroups({
      id: "heat_steps", category: "tags", emoji: "🌡️", title: "Hot Days & Step Count",
      highGroupLabel: `hot days (${heatLabel})`, lowGroupLabel: "cooler days",
      series: hotStepsSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h > l
          ? `You walk more on hot days — ${Math.round(h).toLocaleString()} steps vs ${Math.round(l).toLocaleString()} on cooler days`
          : `You walk more on cooler days — ${Math.round(l).toLocaleString()} steps vs ${Math.round(h).toLocaleString()} when it's hot`,
    })
    if (ins_heat_steps) insights.push(ins_heat_steps)
  }

  // 9. Screen time → sleep & next-day energy/mood/readiness
  const screenVals = days.filter(d => d.screenTimeMin != null).map(d => d.screenTimeMin!)
  if (screenVals.length >= 10) {
    const screenMedian = median(screenVals)
    const fmtH = (min: number) => (min >= 60 ? `${(min / 60).toFixed(1)}h` : `${Math.round(min)}m`)
    const screenSleep = new Split()
    const screenEnergy = new Split()
    const screenMood = new Split()
    const screenReadiness = new Split()
    for (const d of days) {
      if (d.screenTimeMin == null) continue
      const isHigh = d.screenTimeMin >= screenMedian
      const next = tonight(d)
      const sv = sleepOut(next); if (sv != null) { if (isHigh) screenSleep.add(true, sv); else screenSleep.add(false, sv) }
      if (next?.energy != null) { if (isHigh) screenEnergy.add(true, next.energy); else screenEnergy.add(false, next.energy) }
      if (next?.mood != null) { if (isHigh) screenMood.add(true, next.mood); else screenMood.add(false, next.mood) }
      const rv = recoveryOut(next); if (rv != null) { if (isHigh) screenReadiness.add(true, rv); else screenReadiness.add(false, rv) }
    }
    const ins_screen_sleep = compareGroups({
      id: "screen_sleep", category: "screen", emoji: "📱", title: "Screen Time & Sleep Quality",
      highGroupLabel: `high screen days (${fmtH(screenMedian)}+)`, lowGroupLabel: "lower screen days",
      series: screenSleep, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h < l
          ? `On high screen-time days (${fmtH(screenMedian)}+), your sleep score averages ${h} vs ${l} on lighter days`
          : `More screen time doesn't hurt your sleep score — ${h} vs ${l}`,
    })
    if (ins_screen_sleep) insights.push(ins_screen_sleep)
    const ins_screen_energy = compareGroups({
      id: "screen_energy", category: "screen", emoji: "🔌", title: "Screen Time & Next-Day Energy",
      highGroupLabel: `high screen days (${fmtH(screenMedian)}+)`, lowGroupLabel: "lower screen days",
      series: screenEnergy, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After high screen-time days, next-day energy runs higher — ${h} vs ${l} after lighter days`,
        lower: `After high screen-time days, next-day energy averages ${h} vs ${l} after lighter days`,
        same: `Screen time doesn't change your next-day energy — ${h} vs ${l}`,
      }),
    })
    if (ins_screen_energy) insights.push(ins_screen_energy)
    const ins_screen_mood = compareGroups({
      id: "screen_mood", category: "screen", emoji: "🙂", title: "Screen Time & Next-Day Mood",
      highGroupLabel: `high screen days (${fmtH(screenMedian)}+)`, lowGroupLabel: "lower screen days",
      series: screenMood, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After high screen-time days, next-day mood runs higher — ${h} vs ${l} after lighter days`,
        lower: `After high screen-time days, next-day mood averages ${h} vs ${l} after lighter days`,
        same: `Screen time doesn't change your next-day mood — ${h} vs ${l}`,
      }),
    })
    if (ins_screen_mood) insights.push(ins_screen_mood)
    const ins_screen_readiness = compareGroups({
      id: "screen_readiness", category: "screen", emoji: "🔋", title: "Screen Time & Next-Day Readiness",
      highGroupLabel: `high screen days (${fmtH(screenMedian)}+)`, lowGroupLabel: "lower screen days",
      series: screenReadiness, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After high screen-time days, next-day readiness runs higher — ${h} vs ${l}`,
        lower: `After high screen-time days, next-day readiness averages ${h} vs ${l}`,
        same: `Screen time doesn't change your next-day readiness — ${h} vs ${l}`,
      }),
    })
    if (ins_screen_readiness) insights.push(ins_screen_readiness)
  }

  // 10. Wake time (first phone unlock) → morning energy & mood
  const wakeVals = days.filter(d => d.firstUnlockMin != null).map(d => d.firstUnlockMin!)
  if (wakeVals.length >= 10) {
    const wakeMedian = median(wakeVals)
    const fmtClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.round(min % 60)).padStart(2, "0")}`
    const earlyEnergySplit = new Split()
    const earlyMoodSplit = new Split()
    for (const d of days) {
      if (d.firstUnlockMin == null) continue
      const isEarly = d.firstUnlockMin < wakeMedian
      if (d.energy != null) { if (isEarly) earlyEnergySplit.add(true, d.energy); else earlyEnergySplit.add(false, d.energy) }
      if (d.mood != null) { if (isEarly) earlyMoodSplit.add(true, d.mood); else earlyMoodSplit.add(false, d.mood) }
    }
    const ins_wake_energy = compareGroups({
      id: "wake_energy", category: "screen", emoji: "🌅", title: "Wake Time & Morning Energy",
      highGroupLabel: `early starts (before ${fmtClock(wakeMedian)})`, lowGroupLabel: "later starts",
      series: earlyEnergySplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h > l
          ? `On days you reach for your phone before ${fmtClock(wakeMedian)}, morning energy averages ${h} vs ${l} on later starts`
          : `Earlier starts don't boost your energy — ${h} vs ${l} on later starts`,
    })
    if (ins_wake_energy) insights.push(ins_wake_energy)
    const ins_wake_mood = compareGroups({
      id: "wake_mood", category: "screen", emoji: "☀️", title: "Wake Time & Morning Mood",
      highGroupLabel: `early starts (before ${fmtClock(wakeMedian)})`, lowGroupLabel: "later starts",
      series: earlyMoodSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h > l
          ? `On earlier starts (before ${fmtClock(wakeMedian)}), morning mood averages ${h} vs ${l} on later starts`
          : `Earlier starts don't lift your mood — ${h} vs ${l} on later starts`,
    })
    if (ins_wake_mood) insights.push(ins_wake_mood)
  }

  // 10b. Phone in bed → the night it happened in, and the morning after.
  // The phone has described its nights since 3.4.2 (pickups after 22:00,
  // the quiet gap); this is the first time anything asks whether those
  // pickups COST anything. Same-day join on both: the sleep score on record
  // D and the check-in energy on morning D both describe the night the
  // pickups happened in. The median split is the user's own — "many
  // pickups" on a doomscroller and on an ascetic are different numbers.
  const pickupVals = days.filter(d => d.nightPickups != null).map(d => d.nightPickups!)
  if (pickupVals.length >= 10) {
    const pickupMedian = Math.max(1, median(pickupVals))
    const pickupSleepSplit = new Split()
    const pickupEnergySplit = new Split()
    for (const d of days) {
      if (d.nightPickups == null) continue // absent night, not a quiet one
      const busy = d.nightPickups >= pickupMedian && d.nightPickups > 0
      if (d.sleepScore != null) pickupSleepSplit.add(busy, d.sleepScore)
      if (d.energy != null) pickupEnergySplit.add(busy, d.energy)
    }
    const ins_pickups_sleep = compareGroups({
      id: "phone_pickups_sleep", category: "screen", emoji: "📱", title: "Phone In Bed & Sleep",
      highGroupLabel: `nights with ${pickupMedian}+ pickups after 22:00`, lowGroupLabel: "quieter evenings",
      series: pickupSleepSplit, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        lower: `Nights you pick the phone up ${pickupMedian}+ times after 22:00 score ${h}; quieter evenings, ${l}`,
        higher: `Nights with ${pickupMedian}+ late pickups actually score higher — ${h} vs ${l} on quieter evenings`,
        same: `Evening phone pickups don't show up in your sleep score — ${h} vs ${l}`,
      }),
    })
    if (ins_pickups_sleep) insights.push(ins_pickups_sleep)
    const ins_pickups_energy = compareGroups({
      id: "phone_pickups_energy", category: "screen", emoji: "🔋", title: "Phone In Bed & Morning Energy",
      highGroupLabel: `nights with ${pickupMedian}+ pickups after 22:00`, lowGroupLabel: "quieter evenings",
      series: pickupEnergySplit, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        lower: `Mornings after ${pickupMedian}+ late pickups, energy averages ${h} vs ${l} after quieter evenings`,
        higher: `Mornings after ${pickupMedian}+ late pickups, energy is actually higher — ${h} vs ${l}`,
        same: `Late pickups don't dent your morning energy — ${h} vs ${l}`,
      }),
    })
    if (ins_pickups_energy) insights.push(ins_pickups_energy)
  }

  // 11. Calendar load → sleep & next-day energy/mood (busy vs quiet days)
  const loadVals = days.filter(d => d.eventCount != null).map(d => d.eventCount!)
  if (loadVals.length >= 10) {
    const loadMedian = Math.max(1, median(loadVals))
    const busySleepSplit = new Split()
    const busyEnergySplit = new Split()
    const busyMoodSplit = new Split()
    for (const d of days) {
      if (d.eventCount == null && !calendarCovers(d.date)) continue // unknown, not quiet
      const load = d.eventCount ?? 0
      const isBusy = load >= loadMedian && load > 0
      const next = tonight(d)
      const sv = sleepOut(next); if (sv != null) { if (isBusy) busySleepSplit.add(true, sv); else busySleepSplit.add(false, sv) }
      if (next?.energy != null) { if (isBusy) busyEnergySplit.add(true, next.energy); else busyEnergySplit.add(false, next.energy) }
      if (next?.mood != null) { if (isBusy) busyMoodSplit.add(true, next.mood); else busyMoodSplit.add(false, next.mood) }
    }
    const ins_load_sleep = compareGroups({
      id: "calendar_load_sleep", category: "calendar", emoji: "🗓️", title: "Busy Days & Sleep",
      highGroupLabel: `busy days (${loadMedian}+ events)`, lowGroupLabel: "quieter days",
      series: busySleepSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h < l
          ? `On busier days (${loadMedian}+ events), your sleep score averages ${h} vs ${l} on quieter days`
          : `A packed calendar doesn't hurt your sleep — ${h} vs ${l}`,
    })
    if (ins_load_sleep) insights.push(ins_load_sleep)
    const ins_load_energy = compareGroups({
      id: "calendar_load_energy", category: "calendar", emoji: "🗓️", title: "Busy Days & Next-Day Energy",
      highGroupLabel: `busy days (${loadMedian}+ events)`, lowGroupLabel: "quieter days",
      series: busyEnergySplit, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After busy days, next-day energy runs higher — ${h} vs ${l} after quieter ones`,
        lower: `After busy days, next-day energy averages ${h} vs ${l} after quieter ones`,
        same: `Busy days don't change your next-day energy — ${h} vs ${l}`,
      }),
    })
    if (ins_load_energy) insights.push(ins_load_energy)
    const ins_load_mood = compareGroups({
      id: "calendar_load_mood", category: "calendar", emoji: "🗓️", title: "Busy Days & Next-Day Mood",
      highGroupLabel: `busy days (${loadMedian}+ events)`, lowGroupLabel: "quieter days",
      series: busyMoodSplit, higherIsBetter: true,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After busy days, next-day mood runs higher — ${h} vs ${l} after quieter ones`,
        lower: `After busy days, next-day mood averages ${h} vs ${l} after quieter ones`,
        same: `Busy days don't change your next-day mood — ${h} vs ${l}`,
      }),
    })
    if (ins_load_mood) insights.push(ins_load_mood)
  }

  // 12. Per-activity — auto-discover recurring event titles (e.g. "Záhrada")
  // and compare days that have them vs days that don't. No hardcoded keywords:
  // the activities surface from whatever recurs on your own calendar.
  const dayCountByTitle = new Map<string, number>()
  for (const d of days) {
    for (const t of new Set((d.eventTitles ?? []).filter(Boolean))) {
      dayCountByTitle.set(t, (dayCountByTitle.get(t) ?? 0) + 1)
    }
  }
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x"
  const frequentTitles = [...dayCountByTitle.entries()]
    .filter(([t, n]) => t.length >= 2 && n >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t]) => t)
  for (const title of frequentTitles) {
    const withStepsSplit = new Split()
    const withEnergySplit = new Split()
    for (const d of days) {
      const has = (d.eventTitles ?? []).some(t => t === title)
      if (d.steps != null) { if (has) withStepsSplit.add(true, d.steps); else withStepsSplit.add(false, d.steps) }
      const next = byDate[nextDateStr(d.date)]
      if (next?.energy != null) { if (has) withEnergySplit.add(true, next.energy); else withEnergySplit.add(false, next.energy) }
    }
    const ins_act_steps = compareGroups({
      id: `calendar_${slug(title)}_steps`, category: "calendar", emoji: "📅", title: `"${title}" days & Steps`,
      highGroupLabel: `"${title}" days`, lowGroupLabel: "other days",
      series: withStepsSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        `You average ${Math.round(h).toLocaleString()} steps on "${title}" days; ${Math.round(l).toLocaleString()} on other days`,
    })
    if (ins_act_steps) insights.push(ins_act_steps)
    const ins_act_energy = compareGroups({
      id: `calendar_${slug(title)}_energy`, category: "calendar", emoji: "📅", title: `"${title}" days & Next-Day Energy`,
      highGroupLabel: `"${title}" days`, lowGroupLabel: "other days",
      series: withEnergySplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h > l
          ? `The day after "${title}", energy averages ${h} vs ${l} otherwise`
          : `"${title}" days don't lift your next-day energy — ${h} vs ${l}`,
    })
    if (ins_act_energy) insights.push(ins_act_energy)
  }

  // 13. Food (photo-logged meals) — timing, protein, calories, sugar
  const foodDays = days.filter(d => d.calories != null)
  if (foodDays.length >= 10) {
    // 13a. Late eating → that night's sleep
    const LATE_MEAL_MIN = 20 * 60
    const lateSleepSplit = new Split()
    for (const d of foodDays) {
      if (d.lastMealMin == null) continue
      const night = byDate[nextDateStr(d.date)]
      const sv = sleepOut(night); if (sv == null) continue
      if (d.lastMealMin >= LATE_MEAL_MIN) lateSleepSplit.add(true, sv)
      else lateSleepSplit.add(false, sv)
    }
    const ins_late_meal = compareGroups({
      id: "food_late_meal_sleep", category: "food", emoji: "🌙", title: "Late Meals & Sleep Quality",
      highGroupLabel: "last meal after 20:00", lowGroupLabel: "earlier dinners",
      series: lateSleepSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h < l
          ? `When your last meal is after 20:00, that night's ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} after earlier dinners`
          : `Late dinners don't hurt your sleep — ${sleepOutLabel} ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} after earlier meals`,
    })
    if (ins_late_meal) insights.push(ins_late_meal)

    // 13b. Protein → next-day energy
    const proteinVals = foodDays.filter(d => d.proteinG != null).map(d => d.proteinG!)
    if (proteinVals.length >= 10) {
      const proteinMedian = median(proteinVals)
      const highProtEnergySplit = new Split()
      for (const d of foodDays) {
        if (d.proteinG == null) continue
        const next = byDate[nextDateStr(d.date)]
        if (next?.energy == null) continue
        if (d.proteinG >= proteinMedian) highProtEnergySplit.add(true, next.energy)
        else highProtEnergySplit.add(false, next.energy)
      }
      const ins_protein_energy = compareGroups({
        id: "food_protein_energy", category: "food", emoji: "🥩", title: "Protein & Next-Day Energy",
        highGroupLabel: `${Math.round(proteinMedian)}g+ protein days`, lowGroupLabel: "lower-protein days",
        series: highProtEnergySplit,
        findingTemplate: (h, l) => byDirection(h, l, {
          higher: `After higher-protein days (${Math.round(proteinMedian)}g+), morning energy averages ${h} vs ${l}`,
          lower: `After higher-protein days (${Math.round(proteinMedian)}g+), morning energy runs lower — ${h} vs ${l}`,
          same: `More protein doesn't move your morning energy — ${h} vs ${l}`,
        }),
      })
      if (ins_protein_energy) insights.push(ins_protein_energy)
    }

    // 13c. Calories → that night's sleep
    const calMedian = median(foodDays.map(d => d.calories!))
    const highCalSleepSplit = new Split()
    for (const d of foodDays) {
      const night = byDate[nextDateStr(d.date)]
      const sv = sleepOut(night); if (sv == null) continue
      if (d.calories! >= calMedian) highCalSleepSplit.add(true, sv)
      else highCalSleepSplit.add(false, sv)
    }
    const ins_cal_sleep = compareGroups({
      id: "food_calories_sleep", category: "food", emoji: "🔥", title: "Calorie Load & Sleep Quality",
      highGroupLabel: `${Math.round(calMedian)}+ kcal days`, lowGroupLabel: "lighter days",
      series: highCalSleepSplit, higherIsBetter: true,
      findingTemplate: (h, l) =>
        h < l
          ? `After heavier days (${Math.round(calMedian)}+ kcal), ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} after lighter days`
          : `Bigger eating days don't hurt your sleep — ${sleepOutFmt(h)} vs ${sleepOutFmt(l)}`,
    })
    if (ins_cal_sleep) insights.push(ins_cal_sleep)

    // 13d. Sugar → next-day energy & mood
    const sugarVals = foodDays.filter(d => d.sugarG != null).map(d => d.sugarG!)
    if (sugarVals.length >= 10) {
      const sugarMedian = median(sugarVals)
      const highSugarEnergySplit = new Split()
      const highSugarMoodSplit = new Split()
      for (const d of foodDays) {
        if (d.sugarG == null) continue
        const next = byDate[nextDateStr(d.date)]
        if (!next) continue
        const isHigh = d.sugarG >= sugarMedian
        if (next.energy != null) { if (isHigh) highSugarEnergySplit.add(true, next.energy); else highSugarEnergySplit.add(false, next.energy) }
        if (next.mood != null) { if (isHigh) highSugarMoodSplit.add(true, next.mood); else highSugarMoodSplit.add(false, next.mood) }
      }
      const ins_sugar_energy = compareGroups({
        id: "food_sugar_energy", category: "food", emoji: "🍬", title: "Sugar & Next-Day Energy",
        highGroupLabel: `${Math.round(sugarMedian)}g+ sugar days`, lowGroupLabel: "lower-sugar days",
        series: highSugarEnergySplit,
        findingTemplate: (h, l) => byDirection(h, l, {
          higher: `After higher-sugar days (${Math.round(sugarMedian)}g+), morning energy runs higher — ${h} vs ${l}`,
          lower: `After higher-sugar days (${Math.round(sugarMedian)}g+), morning energy averages ${h} vs ${l}`,
          same: `Sugar days don't change your next-day energy — ${h} vs ${l}`,
        }),
      })
      if (ins_sugar_energy) insights.push(ins_sugar_energy)
      const ins_sugar_mood = compareGroups({
        id: "food_sugar_mood", category: "food", emoji: "🍭", title: "Sugar & Next-Day Mood",
        highGroupLabel: `${Math.round(sugarMedian)}g+ sugar days`, lowGroupLabel: "lower-sugar days",
        series: highSugarMoodSplit,
        findingTemplate: (h, l) => byDirection(h, l, {
          higher: `After higher-sugar days (${Math.round(sugarMedian)}g+), morning mood runs higher — ${h} vs ${l}`,
          lower: `After higher-sugar days (${Math.round(sugarMedian)}g+), morning mood averages ${h} vs ${l}`,
          same: `Sugar days don't change your next-day mood — ${h} vs ${l}`,
        }),
      })
      if (ins_sugar_mood) insights.push(ins_sugar_mood)
    }
  }

  // 14. Hydration → next-day energy & readiness (the app has always tracked
  // water; this is the first time it checks whether it matters)
  const hydratedEnergySplit = new Split()
  const hydratedReadinessSplit = new Split()
  for (const d of days) {
    if (d.waterMl == null) continue
    const next = byDate[nextDateStr(d.date)]
    if (!next) continue
    const hydrated = d.waterMl >= cuts.water.at
    if (next.energy != null) { if (hydrated) hydratedEnergySplit.add(true, next.energy); else hydratedEnergySplit.add(false, next.energy) }
    const rv = recoveryOut(next); if (rv != null) { if (hydrated) hydratedReadinessSplit.add(true, rv); else hydratedReadinessSplit.add(false, rv) }
  }
  const ins_water_energy = compareGroups({
    id: "water_energy", category: "food", emoji: "💧", title: "Hydration & Next-Day Energy",
    highGroupLabel: `${waterLabel}+ water days`, lowGroupLabel: `under ${waterLabel} days`,
    series: hydratedEnergySplit,
    findingTemplate: (h, l) => byDirection(h, l, {
      higher: `After ${waterLabel}+ water days, morning energy averages ${h} vs ${l} after drier days`,
      lower: `After ${waterLabel}+ water days, morning energy runs lower — ${h} vs ${l} after drier days`,
      same: `Hitting ${waterLabel} doesn't move your morning energy — ${h} vs ${l}`,
    }),
  })
  if (ins_water_energy) insights.push(ins_water_energy)
  const ins_water_readiness = compareGroups({
    id: "water_readiness", category: "food", emoji: "🚰", title: "Hydration & Next-Day Readiness",
    highGroupLabel: `${waterLabel}+ water days`, lowGroupLabel: `under ${waterLabel} days`,
    series: hydratedReadinessSplit,
    findingTemplate: (h, l) => byDirection(h, l, {
      higher: `After ${waterLabel}+ water days, next-day readiness averages ${h} vs ${l}`,
      lower: `After ${waterLabel}+ water days, next-day readiness runs lower — ${h} vs ${l}`,
      same: `Hydration doesn't show up in your readiness — ${h} vs ${l}`,
    }),
  })
  if (ins_water_readiness) insights.push(ins_water_readiness)

  // 15. Supplements (Oura tags) → next-morning sleep score & HRV. Evening
  // supplements affect the night that follows, so both use the next day's
  // recordings. Auto-discovers whatever the user actually takes.
  const suppDayCount = new Map<string, number>()
  for (const d of days) {
    for (const s of d.supplements ?? []) suppDayCount.set(s, (suppDayCount.get(s) ?? 0) + 1)
  }
  const topSupps = [...suppDayCount.entries()]
    .filter(([, n]) => n >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([s]) => s)
  const suppSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "x"

  // Presence isn't binary for anything with a long half-life. Elicea sits at
  // ~30 h and Mirzaten ~26 h, so the night after one missed dose still has
  // most of the drug on board — calling that an "off" day compares a
  // three-quarters-medicated night against a fully-medicated one and finds
  // nothing. Where the half-life is known, days are scored by how much is
  // estimated to still be circulating (a dose decayed across the preceding
  // days) and split at the median, which turns a real multi-day gap into a
  // genuine off-period and leaves single misses where they belong: mostly on.
  // Substances without a meaningful single half-life — vitamin D, omega-3,
  // anything stored — keep the honest binary comparison.
  const RESIDUAL_LOOKBACK_DAYS = 10
  const NEGLIGIBLE_LEVEL = 0.15 // in dose-units; below this it's effectively gone

  function residualLevels(supp: string, halfLifeH: number): number[] {
    return days.map((_, i) => {
      let level = 0
      for (let back = 0; back <= RESIDUAL_LOOKBACK_DAYS && i - back >= 0; back++) {
        if ((days[i - back].supplements ?? []).includes(supp)) {
          level += Math.pow(0.5, (back * 24) / halfLifeH)
        }
      }
      return level
    })
  }

  for (const supp of topSupps) {
    const halfLifeH = supplementInfoFor(supp)?.halfLifeH
    let onBoard: (dayIndex: number) => boolean = () => false
    // The chip keeps "still on board" verbatim: experiment-suggest.ts reads it
    // to recognise a half-life model and decline to propose an experiment on a
    // prescription. Changing that string silently re-enables those.
    let highLabel: GroupLabel = { chip: `${supp} days`, phrase: supp }
    let lowLabel: GroupLabel = { chip: `days without ${supp}`, phrase: `no ${supp}` }
    let levelBased = false

    if (halfLifeH) {
      const levels = residualLevels(supp, halfLifeH)
      const sorted = [...levels].sort((a, b) => a - b)
      const lowQ = sorted[Math.floor(sorted.length * 0.25)]
      const highQ = sorted[Math.floor(sorted.length * 0.75)]
      // Only worth doing when the level actually varies — someone with perfect
      // adherence has no off-period to compare against, and splitting a flat
      // line at its median just manufactures two identical groups.
      if (highQ > Math.max(lowQ * 1.5, NEGLIGIBLE_LEVEL)) {
        const cut = Math.max(median(levels), NEGLIGIBLE_LEVEL)
        onBoard = i => levels[i] >= cut
        highLabel = { chip: `${supp} still on board`, phrase: `${supp} still in your system` }
        lowLabel = { chip: `after it cleared`, phrase: "none left" }
        levelBased = true
      }
    }
    if (!levelBased) {
      onBoard = i => (days[i].supplements ?? []).includes(supp)
    }

    const withSleepSplit = new Split()
    const withHrvSplit = new Split()
    const withDeepSplit = new Split()
    const withRemSplit = new Split()
    for (let i = 0; i < days.length; i++) {
      const d = days[i]
      const took = onBoard(i)
      const next = byDate[nextDateStr(d.date)]
      if (!next) continue
      const sv = sleepOut(next); if (sv != null) { if (took) withSleepSplit.add(true, sv); else withSleepSplit.add(false, sv) }
      if (next.hrv != null) { if (took) withHrvSplit.add(true, next.hrv); else withHrvSplit.add(false, next.hrv) }
      if (next.deepSleepMin != null) { if (took) withDeepSplit.add(true, next.deepSleepMin); else withDeepSplit.add(false, next.deepSleepMin) }
      if (next.remSleepMin != null) { if (took) withRemSplit.add(true, next.remSleepMin); else withRemSplit.add(false, next.remSleepMin) }
    }
    const ins_supp_sleep = compareGroups({
      id: `supplement_${suppSlug(supp)}_sleep`, category: "supplements", emoji: "💊", title: `${supp} & Sleep Quality`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: withSleepSplit,
      findingTemplate: (h, l, lab) =>
        `Nights with ${lab.high} score ${h}; nights with ${lab.low}, ${l}`,
    })
    if (ins_supp_sleep) insights.push(ins_supp_sleep)
    const ins_supp_hrv = compareGroups({
      id: `supplement_${suppSlug(supp)}_hrv`, category: "supplements", emoji: "💓", title: `${supp} & HRV`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: withHrvSplit,
      findingTemplate: (h, l, lab) =>
        `Mornings after a night with ${lab.high}, HRV averages ${h}ms; with ${lab.low}, ${l}ms`,
    })
    if (ins_supp_hrv) insights.push(ins_supp_hrv)

    // Sleep architecture, not just the score. Sedatives are the reason this
    // matters: several of them buy sleep *time* while cutting deep and REM,
    // so a night can feel fine, score fine, and still leave the restorative
    // stages short. The stage minutes are the only place that shows up.
    const ins_supp_deep = compareGroups({
      id: `supplement_${suppSlug(supp)}_deep`, category: "supplements", emoji: "🌊", title: `${supp} & Deep Sleep`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: withDeepSplit,
      findingTemplate: (h, l, lab) =>
        `Nights with ${lab.high} give ${Math.round(h)}min of deep sleep; nights with ${lab.low}, ${Math.round(l)}min`,
    })
    if (ins_supp_deep) insights.push(ins_supp_deep)
    const ins_supp_rem = compareGroups({
      id: `supplement_${suppSlug(supp)}_rem`, category: "supplements", emoji: "🌀", title: `${supp} & REM Sleep`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: withRemSplit,
      findingTemplate: (h, l, lab) =>
        `Nights with ${lab.high} give ${Math.round(h)}min of REM; nights with ${lab.low}, ${Math.round(l)}min`,
    })
    if (ins_supp_rem) insights.push(ins_supp_rem)
  }

  // 15b. Interactions — the same substance on a drinking day vs a sober one.
  // Every other section compares "did X vs didn't"; this asks whether X lands
  // differently depending on what else was on board. Sedatives and alcohol are
  // the case that matters: both suppress the restorative stages, and the
  // pharmacology text can warn about it but only the user's own nights can
  // show it. Restricted to the three most-logged substances, and every cell
  // still has to clear the 5-day minimum, so it stays quiet until there's
  // genuinely enough overlap.
  const MODIFIERS: { key: string; label: string; test: (d: DayData) => boolean }[] = [
    { key: "alcohol",  label: "alcohol",          test: d => (d.alcoholG ?? 0) >= STANDARD_DRINK_G },
    { key: "caffeine", label: `${cafLabel} caffeine`, test: d => (d.caffeineMg ?? 0) >= cuts.caffeine.at },
  ]
  for (const supp of topSupps.slice(0, 3)) {
    for (const mod of MODIFIERS) {
      const bothSleepSplit = new Split()
      const bothDeepSplit = new Split()
      for (const d of days) {
        if (!(d.supplements ?? []).includes(supp)) continue // only that substance's days
        const next = byDate[nextDateStr(d.date)]
        if (!next) continue
        const alsoHad = mod.test(d)
        const sv = sleepOut(next); if (sv != null) { bothSleepSplit.add(alsoHad, sv) }
        if (next.deepSleepMin != null) { bothDeepSplit.add(alsoHad, next.deepSleepMin) }
      }
      const ins_int_sleep = compareGroups({
        id: `interaction_${suppSlug(supp)}_${mod.key}_sleep`, category: "interactions", emoji: "🔀",
        title: `${supp} + ${mod.label} & Sleep`,
        highGroupLabel: `${supp} + ${mod.label}`, lowGroupLabel: `${supp} alone`,
        series: bothSleepSplit,
        findingTemplate: (h, l) =>
          `${supp} nights with ${mod.label} score ${h}; ${supp} nights without, ${l}`,
      })
      if (ins_int_sleep) insights.push(ins_int_sleep)
      const ins_int_deep = compareGroups({
        id: `interaction_${suppSlug(supp)}_${mod.key}_deep`, category: "interactions", emoji: "🌊",
        title: `${supp} + ${mod.label} & Deep Sleep`,
        highGroupLabel: `${supp} + ${mod.label}`, lowGroupLabel: `${supp} alone`,
        series: bothDeepSplit,
        findingTemplate: (h, l) =>
          h < l
            ? `${supp} plus ${mod.label} leaves ${Math.round(h)}min of deep sleep vs ${Math.round(l)}min on ${supp} alone`
            : `Adding ${mod.label} to ${supp} doesn't cut your deep sleep — ${Math.round(h)}min vs ${Math.round(l)}min`,
      })
      if (ins_int_deep) insights.push(ins_int_deep)
    }
  }

  // 15c. Symptoms — the only section where the thing being explained is how the
  // user *felt* rather than what their body scored. Runs the other way round to
  // everything above: each symptom is the outcome, and the factors are the
  // suspects. A day with no entry for a symptom is a genuine zero, not missing
  // data — that's what makes "headache severity on drinking days vs sober days"
  // a fair comparison rather than one computed only over days it hurt. But only
  // from the day symptom logging began: before it, no entry is no tracking.
  const symptomDayCount = new Map<string, number>()
  for (const d of days) {
    for (const name of Object.keys(d.symptoms ?? {})) {
      symptomDayCount.set(name, (symptomDayCount.get(name) ?? 0) + 1)
    }
  }
  const topSymptoms = [...symptomDayCount.entries()]
    .filter(([, n]) => n >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([s]) => s)

  if (topSymptoms.length > 0) {
    // Suspects worth testing. Sleep and alcohol look at the *previous* day —
    // a hangover headache belongs to last night's drinking, not this morning's.
    // Three names each, because one could not do the job. `chip` heads the
    // stat column, `phrase` sits inside the finding, `short` goes in the title.
    //
    // The single `label` these replace was written as a sentence fragment and
    // then used everywhere, which produced "Headache runs at 2.4/5 150mg+
    // caffeine days" (no preposition, two numbers colliding) and — from the
    // branch that capitalised it into a subject — "The day after drinking
    // don't bring more headache", which was ungrammatical for five of the
    // eight suspects below.
    const SUSPECTS: {
      key: string
      chip: string
      phrase: string
      short: string
      test: (d: DayData, prev?: DayData) => boolean | null
    }[] = [
      { key: "alcohol", chip: "days after drinking", phrase: "the day after drinking", short: "drinking", test: (_d, prev) => (prev?.logged ? (prev.alcoholG ?? 0) >= STANDARD_DRINK_G : null) },
      { key: "caffeine", chip: `${cafLabel} caffeine days`, phrase: `on ${cafLabel} caffeine days`, short: "caffeine", test: d => d.caffeineMg != null ? d.caffeineMg >= cuts.caffeine.at : null },
      { key: "short_sleep", chip: "days after a short night", phrase: "after a night under 7h", short: "short sleep", test: d => d.sleepDuration != null ? d.sleepDuration < 7 : null },
      { key: "poor_sleep", chip: "days after a poor night", phrase: hasSleepScore ? "after a night scoring under 70" : "after a short night under 6.5h", short: "a poor night", test: d => hasSleepScore ? (d.sleepScore != null ? d.sleepScore < 70 : null) : (d.sleepDuration != null ? d.sleepDuration < 6.5 : null) },
      { key: "late_meal", chip: "days after a late dinner", phrase: "the day after a late dinner", short: "late dinners", test: (_d, prev) => prev?.lastMealMin != null ? prev.lastMealMin >= 20 * 60 : null },
      { key: "high_screen", chip: "days after heavy screen time", phrase: "the day after heavy screen time", short: "heavy screen time", test: (_d, prev) => prev?.screenTimeMin != null ? prev.screenTimeMin >= 300 : null },
      { key: "workout", chip: "days after training", phrase: "the day after training", short: "training", test: (_d, prev) => (prev && sourceCovers("workout", prev.date) ? (prev.workoutMin ?? 0) >= 20 : null) },
      // "less than 1.5L", not "under 1.5L" — "after under" stacks two prepositions.
      { key: "low_water", chip: "days after low water", phrase: "the day after less than 1.5L of water", short: "low water", test: (_d, prev) => prev?.waterMl != null ? prev.waterMl < 1500 : null },
      // A falling barometer is the classic self-reported migraine and
      // joint-pain trigger, and until 3.3.1 the app had no pressure to test
      // it with — WeatherLog carries the day-mean MSL pressure now, and the
      // phone's own barometer corroborates it later at finer grain. 4 hPa
      // between day MEANS is a real frontal passage: day-averaging flattens
      // the swings, so the intraday numbers the literature quotes (6–10 hPa)
      // would almost never trigger here. A fixed cut, like every other
      // suspect in this list — balancedCut() is for the family cuts, and can
      // take over once real data shows where this one's spread sits.
      { key: "pressure_drop", chip: "falling-pressure days", phrase: "on days the pressure fell", short: "falling pressure", test: (d, prev) => d.pressureMslHpa != null && prev?.pressureMslHpa != null ? prev.pressureMslHpa - d.pressureMslHpa >= 4 : null },
    ]

    const prevDateStr = (dateStr: string): string => {
      const dt = new Date(dateStr + "T12:00:00Z")
      dt.setUTCDate(dt.getUTCDate() - 1)
      return dt.toISOString().slice(0, 10)
    }

    for (const symptom of topSymptoms) {
      const symSlug = suppSlug(symptom)
      for (const suspect of SUSPECTS) {
        const exposedSplit = new Split()
        for (const d of days) {
          if (!sourceCovers("symptoms", d.date)) continue
          const severity = d.symptoms?.[symptom] ?? 0
          const prev = byDate[prevDateStr(d.date)]
          const verdict = suspect.test(d, prev)
          if (verdict == null) continue // that factor wasn't recorded — not a zero
          if (verdict) exposedSplit.add(true, severity); else exposedSplit.add(false, severity)
        }
        const ins_symptom = compareGroups({
          id: `symptom_${symSlug}_${suspect.key}`, category: "symptoms", emoji: "🩹",
          title: `${symptom} & ${suspect.short}`,
          highGroupLabel: { chip: suspect.chip, phrase: suspect.phrase },
          lowGroupLabel: "other days",
          series: exposedSplit,
          higherIsBetter: false, // more symptom is worse, so a rise reads as negative
          // One sentence. The old second branch existed to turn the label into
          // a subject, which is where the grammar broke; the two numbers say
          // which way it went without a clause claiming it.
          findingTemplate: (h, l, lab) =>
            `${symptom} runs at ${h}/5 ${lab.high}, and ${l}/5 otherwise`,
        })
        if (ins_symptom) insights.push(ins_symptom)
      }

      // Meds are suspects too — this is the side-effect question, and it's the
      // reason symptom tracking earns its place next to the pharmacology work.
      for (const supp of topSupps.slice(0, 3)) {
        const onDaysSplit = new Split()
        for (const d of days) {
          if (!sourceCovers("symptoms", d.date)) continue
          const severity = d.symptoms?.[symptom] ?? 0
          const took = (d.supplements ?? []).includes(supp)
          if (took) onDaysSplit.add(true, severity); else onDaysSplit.add(false, severity)
        }
        const ins_symptom_med = compareGroups({
          id: `symptom_${symSlug}_med_${suppSlug(supp)}`, category: "symptoms", emoji: "💊",
          title: `${symptom} & ${supp}`,
          highGroupLabel: `${supp} days`, lowGroupLabel: `days without it`,
          series: onDaysSplit,
          higherIsBetter: false,
          findingTemplate: (h, l) =>
            h > l
              ? `On ${supp} days, ${symptom.toLowerCase()} averages ${h}/5 vs ${l}/5 without it`
              : `${symptom} is no worse on ${supp} days — ${h}/5 vs ${l}/5`,
        })
        if (ins_symptom_med) insights.push(ins_symptom_med)
      }
    }
  }

  // 16. Workouts (Strava) — the classic wearable questions: does training help
  // you sleep, and what does it cost (or pay) in next-day recovery?
  const workoutSleepSplit = new Split()
  const workoutReadinessSplit = new Split()
  const workoutHrvSplit = new Split()
  for (const d of days) {
    // A day before Strava was linked is not a rest day. Those days are all
    // older than the covered ones, so counting them turns "training vs rest"
    // into "since I connected it vs before" — and the label still says
    // "rest days".
    if (!sourceCovers("workout", d.date)) continue
    const trained = (d.workoutMin ?? 0) >= 20
    const next = tonight(d)
    if (!next) continue
    const sv = sleepOut(next); if (sv != null) { if (trained) workoutSleepSplit.add(true, sv); else workoutSleepSplit.add(false, sv) }
    const rv = recoveryOut(next); if (rv != null) { if (trained) workoutReadinessSplit.add(true, rv); else workoutReadinessSplit.add(false, rv) }
    if (next.hrv != null) { if (trained) workoutHrvSplit.add(true, next.hrv); else workoutHrvSplit.add(false, next.hrv) }
  }
  const ins_workout_sleep = compareGroups({
    id: "workout_sleep", category: "fitness", emoji: "🏃", title: "Workouts & Sleep Quality",
    highGroupLabel: "workout days (20min+)", lowGroupLabel: "rest days",
    series: workoutSleepSplit, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h > l
        ? `On workout days, your ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on rest days`
        : `Workouts don't lift your ${sleepOutLabel} — ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on rest days`,
  })
  if (ins_workout_sleep) insights.push(ins_workout_sleep)
  const ins_workout_readiness = compareGroups({
    id: "workout_readiness", category: "fitness", emoji: "🔋", title: "Workouts & Next-Day Readiness",
    highGroupLabel: "workout days (20min+)", lowGroupLabel: "rest days",
    series: workoutReadinessSplit, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h >= l
        ? `After a workout, next-day readiness averages ${h}; after a rest day, ${l}`
        : `After a workout, next-day readiness drops to ${h}; after a rest day, ${l}`,
  })
  if (ins_workout_readiness) insights.push(ins_workout_readiness)
  const ins_workout_hrv = compareGroups({
    id: "workout_hrv", category: "fitness", emoji: "💓", title: "Workouts & Next-Day HRV",
    highGroupLabel: "workout days (20min+)", lowGroupLabel: "rest days",
    series: workoutHrvSplit, higherIsBetter: true,
    findingTemplate: (h, l) =>
      h >= l
        ? `Mornings after workouts, HRV averages ${h}ms vs ${l}ms after rest days`
        : `Mornings after workouts, HRV dips to ${h}ms vs ${l}ms after rest days`,
  })
  if (ins_workout_hrv) insights.push(ins_workout_hrv)

  // 17. Music (Last.fm) — ported from the /api/stats mini-engine so it reaches
  // the Insights page and the watch cron
  const listenVals = days.filter(d => d.listeningMin != null).map(d => d.listeningMin!)
  if (listenVals.length >= 10) {
    const listenMedian = median(listenVals)
    const musicMood = new Split()
    const musicSleep = new Split()
    const musicFocus = new Split()
    for (const d of days) {
      if (d.listeningMin == null) continue
      const isHigh = d.listeningMin >= listenMedian
      if (d.mood != null) { if (isHigh) musicMood.add(true, d.mood); else musicMood.add(false, d.mood) }
      const night = tonight(d)
      const sv = sleepOut(night); if (sv != null) { if (isHigh) musicSleep.add(true, sv); else musicSleep.add(false, sv) }
      if (d.focusMin != null) { if (isHigh) musicFocus.add(true, d.focusMin); else musicFocus.add(false, d.focusMin) }
    }
    const fmtListen = listenMedian >= 60 ? `${(listenMedian / 60).toFixed(1)}h` : `${Math.round(listenMedian)}min`
    const ins_music_mood = compareGroups({
      id: "music_mood", category: "music", emoji: "🎵", title: "Music & Mood",
      highGroupLabel: `heavy-listening days (${fmtListen}+)`, lowGroupLabel: "quieter days",
      series: musicMood,
      findingTemplate: (h, l) =>
        h > l
          ? `On heavy-listening days (${fmtListen}+), mood averages ${h} vs ${l} on quieter days`
          : `More music doesn't lift your mood — ${h} vs ${l} on quieter days`,
    })
    if (ins_music_mood) insights.push(ins_music_mood)
    const ins_music_sleep = compareGroups({
      id: "music_sleep", category: "music", emoji: "🎧", title: "Music & Sleep Quality",
      highGroupLabel: `heavy-listening days (${fmtListen}+)`, lowGroupLabel: "quieter days",
      series: musicSleep,
      findingTemplate: (h, l) =>
        h > l
          ? `On heavy-listening days, ${sleepOutLabel} averages ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on quieter days`
          : `Heavy-listening days link to a ${sleepOutLabel} of ${sleepOutFmt(h)} vs ${sleepOutFmt(l)} on quieter days`,
    })
    if (ins_music_sleep) insights.push(ins_music_sleep)
    const ins_music_focus = compareGroups({
      id: "music_focus", category: "music", emoji: "🎯", title: "Music & Focus Time",
      highGroupLabel: `heavy-listening days (${fmtListen}+)`, lowGroupLabel: "quieter days",
      series: musicFocus,
      findingTemplate: (h, l) =>
        `You log ${Math.round(h)}min of focus on heavy-listening days; ${Math.round(l)}min on quieter ones`,
    })
    if (ins_music_focus) insights.push(ins_music_focus)
  }

  // 17b. Late-night listening → the night that follows.
  //
  // The other three music insights split on how MUCH was played, which is a
  // daytime fact. This one is about WHEN: scrobbles after 22:00 belong to the
  // night, and the night is the thing sleep is measured over. Compared against
  // the NEXT day's numbers, because a night is reported on the morning it ends.
  //
  // Days with one to four late tracks are deliberately in neither group — a
  // couple of songs while brushing your teeth is not a late night, and lumping
  // them either way is what turns a real effect into noise.
  const lateDays = days.filter(d => d.lateTracks != null)
  if (lateDays.length >= 10) {
    const lateSleep = new Split()
    const lateDur = new Split()
    const lateReady = new Split()
    for (const d of lateDays) {
      const late = d.lateTracks as number
      if (late > 0 && late < 5) continue
      const isLate = late >= 5
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (isLate) lateSleep.add(true, sv); else lateSleep.add(false, sv) }
      if (next?.sleepDuration != null) { if (isLate) lateDur.add(true, next.sleepDuration); else lateDur.add(false, next.sleepDuration) }
      const rv = recoveryOut(next); if (rv != null) { if (isLate) lateReady.add(true, rv); else lateReady.add(false, rv) }
    }
    const ins_late_music_sleep = compareGroups({
      id: "late_music_sleep", category: "music", emoji: "🌙", title: "Late-night music & sleep",
      highGroupLabel: "nights you listened past 22:00", lowGroupLabel: "quiet evenings",
      series: lateSleep,
      findingTemplate: (h, l) =>
        `Nights after music past 22:00 score ${h}; after a quiet evening, ${l}`,
    })
    if (ins_late_music_sleep) insights.push(ins_late_music_sleep)
    const ins_late_music_dur = compareGroups({
      id: "late_music_duration", category: "music", emoji: "🎧", title: "Late-night music & sleep length",
      highGroupLabel: "nights you listened past 22:00", lowGroupLabel: "quiet evenings",
      series: lateDur,
      findingTemplate: (h, l) =>
        h < l
          ? `You sleep ${h}h after listening past 22:00, against ${l}h after quiet evenings`
          : `Listening past 22:00 goes with ${h}h of sleep, against ${l}h after quiet evenings`,
    })
    if (ins_late_music_dur) insights.push(ins_late_music_dur)
    const ins_late_music_ready = compareGroups({
      id: "late_music_readiness", category: "music", emoji: "🔋", title: "Late-night music & next-day readiness",
      highGroupLabel: "mornings after late listening", lowGroupLabel: "mornings after quiet evenings",
      series: lateReady,
      findingTemplate: (h, l) =>
        h < l
          ? `Readiness comes in at ${h} after a late-listening evening, ${l} otherwise`
          : `Readiness holds at ${h} after late listening, against ${l} otherwise`,
    })
    if (ins_late_music_ready) insights.push(ins_late_music_ready)
  }

  // 17c. Genre — not how much music, but what KIND. Each day is labelled with
  // its top artist's genre (community tags via ArtistGenre), and the user's
  // own most-common genres are auto-discovered, like calendar activities and
  // supplements are. Compared against OTHER listening days, never against
  // silent ones — otherwise every genre would just rediscover "listened at
  // all", which the volume insights above already test.
  const genreDayCount = new Map<string, number>()
  for (const d of days) {
    if (d.musicGenre) genreDayCount.set(d.musicGenre, (genreDayCount.get(d.musicGenre) ?? 0) + 1)
  }
  const topGenres = [...genreDayCount.entries()]
    .filter(([, n]) => n >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([g]) => g)
  for (const genre of topGenres) {
    const gSlug = suppSlug(genre)
    const gMoodSplit = new Split()
    const gSleepSplit = new Split()
    for (const d of days) {
      if (d.listeningMin == null || d.musicGenre == null) continue
      const hit = d.musicGenre === genre
      if (d.mood != null) { if (hit) gMoodSplit.add(true, d.mood); else gMoodSplit.add(false, d.mood) }
      const night = tonight(d)
      const sv = sleepOut(night); if (sv != null) { if (hit) gSleepSplit.add(true, sv); else gSleepSplit.add(false, sv) }
    }
    const ins_genre_mood = compareGroups({
      id: `music_genre_${gSlug}_mood`, category: "music", emoji: "🎼", title: `${genre} days & Mood`,
      highGroupLabel: `days topped by ${genre}`, lowGroupLabel: "other listening days",
      series: gMoodSplit,
      findingTemplate: (h, l) =>
        h > l
          ? `On days your listening leans ${genre}, mood averages ${h} vs ${l} on other music days`
          : `${genre} days run a mood of ${h} vs ${l} on other music days`,
    })
    if (ins_genre_mood) insights.push(ins_genre_mood)
    const ins_genre_sleep = compareGroups({
      id: `music_genre_${gSlug}_sleep`, category: "music", emoji: "🎚️", title: `${genre} days & Sleep`,
      highGroupLabel: `days topped by ${genre}`, lowGroupLabel: "other listening days",
      series: gSleepSplit,
      findingTemplate: (h, l) =>
        h > l
          ? `On ${genre} days, sleep score averages ${h} vs ${l} on other music days`
          : `${genre} days link to a sleep score of ${h} vs ${l} on other music days`,
    })
    if (ins_genre_sleep) insights.push(ins_genre_sleep)
  }

  // 19. UV — the one weather column nothing consumed
  const uvDays = days.filter(d => d.uvIndex != null)
  if (uvDays.length >= 10) {
    // Readiness on record D was set by the night before the day's sun.
    const uvReadiness = new Split()
    for (const d of uvDays) {
      const r = recoveryOut(tonight(d))
      if (r == null) continue
      uvReadiness.add(d.uvIndex! >= 5, r)
    }
    const ins_uv_readiness = compareGroups({
      id: "uv_readiness", category: "tags", emoji: "☀️", title: "Sunny Days & Next-Day Readiness",
      highGroupLabel: "high-UV days (index 5+)", lowGroupLabel: "low-UV days",
      series: uvReadiness,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `After sunny high-UV days, next-day readiness averages ${h} vs ${l} after grey days`,
        lower: `After sunny high-UV days, next-day readiness runs lower — ${h} vs ${l} after grey days`,
        same: `Sunny days don't show up in next-day readiness — ${h} vs ${l}`,
      }),
    })
    if (ins_uv_readiness) insights.push(ins_uv_readiness)
  }

  // 20. Focus sessions — do focus days feel better, and does sleep buy focus?
  const focusDayCount = days.filter(d => sourceCovers("focus", d.date) && (d.focusMin ?? 0) > 0).length
  if (focusDayCount >= 5) {
    const focusMoodSplit = new Split()
    const goodSleepFocusSplit = new Split()
    for (const d of days) {
      if (!sourceCovers("focus", d.date)) continue
      const focusMin = d.focusMin ?? 0
      const focused = focusMin > 0
      if (d.mood != null) { if (focused) focusMoodSplit.add(true, d.mood); else focusMoodSplit.add(false, d.mood) }
      // sleepDuration on day d is last night's sleep; no-session days since
      // focus tracking began are real 0-minute focus days for this question
      if (d.sleepDuration != null) goodSleepFocusSplit.add(d.sleepDuration >= 7, focusMin)
    }
    const ins_focus_mood = compareGroups({
      id: "focus_mood", category: "focus", emoji: "🎯", title: "Focus Sessions & Mood",
      highGroupLabel: "focus-session days", lowGroupLabel: "days without deep work",
      series: focusMoodSplit,
      findingTemplate: (h, l) =>
        h > l
          ? `On days with a focus session, mood averages ${h} vs ${l} on days without`
          : `Focus-session days don't show a mood lift — ${h} vs ${l}`,
    })
    if (ins_focus_mood) insights.push(ins_focus_mood)
    const ins_sleep_focus = compareGroups({
      id: "sleep_focus", category: "focus", emoji: "🧠", title: "Sleep & Deep Work",
      highGroupLabel: "after 7h+ sleep", lowGroupLabel: "after shorter nights",
      series: goodSleepFocusSplit,
      findingTemplate: (h, l) =>
        h > l
          ? `After 7h+ nights you log ${Math.round(h)}min of focus vs ${Math.round(l)}min after short sleep`
          : `Short nights don't reduce your focus time — ${Math.round(h)}min vs ${Math.round(l)}min`,
    })
    if (ins_sleep_focus) insights.push(ins_sleep_focus)
  }

  // 21. Fasting — completed fasts vs ordinary days, next morning's readings
  const fastDays = days.filter(d => d.fastH != null)
  if (fastDays.length >= 5) {
    const fastedSleepSplit = new Split()
    const fastedEnergySplit = new Split()
    for (const d of days) {
      if (!sourceCovers("fasting", d.date)) continue
      const fasted = (d.fastH ?? 0) >= 14
      const next = byDate[nextDateStr(d.date)]
      if (!next) continue
      const sv = sleepOut(next); if (sv != null) { if (fasted) fastedSleepSplit.add(true, sv); else fastedSleepSplit.add(false, sv) }
      if (next.energy != null) { if (fasted) fastedEnergySplit.add(true, next.energy); else fastedEnergySplit.add(false, next.energy) }
    }
    const ins_fast_sleep = compareGroups({
      id: "fasting_sleep", category: "fasting", emoji: "⏳", title: "Fasting & Sleep Quality",
      highGroupLabel: "14h+ fast days", lowGroupLabel: "non-fasting days",
      series: fastedSleepSplit,
      findingTemplate: (h, l) =>
        h > l
          ? `Nights after a 14h+ fast, sleep score averages ${h} vs ${l} on ordinary days`
          : `Fasting days don't improve your sleep — ${h} vs ${l} on ordinary days`,
    })
    if (ins_fast_sleep) insights.push(ins_fast_sleep)
    const ins_fast_energy = compareGroups({
      id: "fasting_energy", category: "fasting", emoji: "⚡", title: "Fasting & Next-Day Energy",
      highGroupLabel: "14h+ fast days", lowGroupLabel: "non-fasting days",
      series: fastedEnergySplit,
      findingTemplate: (h, l) =>
        h > l
          ? `Mornings after a 14h+ fast, energy averages ${h} vs ${l} after ordinary days`
          : `Fasting doesn't boost your next-morning energy — ${h} vs ${l}`,
    })
    if (ins_fast_energy) insights.push(ins_fast_energy)
  }

  // 22. Sleep architecture, pre-registered. Deep sleep and REM are parts of
  // the sleep score, and a cause can move one of them while the score holds
  // still — caffeine can cut deep minutes that length and efficiency then
  // cover for. So these two questions are asked ALWAYS, here in the main
  // battery, rather than only once the sleep panel's gate on the overall
  // score has cleared; the panel skips these two (cause, aspect) pairs so
  // each is asked once. Same gate as the panel: a silent day is not a decaf
  // or a sober day. The REM card used to say REM was lower-is-better, which
  // inverted its sign, and counted a day as sober because it had logged
  // caffeine.
  //
  // Caffeine → time to fall asleep joins them. Latency has been stored on
  // most nights for months, and "does coffee keep me lying there" is not
  // answerable from the sleep score, which mixes latency in with six other
  // things. It used to be an interaction whose moderator ("a heavy caffeine
  // day") could only be true on days its predictor ("any caffeine") was, so
  // one of its four cells was empty by construction and it never answered.
  const caffeineDeep = new Split()
  const caffeineLatency = new Split()
  const alcoholRem = new Split()
  for (const d of days) {
    const next = tonight(d)
    if (!next) continue
    if (d.logged && next.deepSleepMin != null) caffeineDeep.add((d.caffeineMg ?? 0) >= cuts.caffeine.at, next.deepSleepMin)
    if (d.logged && next.sleepLatencyMin != null) caffeineLatency.add((d.caffeineMg ?? 0) >= cuts.caffeine.at, next.sleepLatencyMin)
    const drank = drankDay(d)
    if (drank != null && next.remSleepMin != null) alcoholRem.add(drank, next.remSleepMin)
  }
  const ins_caffeine_deep = compareGroups({
    id: "caffeine_deep_sleep", category: "sleep", emoji: "🌊", title: "Caffeine & Deep Sleep",
    highGroupLabel: { chip: `${cafLabel} of caffeine`, phrase: `${cafLabel} of caffeine` },
    lowGroupLabel: { chip: cafUnderLabel, phrase: "less" },
    series: caffeineDeep,
    findingTemplate: (h, l, lab) =>
      `With ${lab.high}, deep sleep averages ${Math.round(h)} min; with ${lab.low}, ${Math.round(l)} min`,
  })
  if (ins_caffeine_deep) { ins_caffeine_deep.coverage = coverageNote("caffeine"); insights.push(ins_caffeine_deep) }
  const ins_caffeine_latency = compareGroups({
    id: "caffeine_sleep_latency", category: "sleep", emoji: "⏳", title: "Caffeine & Time to Fall Asleep",
    highGroupLabel: { chip: `${cafLabel} of caffeine`, phrase: `${cafLabel} of caffeine` },
    lowGroupLabel: { chip: cafUnderLabel, phrase: "less" },
    series: caffeineLatency, higherIsBetter: false,
    findingTemplate: (h, l, lab) =>
      `With ${lab.high}, time to fall asleep averages ${Math.round(h)} min; with ${lab.low}, ${Math.round(l)} min`,
  })
  if (ins_caffeine_latency) { ins_caffeine_latency.coverage = coverageNote("caffeine"); insights.push(ins_caffeine_latency) }
  const ins_alcohol_rem = compareGroups({
    id: "alcohol_rem_sleep", category: "sleep", emoji: "🌀", title: "Alcohol & REM Sleep",
    highGroupLabel: { chip: "days with a drink", phrase: "a drink" },
    lowGroupLabel: { chip: "days without", phrase: "none" },
    series: alcoholRem,
    findingTemplate: (h, l, lab) =>
      `With ${lab.high}, REM sleep averages ${Math.round(h)} min; with ${lab.low}, ${Math.round(l)} min`,
  })
  if (ins_alcohol_rem) { ins_alcohol_rem.coverage = coverageNote("a drink"); insights.push(ins_alcohol_rem) }

  // 23. Places — the coarse GPS day-facts, finally in the same battery as
  // everything else (per-place comparisons stay on the Insights page's own
  // "By place" section; these are the whole-day facts with the full
  // permutation + FDR treatment).
  //
  // slept joins to the SAME day's sleep record — both describe the night that
  // ended that morning. presence describes the waking day, so its sleep
  // consequence is the night that follows (the next day's record).
  const sleptAwaySleepSplit = new Split()
  const sleptAwayDurSplit = new Split()
  const awayDayMoodSplit = new Split()
  const awayDaySleepSplit = new Split()
  for (const d of days) {
    if (d.sleptAway != null) {
      const sv = sleepOut(d); if (sv != null) { if (d.sleptAway) sleptAwaySleepSplit.add(true, sv); else sleptAwaySleepSplit.add(false, sv) }
      if (d.sleepDuration != null) { if (d.sleptAway) sleptAwayDurSplit.add(true, d.sleepDuration); else sleptAwayDurSplit.add(false, d.sleepDuration) }
    }
    if (d.presence != null) {
      const isAway = d.presence === "away"
      if (d.mood != null) { if (isAway) awayDayMoodSplit.add(true, d.mood); else awayDayMoodSplit.add(false, d.mood) }
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (isAway) awayDaySleepSplit.add(true, sv); else awayDaySleepSplit.add(false, sv) }
    }
  }
  const ins_slept_away = compareGroups({
    id: "slept_away_sleep", category: "places", emoji: "🛏️", title: "Sleeping Away & Sleep Quality",
    highGroupLabel: "nights away from your own bed", lowGroupLabel: "nights at home",
    series: sleptAwaySleepSplit,
    findingTemplate: (h, l) =>
      `Nights away from your own bed score ${h}; nights in it, ${l}`,
  })
  if (ins_slept_away) insights.push(ins_slept_away)
  const ins_slept_away_dur = compareGroups({
    id: "slept_away_duration", category: "places", emoji: "⏰", title: "Sleeping Away & Sleep Length",
    highGroupLabel: "nights away from your own bed", lowGroupLabel: "nights at home",
    series: sleptAwayDurSplit,
    findingTemplate: (h, l) =>
      h < l
        ? `Away from home you sleep ${h}h vs ${l}h in your own bed`
        : `You sleep ${h}h away from home, against ${l}h in your own bed`,
  })
  if (ins_slept_away_dur) insights.push(ins_slept_away_dur)
  const ins_away_mood = compareGroups({
    id: "away_day_mood", category: "places", emoji: "🧳", title: "Days Away & Mood",
    highGroupLabel: `days away from home (${AWAY_KM}km+)`, lowGroupLabel: "days in your own town",
    series: awayDayMoodSplit,
    findingTemplate: (h, l) =>
      h > l
        ? `On days away from home, mood averages ${h} vs ${l} in your own town`
        : `Days away don't lift your mood — ${h} vs ${l} at home`,
  })
  if (ins_away_mood) insights.push(ins_away_mood)
  const ins_away_sleep = compareGroups({
    id: "away_day_sleep", category: "places", emoji: "🗺️", title: "Days Away & That Night's Sleep",
    highGroupLabel: `days away from home (${AWAY_KM}km+)`, lowGroupLabel: "days in your own town",
    series: awayDaySleepSplit,
    findingTemplate: (h, l) =>
      `Nights that end a day away score ${h}; nights after an ordinary day, ${l}`,
  })
  if (ins_away_sleep) insights.push(ins_away_sleep)

  // 23b. Walking — recognised walking minutes, not steps: this is time actually
  // spent moving through the world, and it exists for imported history too.
  const walkVals = days.filter(d => d.walkMin != null).map(d => d.walkMin!)
  if (walkVals.length >= 10) {
    const walkMedian = median(walkVals)
    const fmtWalk = walkMedian >= 60 ? `${(walkMedian / 60).toFixed(1)}h` : `${Math.round(walkMedian)}min`
    const walkMood = new Split()
    const walkSleep = new Split()
    for (const d of days) {
      if (d.walkMin == null) continue
      const isHigh = d.walkMin >= walkMedian
      if (d.mood != null) { if (isHigh) walkMood.add(true, d.mood); else walkMood.add(false, d.mood) }
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (isHigh) walkSleep.add(true, sv); else walkSleep.add(false, sv) }
    }
    const ins_walk_mood = compareGroups({
      id: "walking_mood", category: "places", emoji: "🚶", title: "Walking & Mood",
      highGroupLabel: `bigger walking days (${fmtWalk}+)`, lowGroupLabel: "less-walked days",
      series: walkMood,
      findingTemplate: (h, l) =>
        h > l
          ? `On days you walk ${fmtWalk}+, mood averages ${h} vs ${l} on less-walked days`
          : `Bigger walking days don't show a mood lift — ${h} vs ${l}`,
    })
    if (ins_walk_mood) insights.push(ins_walk_mood)
    const ins_walk_sleep = compareGroups({
      id: "walking_sleep", category: "places", emoji: "🌆", title: "Walking & That Night's Sleep",
      highGroupLabel: `bigger walking days (${fmtWalk}+)`, lowGroupLabel: "less-walked days",
      series: walkSleep,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `Nights after ${fmtWalk}+ of walking score ${h} vs ${l} after stiller days`,
        lower: `Nights after ${fmtWalk}+ of walking score lower — ${h} vs ${l} after stiller days`,
        same: `Walking more doesn't move your sleep score — ${h} vs ${l}`,
      }),
    })
    if (ins_walk_sleep) insights.push(ins_walk_sleep)
  }

  // 23c. Time in a vehicle — the other half of the same spans. Walking was
  // read out of ActivitySpan from the start; drive, transit and train were
  // loaded with it and then thrown away, which is backwards, because time
  // spent being carried somewhere is one of the most reliably mood-relevant
  // facts about a day in the whole literature. Same shape as walking: median
  // cut on the user's own days, tracked-day zeros are real zeros.
  //
  // The gate is days WITH vehicle time somewhere in the record, not tracked
  // days: someone who never drives would otherwise cut at a median of 0 and
  // compare a day against itself.
  const vehicleVals = days.filter(d => d.vehicleMin != null).map(d => d.vehicleMin!)
  if (vehicleVals.length >= 10 && vehicleVals.some(v => v > 0)) {
    const vehicleMedian = median(vehicleVals)
    const fmtVehicle = vehicleMedian >= 60 ? `${(vehicleMedian / 60).toFixed(1)}h` : `${Math.round(vehicleMedian)}min`
    const vehMood = new Split()
    const vehSleep = new Split()
    for (const d of days) {
      if (d.vehicleMin == null) continue
      const isHigh = d.vehicleMin >= vehicleMedian
      if (d.mood != null) { if (isHigh) vehMood.add(true, d.mood); else vehMood.add(false, d.mood) }
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (isHigh) vehSleep.add(true, sv); else vehSleep.add(false, sv) }
    }
    const ins_veh_mood = compareGroups({
      id: "vehicle_mood", category: "places", emoji: "🚗", title: "Time in Transit & Mood",
      highGroupLabel: `heavier transit days (${fmtVehicle}+)`, lowGroupLabel: "lighter transit days",
      series: vehMood,
      findingTemplate: (h, l) =>
        h < l
          ? `On days with ${fmtVehicle}+ in a vehicle, mood averages ${h} vs ${l} on lighter days`
          : `Heavier transit days don't dent your mood — ${h} vs ${l}`,
    })
    if (ins_veh_mood) insights.push(ins_veh_mood)
    const ins_veh_sleep = compareGroups({
      id: "vehicle_sleep", category: "places", emoji: "🌃", title: "Time in Transit & That Night's Sleep",
      highGroupLabel: `heavier transit days (${fmtVehicle}+)`, lowGroupLabel: "lighter transit days",
      series: vehSleep,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `Nights after ${fmtVehicle}+ in a vehicle score higher — ${h} vs ${l} after lighter days`,
        lower: `Nights after ${fmtVehicle}+ in a vehicle score ${h} vs ${l} after lighter days`,
        same: `Time in a vehicle doesn't move your sleep score — ${h} vs ${l}`,
      }),
    })
    if (ins_veh_sleep) insights.push(ins_veh_sleep)
  }

  // 24. Work (RescueTime) — synced daily for months and never correlated with
  // anything. Productive hours and distracting hours are separate questions:
  // a deep-work day and a doomscrolling day can have the same screen total.
  const prodVals = days.filter(d => d.productiveH != null).map(d => d.productiveH!)
  if (prodVals.length >= 10) {
    const prodMedian = median(prodVals)
    const prodMood = new Split()
    const prodSleep = new Split()
    for (const d of days) {
      if (d.productiveH == null) continue
      const isHigh = d.productiveH >= prodMedian
      if (d.mood != null) { if (isHigh) prodMood.add(true, d.mood); else prodMood.add(false, d.mood) }
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (isHigh) prodSleep.add(true, sv); else prodSleep.add(false, sv) }
    }
    const ins_prod_mood = compareGroups({
      id: "work_productive_mood", category: "work", emoji: "💼", title: "Productive Hours & Mood",
      highGroupLabel: `${r1(prodMedian)}h+ productive days`, lowGroupLabel: "lighter work days",
      series: prodMood,
      findingTemplate: (h, l) =>
        h > l
          ? `On ${r1(prodMedian)}h+ productive days, mood averages ${h} vs ${l} on lighter days`
          : `Big work days don't go with a better mood — ${h} vs ${l}`,
    })
    if (ins_prod_mood) insights.push(ins_prod_mood)
    const ins_prod_sleep = compareGroups({
      id: "work_productive_sleep", category: "work", emoji: "🌜", title: "Productive Hours & That Night's Sleep",
      highGroupLabel: `${r1(prodMedian)}h+ productive days`, lowGroupLabel: "lighter work days",
      series: prodSleep,
      findingTemplate: (h, l) =>
        `Nights after ${r1(prodMedian)}h+ of productive work score ${h}; after a lighter day, ${l}`,
    })
    if (ins_prod_sleep) insights.push(ins_prod_sleep)
  }
  const distVals = days.filter(d => d.distractingH != null).map(d => d.distractingH!)
  if (distVals.length >= 10) {
    const distMedian = median(distVals)
    const distMood = new Split()
    for (const d of days) {
      if (d.distractingH == null || d.mood == null) continue
      if (d.distractingH >= distMedian) distMood.add(true, d.mood)
      else distMood.add(false, d.mood)
    }
    const ins_dist_mood = compareGroups({
      id: "work_distracting_mood", category: "work", emoji: "🕳️", title: "Distracting Hours & Mood",
      highGroupLabel: `${r1(distMedian)}h+ distracted days`, lowGroupLabel: "more focused days",
      series: distMood,
      findingTemplate: (h, l) => byDirection(h, l, {
        higher: `On ${r1(distMedian)}h+ distracted days, mood runs higher — ${h} vs ${l} on more focused days`,
        lower: `On ${r1(distMedian)}h+ distracted days, mood averages ${h} vs ${l} on more focused days`,
        same: `Distracted days don't show up in your mood — ${h} vs ${l}`,
      }),
    })
    if (ins_dist_mood) insights.push(ins_dist_mood)
  }

  // 25. Blood pressure — the one log where the OUTCOME is the number itself.
  // Systolic against the classic levers: last night's sleep, yesterday's
  // alcohol, today's caffeine. Only days with a cuff reading count.
  const bpDays = days.filter(d => d.systolic != null)
  if (bpDays.length >= 10) {
    const bpShortSleepSplit = new Split()
    const bpAfterDrinksSplit = new Split()
    const bpCaf = new Split()
    const prevDateStr2 = (dateStr: string): string => {
      const dt = new Date(dateStr + "T12:00:00Z")
      dt.setUTCDate(dt.getUTCDate() - 1)
      return dt.toISOString().slice(0, 10)
    }
    for (const d of bpDays) {
      const sys = d.systolic!
      if (d.sleepDuration != null) { if (d.sleepDuration < 7) bpShortSleepSplit.add(true, sys); else bpShortSleepSplit.add(false, sys) }
      const prev = byDate[prevDateStr2(d.date)]
      if (prev?.logged) bpAfterDrinksSplit.add((prev.alcoholG ?? 0) >= STANDARD_DRINK_G, sys)
      if (d.caffeineMg != null) { if (d.caffeineMg >= cuts.caffeine.at) bpCaf.add(true, sys); else bpCaf.add(false, sys) }
    }
    const ins_bp_sleep = compareGroups({
      id: "bp_short_sleep", category: "heart", emoji: "🩺", title: "Short Sleep & Blood Pressure",
      highGroupLabel: "nights under 7h", lowGroupLabel: "nights of 7h+",
      series: bpShortSleepSplit, higherIsBetter: false,
      findingTemplate: (h, l) =>
        `After a short night, the top blood-pressure number averages ${Math.round(h)} mmHg; after 7h+, ${Math.round(l)}`,
    })
    if (ins_bp_sleep) insights.push(ins_bp_sleep)
    const ins_bp_alcohol = compareGroups({
      id: "bp_alcohol", category: "heart", emoji: "🍷", title: "Alcohol & Next-Day Blood Pressure",
      highGroupLabel: "the day after drinking", lowGroupLabel: "after sober days",
      series: bpAfterDrinksSplit, higherIsBetter: false,
      findingTemplate: (h, l) =>
        `The day after drinking, the top blood-pressure number averages ${Math.round(h)} mmHg; after a sober day, ${Math.round(l)}`,
    })
    if (ins_bp_alcohol) insights.push(ins_bp_alcohol)
    const ins_bp_caffeine = compareGroups({
      id: "bp_caffeine", category: "heart", emoji: "☕", title: "Caffeine & Blood Pressure",
      highGroupLabel: `${cafLabel} caffeine days`, lowGroupLabel: `${cafUnderLabel} days`,
      series: bpCaf, higherIsBetter: false,
      findingTemplate: (h, l) =>
        `On ${cafLabel} caffeine days, the top blood-pressure number averages ${Math.round(h)} mmHg; on lighter days, ${Math.round(l)}`,
    })
    if (ins_bp_caffeine) insights.push(ins_bp_caffeine)
  }

  // 26. The week itself — weekends vs weekdays, straight from the calendar.
  // Every other family treats the weekend as a CONFOUNDER to guard against;
  // this one asks the plain question directly. Sleep records dated Sat/Sun
  // describe the nights ending those mornings — Friday and Saturday night,
  // which is exactly what "weekend nights" means. This family has no
  // weekday-only twin by construction (that pass has one empty group), so it
  // can never carry its own weekend flag.
  const weSleepSplit = new Split()
  const weDurSplit = new Split()
  const weMoodSplit = new Split()
  const weStepsSplit = new Split()
  for (const d of days) {
    const we = isWeekendDate(d.date)
    const sv = sleepOut(d); if (sv != null) { if (we) weSleepSplit.add(true, sv); else weSleepSplit.add(false, sv) }
    if (d.sleepDuration != null) { if (we) weDurSplit.add(true, d.sleepDuration); else weDurSplit.add(false, d.sleepDuration) }
    if (d.mood != null) { if (we) weMoodSplit.add(true, d.mood); else weMoodSplit.add(false, d.mood) }
    if (d.steps != null) { if (we) weStepsSplit.add(true, d.steps); else weStepsSplit.add(false, d.steps) }
  }
  const ins_weekend_sleep = hasSleepScore ? compareGroups({
    id: "weekend_sleep_score", category: "week", emoji: "🛋️", title: "Weekend Nights & Sleep Quality",
    highGroupLabel: "Friday & Saturday nights", lowGroupLabel: "weeknights",
    series: weSleepSplit,
    findingTemplate: (h, l) =>
      `Friday and Saturday nights score ${h}; weeknights, ${l}`,
  }) : null
  if (ins_weekend_sleep) insights.push(ins_weekend_sleep)
  const ins_weekend_dur = compareGroups({
    id: "weekend_sleep_duration", category: "week", emoji: "⏰", title: "Weekend Nights & Sleep Length",
    highGroupLabel: "Friday & Saturday nights", lowGroupLabel: "weeknights",
    series: weDurSplit,
    findingTemplate: (h, l) =>
      `You sleep ${h}h on Friday and Saturday nights, and ${l}h on weeknights`,
  })
  if (ins_weekend_dur) insights.push(ins_weekend_dur)
  const ins_weekend_mood = compareGroups({
    id: "weekend_mood", category: "week", emoji: "📆", title: "Weekends & Mood",
    highGroupLabel: "weekend days", lowGroupLabel: "weekdays",
    series: weMoodSplit,
    findingTemplate: (h, l) =>
      `Your mood averages ${h} at weekends, and ${l} on weekdays`,
  })
  if (ins_weekend_mood) insights.push(ins_weekend_mood)
  const ins_weekend_steps = compareGroups({
    id: "weekend_steps", category: "week", emoji: "🚶", title: "Weekends & Movement",
    highGroupLabel: "weekend days", lowGroupLabel: "weekdays",
    series: weStepsSplit,
    findingTemplate: (h, l) =>
      `You walk ${Math.round(h).toLocaleString()} steps on a weekend day, and ${Math.round(l).toLocaleString()} on a weekday`,
  })
  if (ins_weekend_steps) insights.push(ins_weekend_steps)

  // 22. Custom trackers — the one family the retired Pearson card on Trends
  // had that this engine didn't. Same treatment as every built-in source:
  // group split (did/didn't for boolean trackers, personal-median otherwise —
  // see customDefs above), permutation test, FDR across the run. Only logged
  // days count (an unlogged day is unknown, not zero), and the targets are
  // fixed up front — mood that day, sleep that night, next-morning energy —
  // instead of cherry-picking whichever pairing happens to score highest.
  for (const metric of customDefs) {
    const logged = days.filter(d => d.custom?.[metric.id] != null)
    const { isHigh, highLabel, lowLabel } = metric

    const cMood = new Split()
    const cSleep = new Split()
    const cEnergy = new Split()
    for (const d of logged) {
      const high = isHigh(d.custom![metric.id])
      if (d.mood != null) { if (high) cMood.add(true, d.mood); else cMood.add(false, d.mood) }
      const next = byDate[nextDateStr(d.date)]
      const sv = sleepOut(next); if (sv != null) { if (high) cSleep.add(true, sv); else cSleep.add(false, sv) }
      if (next?.energy != null) { if (high) cEnergy.add(true, next.energy); else cEnergy.add(false, next.energy) }
    }

    const ins_custom_mood = compareGroups({
      id: `custom_${metric.id}_mood`, category: "custom", emoji: metric.emoji, title: `${metric.name} & Mood`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: cMood,
      // The two branches used to differ only in "averages" against "runs",
      // which told a reader nothing about which case they were looking at.
      findingTemplate: (h, l, lab) =>
        `Your mood averages ${h} on ${lab.high}, and ${l} on ${lab.low}`,
    })
    if (ins_custom_mood) insights.push(ins_custom_mood)

    const ins_custom_sleep = compareGroups({
      id: `custom_${metric.id}_sleep`, category: "custom", emoji: metric.emoji, title: `${metric.name} & Sleep`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: cSleep,
      findingTemplate: (h, l, lab) =>
        hasSleepScore
          ? `Nights after ${lab.high} score ${h}; after ${lab.low}, ${l}`
          : `Nights after ${lab.high} average ${fmtSleepH(h)} of sleep; after ${lab.low}, ${fmtSleepH(l)}`,
    })
    if (ins_custom_sleep) insights.push(ins_custom_sleep)

    const ins_custom_energy = compareGroups({
      id: `custom_${metric.id}_energy`, category: "custom", emoji: metric.emoji, title: `${metric.name} & Next-Day Energy`,
      highGroupLabel: highLabel, lowGroupLabel: lowLabel,
      series: cEnergy,
      findingTemplate: (h, l, lab) =>
        `The morning after ${lab.high}, energy averages ${h}; after ${lab.low}, ${l}`,
    })
    if (ins_custom_energy) insights.push(ins_custom_energy)
  }

  // ── The sleep panel ───────────────────────────────────────────────────────
  //
  // Seven things happen to a night — it gets longer or shorter, it scores
  // better or worse, it takes longer to start, it wastes more time awake, it
  // loses deep sleep, it loses REM, it gets more restless — and the engine
  // was asking about them one at a time, each competing with every other test
  // in the run.
  //
  // That is the wrong shape, and a dry run of this account's own ninety days
  // showed exactly how wrong. Caffeine after 16:00 comes back at p=0.008 on
  // the sleep score and p=0.012 on how long it takes to fall asleep. Both are
  // real by any ordinary reading. Both were rejected: with thirty-five tests
  // in one Benjamini-Hochberg family the rank-one bar sits at 0.0029, so the
  // engine's own answer was "could be chance" — not because the evidence was
  // weak but because the engine had also asked about music, spending and the
  // weather. Zero strong, five suggestive, thirty noise.
  //
  // So the panel asks in two stages, which is a pre-registration and not a
  // second attempt at the same data:
  //
  //   The GATE is one test per cause, on the night's own summary score, and
  //   it lives in the main battery with everything else. It has to earn its
  //   place against all ninety-odd tests, at p ≤ 0.05.
  //
  //   Only a cause that clears the gate gets its six ASPECTS run, and those
  //   six are corrected among themselves (see InsightResult.pool). Six tests
  //   you were licensed to run are a smaller family than ninety you might
  //   have. The rank-one bar inside a pool of six is 0.0167, which is a bar
  //   late caffeine clears on merit rather than one it is let through.
  //
  // The gate is the sleep score and the aspects are its components, so no
  // question is asked twice.
  //
  // A cause returns `null` for a day that cannot answer. That is the whole of
  // the coverage problem: this account logs caffeine on 26 days, logs
  // something-but-no-caffeine on 6, and logs nothing at all on 58. Reading
  // those 58 as caffeine-free days makes the comparison "days I used the app
  // against days I didn't", which is a fact about the diary and not about
  // coffee. They are excluded, and the gate card says how many.

  type SleepCause = {
    key: string
    emoji: string
    title: string
    highLabel: GroupLabel
    lowLabel: GroupLabel
    /**
     * true = the cause was present, false = a genuine control, null = this day
     * cannot say.
     *
     * The night is handed in because one cause lives on it rather than on the
     * day: a bedtime is when the night being scored BEGAN, and `byDate` is not
     * in scope out here. Everything else ignores it.
     */
    test: (d: DayData, night: DayData | undefined) => boolean | null
    /** Shown on the gate card when days had to be set aside as unknown. */
    coverage?: string
  }

  const SLEEP_ASPECTS: {
    key: string
    label: string
    emoji: string
    higherIsBetter: boolean
    value: (n: DayData) => number | undefined
    fmt: (v: number) => string
  }[] = [
    { key: "duration", label: "sleep length", emoji: "⏰", higherIsBetter: true,
      value: n => n.sleepDuration, fmt: v => `${Math.floor(v)}h ${Math.round((v % 1) * 60)}m` },
    { key: "latency", label: "time to fall asleep", emoji: "⏳", higherIsBetter: false,
      value: n => n.sleepLatencyMin, fmt: v => `${Math.round(v)} min` },
    { key: "efficiency", label: "sleep efficiency", emoji: "⚡", higherIsBetter: true,
      value: n => n.sleepEfficiency, fmt: v => `${Math.round(v)}%` },
    { key: "deep", label: "deep sleep", emoji: "🌊", higherIsBetter: true,
      value: n => n.deepSleepMin, fmt: v => `${Math.round(v)} min` },
    { key: "rem", label: "REM sleep", emoji: "🌀", higherIsBetter: true,
      value: n => n.remSleepMin, fmt: v => `${Math.round(v)} min` },
    { key: "restless", label: "restless periods", emoji: "🌪️", higherIsBetter: false,
      value: n => n.restlessPeriods, fmt: v => `${Math.round(v)}` },
  ]

  /** A gate has to clear this in the main battery before its aspects are run. */
  const SLEEP_GATE_P = 0.05
  /**
   * Asked once. Caffeine → deep sleep, caffeine → time to fall asleep and
   * alcohol → REM are pre-registered in the main battery (family 22) and run whether or not the gate clears —
   * a cause can move one component while the score holds still. Asking them
   * again behind the gate would be the duplicate the audit found.
   */
  const PREREGISTERED_ASPECTS = new Set(["caffeine:deep", "caffeine:latency", "alcohol:rem"])

  /**
   * Bedtimes this far apart make the two sides two different nights, whatever
   * else is being compared. Forty-five minutes is where it stops being noise:
   * across this account's 78 timed nights the earlier half scores 73.9 and the
   * later half 62.9, so roughly five points an hour — enough that an hour of
   * drift accounts for a third of a typical panel gap.
   */
  const BEDTIME_CONFOUND_MIN = 45
  /**
   * And what the bedtime card is checked against instead, since a cause cannot
   * confound itself.
   *
   * The question underneath a late night is whether it was a SHORT night: the
   * alarm rarely moves, so an hour later to bed is usually an hour less sleep,
   * and a sleep score is mostly length. Thirty minutes rather than forty-five
   * because the score reads length directly, where it reads bedtime only
   * through what the late start cost.
   */
  const DURATION_CONFOUND_MIN = 30

  const sleepCauses: SleepCause[] = [
    {
      // The biggest single lever on this account's sleep score, and until now
      // only ever the fine print on somebody else's card: every other cause
      // here gets checked against bedtime (BEDTIME_CONFOUND_MIN below) and
      // bedtime itself was never asked. The panel is the right home for it —
      // a night with no ring has no bedtime AND no score, so the same rows
      // drop out of both sides, which is what a combination condition could
      // not have managed (there, a ringless night reads as "went to bed
      // early" and the triples grow from that).
      key: "bedtime",
      emoji: "🌜",
      title: "Late Bedtime",
      highLabel: { chip: `nights begun after ${bedtimeLabel}`, phrase: `a start after ${bedtimeLabel}` },
      lowLabel: { chip: `nights begun before ${bedtimeLabel}`, phrase: "an earlier start" },
      // The only cause that reads the night rather than the day, because the
      // bedtime IS the night's own first fact.
      test: (_d, night) => (night?.bedtimeMin == null ? null : night.bedtimeMin >= cuts.bedtime.at),
    },
    {
      key: "caffeine",
      emoji: "☕",
      title: "Caffeine",
      highLabel: { chip: `${cafLabel} of caffeine`, phrase: `${cafLabel} of caffeine` },
      // "less", not "under 150mg" — the sentence frame already supplies a
      // preposition, and "with under 150mg" stacks two of them.
      lowLabel: { chip: cafUnderLabel, phrase: "less" },
      coverage: coverageNote("caffeine"),
      test: d => {
        if (!d.logged) return null
        return (d.caffeineMg ?? 0) >= cuts.caffeine.at
      },
    },
    {
      // Timing, with the amount held still: both sides had caffeine, only one
      // side had it late. Comparing late-caffeine days against no-caffeine
      // days would answer the first question again in different words.
      key: "late_caffeine",
      emoji: "🌙",
      title: "Caffeine After 16:00",
      highLabel: { chip: "caffeine after 16:00", phrase: "caffeine after 16:00" },
      lowLabel: { chip: "all caffeine before 16:00", phrase: "none after 16:00" },
      test: d => {
        if ((d.caffeineMg ?? 0) <= 0) return null
        return (d.lateCaffeineMg ?? 0) > 0
      },
    },
    {
      key: "alcohol",
      emoji: "🍷",
      title: "Alcohol",
      highLabel: { chip: "days with a drink", phrase: "a drink" },
      lowLabel: { chip: "days without", phrase: "none" },
      coverage: coverageNote("a drink"),
      test: d => {
        if (!d.logged) return null
        return (d.alcoholG ?? 0) > 0
      },
    },
    // Place as a moderator, not as a cause. "Every time I was at Kaviareň Vták
    // I had coffee" is the reason: a plain place-vs-elsewhere test on that café
    // is a caffeine test wearing a different hat, and would credit the room
    // with what the cup did. Both sides of this one had caffeine.
    ...caffeinePlaces.map((key): SleepCause => ({
      key: `caffeine_at_${key.replace(/\s+/g, "_")}`,
      emoji: "📍",
      title: `Caffeine At ${placeName(key)}`,
      highLabel: { chip: `caffeine at ${placeName(key)}`, phrase: `caffeine at ${placeName(key)}` },
      lowLabel: { chip: "caffeine anywhere else", phrase: "caffeine somewhere else" },
      test: d => {
        if ((d.caffeineMg ?? 0) <= 0) return null
        return (d.places ?? []).includes(key)
      },
    })),
  ]

  for (const cause of sleepCauses) {
    const gate = new Split()
    for (const d of days) {
      const night = byDate[nextDateStr(d.date)]
      const side = cause.test(d, night)
      if (side == null) continue
      const gv = sleepOut(night)
      if (gv == null) continue
      gate.add(side, gv)
    }

    const gateIns = compareGroups({
      id: `sleep_panel_${cause.key}`,
      category: "sleep",
      emoji: cause.emoji,
      title: hasSleepScore ? `${cause.title} & Sleep` : `${cause.title} & Sleep length`,
      highGroupLabel: cause.highLabel,
      lowGroupLabel: cause.lowLabel,
      series: gate,
      findingTemplate: (hi, lo, l) =>
        hasSleepScore
          ? `Nights with ${l.high} score ${hi}; nights with ${l.low}, ${lo}`
          : `Nights with ${l.high} average ${fmtSleepH(hi)} of sleep; nights with ${l.low}, ${fmtSleepH(lo)}`,
    })
    if (!gateIns) continue
    if (cause.coverage) gateIns.coverage = cause.coverage

    // What else separates these two sides? Bedtime, usually — and it is the
    // biggest single lever on a sleep score this account has, so a panel card
    // that ignores it can hand the credit to the wrong thing entirely.
    //
    // Except on the bedtime card, where that check would only report that late
    // nights begin late. There the confounder worth naming is LENGTH: the
    // alarm rarely moves, so the hour lost at the start is usually an hour of
    // sleep, and a score built mostly on length would show the same gap with
    // the clock playing no part at all. Same shape, same loop, different
    // column — and both are in minutes, so the sentence reads the same way.
    const onBedtime = cause.key === "bedtime"
    const confoundOf = (n: DayData): number | null =>
      onBedtime ? (n.sleepDuration == null ? null : n.sleepDuration * 60) : (n.bedtimeMin ?? null)
    const bedHi: number[] = []
    const bedLo: number[] = []
    for (const d of days) {
      const night = byDate[nextDateStr(d.date)]
      const side = cause.test(d, night)
      if (side == null) continue
      const v = night ? confoundOf(night) : null
      if (v == null) continue
      ;(side ? bedHi : bedLo).push(v)
    }
    let confounded: string | undefined
    if (bedHi.length >= 5 && bedLo.length >= 5) {
      const gap = avg(bedHi) - avg(bedLo)
      if (Math.abs(gap) >= (onBedtime ? DURATION_CONFOUND_MIN : BEDTIME_CONFOUND_MIN)) {
        if (onBedtime) {
          // gap is high-side minus low-side MINUTES OF SLEEP, so a negative gap
          // means the late nights were the short ones.
          const shorter = phraseOf(gap < 0 ? cause.highLabel : cause.lowLabel)
          confounded = `Length does not hold still here. Nights with ${shorter} ran ` +
            `${Math.round(Math.abs(gap))} minutes shorter, and a sleep score is mostly length — ` +
            `so some of this gap is the hours, not the hour.`
        } else {
          const later = phraseOf(gap > 0 ? cause.highLabel : cause.lowLabel)
          confounded = `Bedtime does not hold still here. Nights with ${later} typically began ` +
            `${Math.round(Math.abs(gap))} minutes later, so some of this gap is bedtime.`
        }
      }
    }
    if (confounded) gateIns.confounded = confounded
    insights.push(gateIns)

    // The gate is the licence to look closer. On the weekday-only guard pass
    // permutations are off and every p-value is 1, so the gate is held open —
    // that pass exists for its deltas, and a panel the guard could never see
    // would be a panel the weekend could quietly explain.
    if (permutationsOn && gateIns.pValue > SLEEP_GATE_P) continue

    for (const aspect of SLEEP_ASPECTS) {
      if (!hasSleepScore && aspect.key === "duration") continue
      if (PREREGISTERED_ASPECTS.has(`${cause.key}:${aspect.key}`)) continue
      const series = new Split()
      for (const d of days) {
        const night = byDate[nextDateStr(d.date)]
        const side = cause.test(d, night)
        if (side == null) continue
        const v = night ? aspect.value(night) : undefined
        if (v == null) continue
        series.add(side, v)
      }
      const ins = compareGroups({
        id: `sleep_panel_${cause.key}_${aspect.key}`,
        category: "sleep",
        emoji: aspect.emoji,
        title: `${cause.title} & ${aspect.label[0].toUpperCase()}${aspect.label.slice(1)}`,
        highGroupLabel: cause.highLabel,
        lowGroupLabel: cause.lowLabel,
        series,
        higherIsBetter: aspect.higherIsBetter,
        findingTemplate: (hi, lo, l) =>
          `With ${l.high}, ${aspect.label} averages ${aspect.fmt(hi)}; with ${l.low}, ${aspect.fmt(lo)}`,
      })
      if (!ins) continue
      ins.pool = `sleep_panel_${cause.key}`
      if (cause.coverage) ins.coverage = cause.coverage
      if (confounded) ins.confounded = confounded
      insights.push(ins)
    }
  }

  // ── Places, on their own terms ────────────────────────────────────────────
  //
  // The places page has had its own answer to this since long before the
  // engine did, computed from a Google Timeline import that stopped being
  // written to in August, and reported as a bare difference of averages with
  // no test behind it at all. These are the live check-ins, and they face the
  // same four gates as everything else here: five days a side, ten for
  // "confident", a block permutation for the p-value, and the same
  // false-discovery correction.
  for (const key of placesToTest) {
    const label = placeName(key)
    const nightSeries = new Split()
    const moodSeries = new Split()
    for (const d of days) {
      // A day with no check-in at all is not a day you were elsewhere — the
      // phone was off, or the place was never saved. Counting it as "elsewhere"
      // is the same mistake as reading a silent day as decaf, and the control
      // group is the one that would quietly absorb it.
      if (d.places == null) continue
      const there = d.places.includes(key)
      const night = byDate[nextDateStr(d.date)]
      const sv = sleepOut(night); if (sv != null) nightSeries.add(there, sv)
      if (d.mood != null) moodSeries.add(there, d.mood)
    }

    const insSleep = compareGroups({
      id: `place_sleep_${key.replace(/\s+/g, "_")}`,
      category: "places",
      emoji: "📍",
      title: `${label} & That Night's Sleep`,
      highGroupLabel: `days at ${label}`,
      lowGroupLabel: "other days",
      series: nightSeries,
      findingTemplate: (hi, lo) =>
        `The night after a day at ${label} scores ${hi}; other nights, ${lo}`,
    })
    if (insSleep) insights.push(insSleep)

    const insMood = compareGroups({
      id: `place_mood_${key.replace(/\s+/g, "_")}`,
      category: "places",
      emoji: "🙂",
      title: `${label} & Mood`,
      highGroupLabel: `days at ${label}`,
      lowGroupLabel: "other days",
      series: moodSeries,
      findingTemplate: (hi, lo) => `Mood averages ${hi} on days at ${label}, ${lo} on other days`,
    })
    if (insMood) insights.push(insMood)
  }

  // ── Overnight breathing: what the day before does to the night ───────────
  //
  // Three outcomes for the night: blood oxygen (nightly average), breathing
  // rate (nightly average) and whether it was a rough breathing night — the
  // same flag the overnight breathing card shows, from the same function
  // (lib/breathing-nights), so the two can never disagree.
  //
  // Only causes with a plausible link to breathing are asked, and each is
  // read the way the rest of the engine reads it: a silent diary day is not a
  // sober or caffeine-free day, and a day before a source existed is unknown.
  {
    type BreathCause = {
      key: string
      title: string
      high: { chip: string; phrase: string }
      low: { chip: string; phrase: string }
      coverage?: string
      /** How the finding names each side: "after a drink", or "on nights begun after 00:45". */
      prep: "after" | "on"
      /** true = exposed, false = not, null = unknown. `night` is the night that follows. */
      test: (d: DayData, night: DayData) => boolean | null
    }
    const pickupVals = allDays.map(d => d.nightPickups).filter((v): v is number => v != null)
    // Hot means the engine's own heat cut, but never below 25°C: in winter the
    // personal cut slides down to single digits, and a 9°C day is not hot.
    const hotDayAt = Math.max(25, cuts.heat.at)
    const pickupMedian = pickupVals.length >= 10 ? Math.max(1, median(pickupVals)) : null

    const causes: BreathCause[] = [
      {
        key: "alcohol", title: "Alcohol", prep: "after",
        high: { chip: "days with a drink", phrase: "a drink" },
        low: { chip: "days without", phrase: "a day without" },
        coverage: coverageNote("a drink"),
        test: d => drankDay(d),
      },
      {
        key: "caffeine", prep: "after", title: "Heavy Caffeine",
        high: { chip: `${cafLabel} of caffeine`, phrase: `${cafLabel} of caffeine` },
        low: { chip: cafUnderLabel, phrase: "less caffeine" },
        coverage: coverageNote("caffeine"),
        test: d => (d.logged ? (d.caffeineMg ?? 0) >= cuts.caffeine.at : null),
      },
      {
        key: "late_caffeine", prep: "after", title: "Caffeine After 16:00",
        high: { chip: "caffeine after 16:00", phrase: "caffeine taken after 16:00" },
        low: { chip: "all caffeine before 16:00", phrase: "caffeine only before 16:00" },
        test: d => ((d.caffeineMg ?? 0) <= 0 ? null : (d.lateCaffeineMg ?? 0) > 0),
      },
      {
        key: "late_meal", prep: "after", title: "Late Meals",
        high: { chip: "last meal after 21:00", phrase: "a last meal after 21:00" },
        low: { chip: "last meal before 21:00", phrase: "an earlier last meal" },
        test: d => (d.lastMealMin == null ? null : d.lastMealMin >= 21 * 60),
      },
      {
        // The bedtime belongs to the night itself, not to the day before.
        key: "bedtime", prep: "on", title: "Late Bedtime",
        high: { chip: `nights begun after ${bedtimeLabel}`, phrase: `nights begun after ${bedtimeLabel}` },
        low: { chip: `nights begun before ${bedtimeLabel}`, phrase: `nights begun before ${bedtimeLabel}` },
        test: (_d, night) => (night.bedtimeMin == null ? null : night.bedtimeMin >= cuts.bedtime.at),
      },
      {
        key: "slept_away", prep: "on", title: "Sleeping Away",
        high: { chip: "nights away from home", phrase: "nights away from home" },
        low: { chip: "nights at home", phrase: "nights at home" },
        test: (_d, night) => night.sleptAway ?? null,
      },
      {
        key: "workout", prep: "after", title: "Hard or Late Workouts",
        high: { chip: "hard or late workouts", phrase: "a hard or late workout" },
        low: { chip: "days without a workout", phrase: "a day without a workout" },
        // Easy, early workouts are left out: neither hard or late, nor a rest day.
        test: d => {
          if (!sourceCovers("workout", d.date)) return null
          if (d.hardOrLateWorkout) return true
          return (d.workoutMin ?? 0) === 0 ? false : null
        },
      },
      {
        key: "stress", prep: "after", title: "High Stress",
        high: { chip: stressLabel, phrase: stressLabel },
        low: { chip: "less high stress", phrase: "less high stress" },
        test: d => (d.stressHighMin == null ? null : d.stressHighMin >= cuts.stress.at),
      },
      {
        key: "illness", prep: "after", title: "Illness Symptoms",
        high: { chip: "days with a symptom logged", phrase: "a day with a symptom logged" },
        low: { chip: "days without", phrase: "a day without one" },
        test: d => (sourceCovers("symptoms", d.date) ? Object.keys(d.symptoms ?? {}).length > 0 : null),
      },
      {
        key: "heat", prep: "after", title: "Hot Days",
        high: { chip: `hot days (${Math.round(hotDayAt)}°C+)`, phrase: `a hot day (${Math.round(hotDayAt)}°C+)` },
        low: { chip: "cooler days", phrase: "a cooler day" },
        // The heat cut, never below 25°C: in winter the personal cut
        // slides down to single digits, and a 9°C day is not a hot day.
        test: d => (d.tempMaxC == null ? null : d.tempMaxC >= hotDayAt),
      },
      {
        // Phone pickups after 22:00, on the night itself — the engine's
        // existing measure of late phone use.
        key: "late_screen", prep: "on", title: "Late Phone Use",
        high: { chip: "more phone pickups after 22:00", phrase: "nights with more phone pickups after 22:00" },
        low: { chip: "fewer pickups after 22:00", phrase: "nights with fewer" },
        test: (_d, night) => (pickupMedian == null || night.nightPickups == null
          ? null
          : night.nightPickups >= pickupMedian && night.nightPickups > 0),
      },
    ]

    const outcomes = [
      { key: "spo2", label: "Blood Oxygen", higherIsBetter: true,
        value: (n: typeof judgedBreath[number]) => n.spo2,
        say: (hi: number, lo: number, h: string, l: string, prep: string) =>
          `${cap(prep)} ${h}, overnight blood oxygen averages ${hi}%; ${prep} ${l}, ${lo}%` },
      { key: "rate", label: "Breathing Rate", higherIsBetter: false,
        value: (n: typeof judgedBreath[number]) => n.breathingRate,
        say: (hi: number, lo: number, h: string, l: string, prep: string) =>
          `${cap(prep)} ${h}, you breathe ${hi} times a minute overnight; ${prep} ${l}, ${lo}` },
      { key: "rough", label: "Rough Breathing Nights", higherIsBetter: false,
        value: (n: typeof judgedBreath[number]) =>
          (n.spo2 == null && n.breathingRate == null && n.disturbance == null ? null : n.rough ? 100 : 0),
        say: (hi: number, lo: number, h: string, l: string, prep: string) =>
          (prep === "on"
            ? `${hi}% of ${h} were rough breathing nights; of ${l}, ${lo}%`
            : `${hi}% of nights after ${h} were rough breathing nights; after ${l}, ${lo}%`) },
    ]

    const cap = (w: string) => w[0].toUpperCase() + w.slice(1)

    for (const cause of causes) {
      for (const outcome of outcomes) {
        const series = new Split()
        for (const d of days) {
          // Bedtime, sleeping away and late phone use describe the night
          // itself; everything else happened on the day before it.
          const sameNight = cause.key === "bedtime" || cause.key === "slept_away" || cause.key === "late_screen"
          const night = sameNight ? d : tonight(d)
          if (!night) continue
          const judged = breathByDate.get(night.date)
          if (!judged) continue
          // A night under 3 hours is too thin to judge, as on the breathing card.
          if (judged.sleepMinutes != null && judged.sleepMinutes < 180) continue
          const side = cause.test(d, night)
          if (side == null) continue
          const v = outcome.value(judged)
          if (v == null) continue
          series.add(side, v)
        }
        // Rough nights are rare, so a rate comparison needs a few of them at all.
        if (outcome.key === "rough" && series.obs.filter(o => o.v > 0).length < 4) continue
        const ins = compareGroups({
          id: `breath_${cause.key}_${outcome.key}`,
          category: "recovery",
          emoji: "",
          title: `${cause.title} & ${outcome.label}`,
          highGroupLabel: cause.high,
          lowGroupLabel: cause.low,
          series,
          higherIsBetter: outcome.higherIsBetter,
          findingTemplate: (hi, lo, l) => outcome.say(hi, lo, l.high, l.low, cause.prep),
        })
        if (!ins) continue
        if (cause.coverage) ins.coverage = cause.coverage
        insights.push(ins)
      }
    }
  }

  return insights
  } // end deriveInsights

  const insights = deriveInsights(allDays)

  // ── Consistency, streaks & absence ─────────────────────────────────
  //
  // Three families deliberately kept OUTSIDE deriveInsights, because that
  // function is re-run on weekday-only days as the weekend guard — a filter
  // that shreds every notion of "consecutive nights" or "last 14 days".
  // Their ids are unique, so the guard below no-ops on them (`wk` undefined),
  // which is what we want: these are already time-aware, they don't need a
  // weekend twin.
  //
  // Consistency asks whether a metric being close to its usual value beats
  // a scattered version of the same metric. Streaks ask whether the third
  // short night hurts differently than the first. Absence notices what you
  // used to do and haven't recently, and reports how that period reads
  // against the days when you did do it. Onset (first weeks of a new habit)
  // and withdrawal (weeks after stopping one) need pre-window history to be
  // done honestly, so they wait for a future pass.

  if (allDays.length >= 21) {
    const byDate = new Map(allDays.map(d => [d.date, d]))
    const firstDate = allDays[0].date
    const lastDate = allDays[allDays.length - 1].date
    const dense: DayData[] = []
    for (
      let ts = Date.parse(firstDate + "T12:00:00Z");
      ts <= Date.parse(lastDate + "T12:00:00Z");
      ts += 86400000
    ) {
      const dateStr = new Date(ts).toISOString().slice(0, 10)
      dense.push(byDate.get(dateStr) ?? { date: dateStr })
    }

    // ── Consistency ────────────────────────────────────────────────
    // Compare next-day energy/mood on days close to the personal median for
    // a rhythm metric against days far from it. Uses median rather than mean
    // for robustness — one outlier week shouldn't move the yardstick.
    const consistencyFamily = (
      id: string,
      label: string,
      emoji: string,
      accessor: (d: DayData) => number | null | undefined,
      regularWithin: number,
      scatteredBeyond: number,
    ) => {
      const vals = dense.map(accessor).filter((v): v is number => v != null && Number.isFinite(v))
      if (vals.length < 14) return
      const centre = median(vals)
      const regEnergySplit = new Split()
      const regMoodSplit = new Split()
      for (let i = 0; i < dense.length - 1; i++) {
        const v = accessor(dense[i])
        if (v == null || !Number.isFinite(v)) continue
        const off = Math.abs(v - centre)
        const isReg = off <= regularWithin
        const isScat = off > scatteredBeyond
        if (!isReg && !isScat) continue
        const next = dense[i + 1]
        if (next.energy != null) regEnergySplit.add(isReg, next.energy)
        if (next.mood != null) regMoodSplit.add(isReg, next.mood)
      }
      const eIns = compareGroups({
        id: `consistency_${id}_energy`, category: "consistency", emoji,
        title: `${label} Consistency & Next-Day Energy`,
        highGroupLabel: `regular ${label.toLowerCase()}`,
        lowGroupLabel: `scattered ${label.toLowerCase()}`,
        series: regEnergySplit,
        findingTemplate: (h, l) =>
          `Close to your usual ${label.toLowerCase()}, next-day energy averages ${h}; on scattered days, ${l}`,
      })
      if (eIns) insights.push(eIns)
      const mIns = compareGroups({
        id: `consistency_${id}_mood`, category: "consistency", emoji,
        title: `${label} Consistency & Next-Day Mood`,
        highGroupLabel: `regular ${label.toLowerCase()}`,
        lowGroupLabel: `scattered ${label.toLowerCase()}`,
        series: regMoodSplit,
        findingTemplate: (h, l) =>
          h > l
            ? `Close to your usual ${label.toLowerCase()}, next-day mood averages ${h} vs ${l} on scattered days`
            : `Consistent ${label.toLowerCase()} doesn't lift your mood — ${h} vs ${l} on scattered days`,
      })
      if (mIns) insights.push(mIns)
    }

    // Sleep length in hours; wake time / meal time in minutes after midnight.
    consistencyFamily("sleep_duration", "Sleep Length", "🌙",
      d => d.sleepDuration, 0.5, 1.5)
    consistencyFamily("wake_time", "Wake Time", "☀️",
      d => d.firstUnlockMin, 30, 90)
    consistencyFamily("meal_time", "Last-Meal Time", "🍽️",
      d => d.lastMealMin, 60, 120)

    // ── Streaks ────────────────────────────────────────────────────
    // Count how many consecutive days a predicate held true, ending at each
    // index. Then compare "the day after a long streak" with "the day after
    // an isolated one" — a comparison invisible to the single-day families.
    const streakLen = (predicate: (d: DayData) => boolean): number[] => {
      const out = new Array<number>(dense.length).fill(0)
      let run = 0
      for (let i = 0; i < dense.length; i++) {
        run = predicate(dense[i]) ? run + 1 : 0
        out[i] = run
      }
      return out
    }

    const shortSleep = streakLen(d => d.sleepDuration != null && d.sleepDuration < 7)
    const singleESplit = new Split()
    const singleMSplit = new Split()
    for (let i = 0; i < dense.length - 1; i++) {
      const n = shortSleep[i]
      const next = dense[i + 1]
      if (n === 1) {
        if (next.energy != null) singleESplit.add(true, next.energy)
        if (next.mood != null) singleMSplit.add(true, next.mood)
      } else if (n >= 3) {
        if (next.energy != null) singleESplit.add(false, next.energy)
        if (next.mood != null) singleMSplit.add(false, next.mood)
      }
    }
    const shortE = compareGroups({
      id: "streak_short_sleep_energy", category: "streaks", emoji: "😩",
      title: "Short-Sleep Streaks & Morning Energy",
      highGroupLabel: "one short night", lowGroupLabel: "3+ short nights in a row",
      series: singleESplit,
      findingTemplate: (h, l) =>
        `Morning after one short night: energy ${h}. Morning after three or more in a row: ${l}`,
    })
    if (shortE) insights.push(shortE)
    const shortM = compareGroups({
      id: "streak_short_sleep_mood", category: "streaks", emoji: "🥀",
      title: "Short-Sleep Streaks & Mood",
      highGroupLabel: "one short night", lowGroupLabel: "3+ short nights in a row",
      series: singleMSplit,
      findingTemplate: (h, l) =>
        `Morning mood after one short night: ${h}. After three or more in a row: ${l}`,
    })
    if (shortM) insights.push(shortM)

    // Back-to-back drinking. The HRV recorded for the morning is the
    // consequence of the night before it — so day D+1 records the effect of
    // day D's alcohol.
    const alc = streakLen(d => (d.alcoholG ?? 0) > 0)
    const alcSingleSplit = new Split()
    for (let i = 0; i < dense.length - 1; i++) {
      const n = alc[i]
      const nextHrv = dense[i + 1].hrv
      if (nextHrv == null) continue
      if (n === 1) alcSingleSplit.add(true, nextHrv)
      else if (n >= 2) alcSingleSplit.add(false, nextHrv)
    }
    const alcIns = compareGroups({
      id: "streak_alcohol_hrv", category: "streaks", emoji: "🍷",
      title: "Back-to-Back Drinking Nights & HRV",
      highGroupLabel: "one drinking night", lowGroupLabel: "2+ nights in a row",
      series: alcSingleSplit,
      findingTemplate: (h, l) =>
        `Morning HRV after a single drinking night: ${Math.round(h)}. After two or more nights in a row: ${Math.round(l)}`,
    })
    if (alcIns) insights.push(alcIns)

    // ── Absence ────────────────────────────────────────────────────
    // What you used to do most weeks and haven't in 14+ days. Frame it as
    // "days you did it (older 90d)" vs "the recent gap": the card carries the
    // familiar delta shape, but the story it tells is about a change in
    // behaviour rather than a between-days comparison.
    const GAP_DAYS = 14
    const MIN_PRIOR = 8
    const recentStart = Math.max(0, dense.length - GAP_DAYS)
    const priorDays = dense.slice(0, recentStart)
    const gapDays = dense.slice(recentStart)
    if (gapDays.length >= 7) {
      const absenceCheck = (
        id: string, label: string, emoji: string,
        predicate: (d: DayData) => boolean,
        accessor: (d: DayData) => number | null | undefined,
        metricLabel: string,
      ) => {
        const priorPresent = priorDays.filter(predicate)
        if (priorPresent.length < MIN_PRIOR) return
        const gapPresent = gapDays.filter(predicate)
        // Absent = happened often before, barely at all in the recent window.
        if (gapPresent.length > 1) return
        // Prior days then gap days IS date order, so the labels form two
        // contiguous runs — and block permutation's null is then "any
        // similar chunk of the timeline vs the rest", which is exactly the
        // honest null for a did-the-level-recently-change claim. The old
        // day-shuffle was at its most optimistic on this family.
        const seq = new Split()
        for (const d of priorPresent) {
          const v = accessor(d)
          if (v != null && Number.isFinite(v)) seq.add(true, v)
        }
        for (const d of gapDays) {
          const v = accessor(d)
          if (v != null && Number.isFinite(v)) seq.add(false, v)
        }
        const ins = compareGroups({
          id: `absence_${id}`, category: "absence", emoji,
          title: `Missing: ${label}`,
          // Was "days you did (past 3 months)" — hard-coded, while the window
          // is whatever the user picked (7, 30, 90 or 365 days). On the 30-day
          // view it claimed three months of evidence it did not have.
          highGroupLabel: `days you did it`,
          lowGroupLabel: `the last ${GAP_DAYS} days`,
          series: seq,
          findingTemplate: (h, l) =>
            `"${label}" has not come up in ${GAP_DAYS} days. When it did, ${metricLabel} averaged ${h}; since then, ${l}`,
        })
        if (ins) insights.push(ins)
      }

      // Concrete absences from data already in DayData. Habit/tag names
      // aren't in DayData (only counts), so the walker below picks tags.
      absenceCheck("walking", "walking 20+ min", "🚶",
        d => (d.walkMin ?? 0) >= 20, d => d.mood, "mood")
      absenceCheck("workout", "a workout", "💪",
        d => sourceCovers("workout", d.date) && (d.workoutMin ?? 0) >= 20, d => d.energy, "morning energy")
      absenceCheck("focus", "a focus session", "🎯",
        d => sourceCovers("focus", d.date) && (d.focusMin ?? 0) >= 25, d => d.mood, "mood")

      // Top tags by prior frequency — up to three, only if each is common
      // enough on its own to warrant a card.
      const tagCounts = new Map<string, number>()
      for (const d of priorDays) for (const t of d.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
      const topTags = [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
      for (const [tag] of topTags) {
        absenceCheck(`tag_${tag}`, tag, "🏷️",
          d => (d.tags ?? []).includes(tag), d => d.mood, "mood")
      }
    }

    // ── Onset ──────────────────────────────────────────────────────
    // Tags that started appearing inside the window — nothing for the first
    // stretch, then a run of them. Compare the outcomes on the "new" days
    // to a matched-length baseline of days before it entered your life.
    // Withdrawal (the mirror — outcomes after you stop) needs pre-window
    // context we don't load, so it waits for a future pass.
    const ONSET_QUIET_HEAD = 14   // days that must be silent before the tag counts as new
    const ONSET_MIN_ADOPTIONS = 6 // occurrences after the first — otherwise it's a one-off
    const tagFirstIdx = new Map<string, number>()
    const tagOccurrences = new Map<string, number>()
    for (let i = 0; i < dense.length; i++) {
      for (const t of dense[i].tags ?? []) {
        if (!tagFirstIdx.has(t)) tagFirstIdx.set(t, i)
        tagOccurrences.set(t, (tagOccurrences.get(t) ?? 0) + 1)
      }
    }
    for (const [tag, firstIdx] of tagFirstIdx) {
      if (firstIdx < ONSET_QUIET_HEAD) continue
      if ((tagOccurrences.get(tag) ?? 0) < ONSET_MIN_ADOPTIONS) continue
      // "After" = from first appearance to end; "before" = an equal-length
      // window immediately preceding it (matched length keeps sample sizes
      // comparable and puts the seasons close together too).
      const afterDays = dense.slice(firstIdx)
      const beforeStart = Math.max(0, firstIdx - afterDays.length)
      const beforeDays = dense.slice(beforeStart, firstIdx)
      // Before-days precede after-days, so pushing them in that order keeps
      // the sequence chronological; same segmented-runs argument as the
      // absence family above.
      const onsetMood = new Split()
      const onsetEnergy = new Split()
      for (const d of beforeDays) {
        if (d.mood != null) onsetMood.add(false, d.mood)
        if (d.energy != null) onsetEnergy.add(false, d.energy)
      }
      for (const d of afterDays) {
        if (d.mood != null) onsetMood.add(true, d.mood)
        if (d.energy != null) onsetEnergy.add(true, d.energy)
      }
      const iMood = compareGroups({
        id: `onset_${tag}_mood`, category: "streaks", emoji: "🌱",
        title: `New in your life: ${tag} & Mood`,
        highGroupLabel: `since "${tag}" appeared`,
        lowGroupLabel: `before it started`,
        series: onsetMood,
        findingTemplate: (h, l) =>
          `Since "${tag}" appeared, mood averages ${h}; over the same stretch before, ${l}`,
      })
      if (iMood) insights.push(iMood)
      const iEnergy = compareGroups({
        id: `onset_${tag}_energy`, category: "streaks", emoji: "🌱",
        title: `New in your life: ${tag} & Energy`,
        highGroupLabel: `since "${tag}" appeared`,
        lowGroupLabel: `before it started`,
        series: onsetEnergy,
        findingTemplate: (h, l) =>
          `Since "${tag}" appeared, morning energy averages ${h}; over the same stretch before, ${l}`,
      })
      if (iEnergy) insights.push(iEnergy)
    }

    // ── Two-way interactions ──────────────────────────────────────
    //
    // A curated set on purpose. Testing every pair (predictor × moderator)
    // burns sample size (each split cuts n by roughly a quarter), fills the
    // page with variants of the same story, and gives false-discovery
    // control an impossible job. The tuples here are hypotheses worth
    // asking of most people's data — "does exercise soften alcohol's HRV
    // hit", "does a walk the next day rescue you from a short night".
    //
    // A card only appears when the moderator actually changes the story:
    // either it flips the effect's sign, or it changes the size of the
    // effect by at least a third. A finding that reproduces identically
    // with and without the moderator is not an interaction — it is the
    // main effect, which has its own card elsewhere.
    //
    // The lower-level "compareGroups" helper is deliberately not reused
    // here — that helper reports one delta between two groups, and the
    // story an interaction wants to tell is the difference between two
    // deltas. So the code below builds the four-cell cross-tab itself
    // and formats the finding around the contrast.

    interface InteractionDef {
      id: string
      title: string
      emoji: string
      /** The behaviour being studied — measured on day D. */
      predictor: { label: string; predicate: (d: DayData) => boolean }
      /**
       * Days this question can be asked of at all. Everything else is dropped
       * before the 2×2 is built rather than filed under "didn't do it".
       *
       * A predicate is a boolean, and a day with nothing logged answers
       * `false` to "a drinking day" in exactly the same voice as a day you
       * logged dinner and no drink. One of those is a control and the other
       * is a day nobody wrote anything down.
       *
       * The kinds of ineligibility that go through here, found by auditing
       * what every predicate reads when its source is silent:
       *
       *   the diary was shut — the alcohol predictors below said
       *     `(d.alcoholG ?? 0) > 0`, bypassing `drankDay`, which is the one
       *     definition of a drinking day everywhere else in this file
       *   the source was not connected yet — `sourceCovers`, for a workout
       *     moderator that read every pre-Strava day as a rest day, and a
       *     calendar predictor that read every pre-sync day as quiet
       *   the field was never written — a night the ring missed is not a
       *     7h+ night, and a day with no meal logged has no meal time
       */
      eligible?: (d: DayData) => boolean
      /**
       * The number being watched — measured on day D or D+1.
       *
       * Anything that happens DURING day D can only show up in the record
       * dated D+1: that is the night after it, and the check-in dated D+1 is
       * the morning after it. Seven of these read the record dated D — the
       * night BEFORE the drink, the late meal or the busy calendar — so a bad
       * night followed by a boozy evening came out as the evening's effect.
       */
      outcome: {
        label: string
        nextDay: boolean
        accessor: (d: DayData) => number | null | undefined
        higherIsBetter: boolean
      }
      /** The condition that might change the effect, measured on day D. */
      moderator: {
        key: string
        onLabel: string
        offLabel: string
        /**
         * null = this day cannot say. A drinking day with no meal logged has
         * no dinner time; filing it under "when it was later" compared four
         * real early dinners against eight days with no dinner data at all.
         */
        predicate: (d: DayData) => boolean | null
      }
    }

    const INTERACTIONS: InteractionDef[] = [
      {
        id: "alcohol_hrv_by_workout",
        title: "Does a workout soften what drinking does to HRV?",
        emoji: "🍷",
        eligible: d => drankDay(d) != null,
        predictor: { label: "drinking day", predicate: d => drankDay(d) === true },
        outcome: { label: "morning HRV", nextDay: true, accessor: d => d.hrv, higherIsBetter: true },
        moderator: { key: "workout", onLabel: "with a workout that day", offLabel: "without a workout",
                     predicate: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) >= 20 : null) },
      },
      {
        id: "alcohol_sleep_by_early_dinner",
        title: "Does an early dinner soften what drinking does to sleep?",
        emoji: "🌙",
        eligible: d => drankDay(d) != null,
        predictor: { label: "drinking day", predicate: d => drankDay(d) === true },
        outcome: { label: sleepOutLabel, nextDay: true, accessor: d => sleepOut(d), higherIsBetter: true },
        moderator: { key: "early_dinner", onLabel: "when dinner was before 8pm", offLabel: "when it was later",
                     predicate: d => (d.lastMealMin == null ? null : d.lastMealMin < 20 * 60) },
      },
      // The short night is the one that ended on morning D, so the workout
      // that might rescue it is day D's, and the mood it rescues is the one
      // checked in on morning D+1 — the first reading taken after the
      // workout. The workout used to come from D+1, after the check-in it
      // was credited with. A night with no ring record is not a 7h+ night.
      {
        id: "short_sleep_mood_by_next_workout",
        title: "Does a workout rescue your mood after a short night?",
        emoji: "💪",
        eligible: d => d.sleepDuration != null,
        predictor: { label: "night under 7h", predicate: d => d.sleepDuration != null && d.sleepDuration < 7 },
        outcome: { label: "next-day mood", nextDay: true, accessor: d => d.mood, higherIsBetter: true },
        moderator: { key: "workout_next", onLabel: "when you worked out that day",
                     offLabel: "when you didn't",
                     predicate: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) >= 20 : null) },
      },
      {
        id: "short_sleep_energy_by_next_workout",
        title: "Does a workout rescue your energy after a short night?",
        emoji: "🏃",
        eligible: d => d.sleepDuration != null,
        predictor: { label: "night under 7h", predicate: d => d.sleepDuration != null && d.sleepDuration < 7 },
        outcome: { label: "next-day energy", nextDay: true, accessor: d => d.energy, higherIsBetter: true },
        moderator: { key: "workout_next", onLabel: "when you worked out that day",
                     offLabel: "when you didn't",
                     predicate: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) >= 20 : null) },
      },
      {
        id: "alcohol_efficiency_by_early_dinner",
        title: "Does an early dinner protect your sleep efficiency when you drink?",
        emoji: "🍷",
        eligible: d => drankDay(d) != null,
        predictor: { label: "drinking day", predicate: d => drankDay(d) === true },
        outcome: { label: "sleep efficiency", nextDay: true, accessor: d => d.sleepEfficiency, higherIsBetter: true },
        moderator: { key: "early_dinner", onLabel: "when dinner was before 8pm", offLabel: "when it was later",
                     predicate: d => (d.lastMealMin == null ? null : d.lastMealMin < 20 * 60) },
      },
      {
        id: "long_calendar_sleep_by_workout",
        title: "Does a workout protect your sleep on a busy day?",
        emoji: "📅",
        eligible: d => calendarCovers(d.date),
        predictor: { label: "busy day (5+ events)", predicate: d => (d.eventCount ?? 0) >= 5 },
        outcome: { label: sleepOutLabel, nextDay: true, accessor: d => sleepOut(d), higherIsBetter: true },
        moderator: { key: "workout", onLabel: "with a workout that day", offLabel: "without one",
                     predicate: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) >= 20 : null) },
      },
      {
        // The check-in dated D is the morning BEFORE the workout; the first
        // energy reading after it is the next morning's. The moderator stays
        // on D, where sleepDuration is the night before the workout.
        id: "workout_energy_by_sleep_prior",
        title: "Does a workout give you more energy when you slept well first?",
        emoji: "😴",
        eligible: d => sourceCovers("workout", d.date),
        predictor: { label: "workout day", predicate: d => (d.workoutMin ?? 0) >= 20 },
        outcome: { label: "next-morning energy", nextDay: true, accessor: d => d.energy, higherIsBetter: true },
        moderator: { key: "slept_well_prior", onLabel: "on well-rested days", offLabel: "on tired ones",
                     predicate: d => (d.sleepDuration == null ? null : d.sleepDuration >= 7) },
      },
      {
        id: "screen_sleep_by_late_use",
        title: "Does a regular wake time blunt what screen time does to sleep?",
        emoji: "📱",
        predictor: { label: "a heavy screen day", predicate: () => false /* set below */ },
        outcome: { label: sleepOutLabel, nextDay: true, accessor: d => sleepOut(d), higherIsBetter: true },
        moderator: { key: "regular_wake", onLabel: "on days with a regular wake time",
                     offLabel: "on scattered ones", predicate: () => null /* set below */ },
      },
      {
        id: "alcohol_energy_by_water",
        title: "Does water change how you feel the day after drinking?",
        emoji: "💧",
        eligible: d => drankDay(d) != null,
        predictor: { label: "drinking day", predicate: d => drankDay(d) === true },
        outcome: { label: "next-day energy", nextDay: true, accessor: d => d.energy, higherIsBetter: true },
        moderator: { key: "hydrated", onLabel: `when you drank ${waterLabel}+ of fluid`,
                     offLabel: "when you didn't",
                     predicate: d => (d.waterMl ?? 0) >= cuts.water.at },
      },
      {
        // A day with no meal logged has no meal time, early or late.
        id: "late_meal_sleep_by_alcohol",
        title: "Do late meals cost more sleep when there was also a drink?",
        emoji: "🍽️",
        eligible: d => d.lastMealMin != null,
        predictor: { label: "late-meal day (after 9pm)",
                     predicate: d => d.lastMealMin != null && d.lastMealMin >= 21 * 60 },
        outcome: { label: sleepOutLabel, nextDay: true, accessor: d => sleepOut(d), higherIsBetter: true },
        moderator: { key: "alcohol", onLabel: "when alcohol was also involved",
                     offLabel: "on dry late-meal days",
                     predicate: drankDay },
      },
    ]

    // Personal thresholds for the interactions that need them, computed once.
    const screenVals = dense.map(d => d.screenTimeMin).filter((v): v is number => v != null && v > 0)
    const screenP66 = screenVals.length >= 10
      ? [...screenVals].sort((a, b) => a - b)[Math.floor(screenVals.length * 0.66)]
      : Number.POSITIVE_INFINITY
    const wakeVals = dense.map(d => d.firstUnlockMin).filter((v): v is number => v != null)
    const wakeMedian = wakeVals.length >= 10 ? median(wakeVals) : 0
    // Point the two placeholders at the personal thresholds now they exist.
    for (const def of INTERACTIONS) {
      if (def.id === "screen_sleep_by_late_use") {
        def.predictor.predicate = d => sourceCovers("screen", d.date) && (d.screenTimeMin ?? 0) >= screenP66
        def.eligible = d => sourceCovers("screen", d.date)
        def.moderator.predicate = d => (d.firstUnlockMin == null ? null :
          Math.abs(d.firstUnlockMin - wakeMedian) <= 30)
      }
    }

    const MIN_CELL = 4  // need this many days in each of the four cells
    const CHANGE_THRESHOLD = 0.35  // effect size must shift ≥35% or flip sign
    for (const def of INTERACTIONS) {
      const cells: { on: { yes: number[]; no: number[] }, off: { yes: number[]; no: number[] } } = {
        on:  { yes: [], no: [] },
        off: { yes: [], no: [] },
      }
      for (let i = 0; i < dense.length - (def.outcome.nextDay ? 1 : 0); i++) {
        const day = dense[i]
        if (def.eligible && !def.eligible(day)) continue
        if (!def.predictor.predicate(day)) {
          // Also need the "did NOT do predictor" side for comparison.
          const outcomeDay = def.outcome.nextDay ? dense[i + 1] : day
          const val = def.outcome.accessor(outcomeDay)
          if (val == null || !Number.isFinite(val)) continue
          const mod = def.moderator.predicate(day)
          if (mod == null) continue
          ;(mod ? cells.on : cells.off).no.push(val)
          continue
        }
        const outcomeDay = def.outcome.nextDay ? dense[i + 1] : day
        const val = def.outcome.accessor(outcomeDay)
        if (val == null || !Number.isFinite(val)) continue
        const mod = def.moderator.predicate(day)
        if (mod == null) continue
        ;(mod ? cells.on : cells.off).yes.push(val)
      }

      if (cells.on.yes.length < MIN_CELL || cells.on.no.length < MIN_CELL) continue
      if (cells.off.yes.length < MIN_CELL || cells.off.no.length < MIN_CELL) continue

      const onEffect = r1(avg(cells.on.yes) - avg(cells.on.no))
      const offEffect = r1(avg(cells.off.yes) - avg(cells.off.no))
      const swings = Math.sign(onEffect) !== Math.sign(offEffect)
      const shrinks = Math.abs(offEffect) > 0 &&
        Math.abs(offEffect - onEffect) / Math.abs(offEffect) >= CHANGE_THRESHOLD
      if (!swings && !shrinks) continue

      // Frame the story around whichever effect is larger — that's the story
      // that changes when the moderator is present.
      const dominant = Math.abs(offEffect) >= Math.abs(onEffect) ? "off" : "on"
      const dominantLabel = dominant === "off" ? def.moderator.offLabel : def.moderator.onLabel
      const otherLabel = dominant === "off" ? def.moderator.onLabel : def.moderator.offLabel
      const dominantEffect = dominant === "off" ? offEffect : onEffect
      const otherEffect = dominant === "off" ? onEffect : offEffect
      const direction = dominantEffect >= 0 ? "lifts" : "drops"
      const bigger = Math.abs(dominantEffect)
      const smaller = Math.abs(otherEffect)

      // A single "insight" value for the ordering: how much the moderator
      // moves the effect. Use the difference between the two effects as the
      // delta — that IS the interaction.
      const interactionDelta = ((offEffect - onEffect) / (Math.abs(offEffect) || 1)) * 100

      insights.push({
        id: `interaction_${def.id}`,
        category: "interactions",
        emoji: def.emoji,
        title: def.title,
        finding: swings
          ? `${def.predictor.label} ${direction} ${def.outcome.label} by ${bigger} ${dominantLabel} — but ${otherLabel} the effect flips to ${otherEffect > 0 ? "+" : ""}${otherEffect}`
          : `${def.predictor.label} ${direction} ${def.outcome.label} by ${bigger} ${dominantLabel}; ${otherLabel} the same change is only ${smaller}`,
        delta: Math.round(interactionDelta * 10) / 10,
        highGroupLabel: dominantLabel,
        lowGroupLabel: otherLabel,
        highGroupAvg: r1(avg(dominant === "off" ? cells.off.yes : cells.on.yes)),
        lowGroupAvg: r1(avg(dominant === "off" ? cells.on.yes : cells.off.yes)),
        highGroupN: (dominant === "off" ? cells.off.yes.length : cells.on.yes.length),
        lowGroupN: (dominant === "off" ? cells.on.yes.length : cells.off.yes.length),
        confident: cells.on.yes.length + cells.off.yes.length >= 20,
        // The effect-change threshold above says the moderator moved the
        // story enough to be worth a card; this says the move is bigger than
        // shuffling the same days around produces. Both are needed — with
        // four cells of four days, a 35% shift is well within what chance
        // manages, and this family used to ship those as findings.
        pValue: permutationsOn
          ? interactionPermutationP(cells.on.yes, cells.on.no, cells.off.yes, cells.off.no,
                                    `interaction_${def.id}`)
          : 1,
        tier: "noise",
      })
    }

    // ── Combinations: two and three things at once ────────────────
    //
    // The interactions above ask whether a moderator changes an effect. This
    // asks the blunter question people actually have: "when I do A AND B
    // (and C) on the same day, how do I wake up?" A conjunction is a single
    // predictor, so it gets the ordinary two-group comparison, the block
    // permutation test and the weekend guard like any other card.
    //
    // What keeps it from being a fishing trip: a combination has to EARN its
    // card by beating the best thing inside it. A pair must move the outcome
    // at least a third more than either ingredient alone; a triple a third
    // more than any of its pairs — otherwise the card would only restate a
    // main effect that already has one. Triples are grown only from pairs
    // that passed, so the search is apriori-shaped and the number of tests
    // stays small enough for the FDR step to mean something. Every outcome is
    // read the NEXT morning: the day's behaviour, then the night's verdict.
    interface ComboCondition {
      key: string
      /** Title form — "Alcohol", "Late meal". */
      short: string
      /** Sentence form — "alcohol", "a late meal". */
      label: string
      /**
       * true = it happened, false = a genuine control, null = this day cannot
       * say — the same tri-state a `SleepCause` has, and for the same reason.
       *
       * It used to be a plain boolean, and `dense` fills the calendar with
       * bare `{ date }` objects for days with nothing in them at all. Every
       * one of those answered "no alcohol, no workout, no heavy screen, not
       * busy" in the same voice as a day that genuinely had none of those —
       * and then triples were grown out of the agreement.
       */
      test: (d: DayData) => boolean | null
    }
    //
    // Each `test` says how it knows the day cannot answer, and they are three
    // different kinds of not-knowing:
    //
    //   the diary was shut      — `logged` is false, so a zero is the app's
    //                             silence rather than the user's
    //   the ring wrote nothing  — the field is simply null
    //   the source did not yet  — `sourceCovers`, for the ones that get
    //   exist                     connected partway through the window
    const COMBO_CONDITIONS: ComboCondition[] = [
      // drankDay is the one definition of a drinking day, shared with the
      // sleep panel and the HRV cards. It already sets silent days aside.
      { key: "alcohol", short: "Alcohol", label: "alcohol", test: drankDay },
      { key: "caffeine", short: "Heavy caffeine", label: `${cafLabel} of caffeine`, test: d => (d.logged ? (d.caffeineMg ?? 0) >= cuts.caffeine.at : null) },
      // A logged day with no meal in it is not an early dinner; it is a day
      // the food tab went untouched, which most logged days are.
      { key: "late_meal", short: "Late meal", label: "a late meal", test: d => (d.lastMealMin == null ? null : d.lastMealMin >= 21 * 60) },
      { key: "short_night", short: "Short night", label: "a short night before", test: d => (d.sleepDuration == null ? null : d.sleepDuration < 7) },
      { key: "workout", short: "Workout", label: "a workout", test: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) >= 20 : null) },
      { key: "hydrated", short: "Hydrated", label: `${waterLabel}+ of fluid`, test: d => (d.logged ? (d.waterMl ?? 0) >= cuts.water.at : null) },
      { key: "busy", short: "Busy day", label: "a busy calendar", test: d => (sourceCovers("calendar", d.date) ? (d.eventCount ?? 0) >= 5 : null) },
      { key: "screen", short: "Heavy screen", label: "heavy screen time", test: d => (sourceCovers("screen", d.date) ? (d.screenTimeMin ?? 0) >= screenP66 : null) },
      { key: "stress", short: "High stress", label: stressLabel, test: d => (d.stressHighMin == null ? null : d.stressHighMin >= cuts.stress.at) },
      { key: "away", short: "Away", label: "a day away from home", test: d => (d.presence == null ? null : d.presence === "away") },
    ]
    const COMBO_OUTCOMES: { key: string; label: string; emoji: string; accessor: (d: DayData) => number | null | undefined }[] = [
      { key: "sleep", label: sleepOutLabel, emoji: "😴", accessor: d => sleepOut(d) },
      { key: "hrv", label: "morning HRV", emoji: "💓", accessor: d => d.hrv },
      { key: "readiness", label: "readiness", emoji: "🔋", accessor: d => d.readiness },
      { key: "energy", label: "next-day energy", emoji: "⚡", accessor: d => d.energy },
      { key: "mood", label: "next-day mood", emoji: "🙂", accessor: d => d.mood },
    ]

    // Fewer days than this on either side and the comparison cannot carry a
    // claim — the same footing the weekend guard demands.
    const MIN_COMBO_DAYS = 8
    // A third more than the best ingredient, in the same direction.
    const COMBO_GAIN = 1.34
    // Below this a "combination" is noise dressed up, whatever its parts did.
    const COMBO_MIN_ABS = 5
    // Per outcome; every extra card is FDR budget spent for everyone else.
    const COMBO_MAX_PER_OUTCOME = 3

    // A condition nobody's data ever meets (or always meets) can only make
    // empty cells; drop it before it multiplies through the pairs.
    //
    // Counted over the days that can ANSWER, not over the calendar. `null` is
    // falsy, so the old `dense.filter(c.test)` quietly counted every unknown
    // day on the control side — which is how a source connected three weeks
    // ago could look like a condition with ten months of clean controls.
    const active = COMBO_CONDITIONS.filter(c => {
      let yes = 0, no = 0
      for (const d of dense) {
        const side = c.test(d)
        if (side === true) yes++
        else if (side === false) no++
      }
      return yes >= MIN_COMBO_DAYS && no >= MIN_COMBO_DAYS
    })

    // Day-ordered observations: the conjunction on day D against the next
    // morning's reading, so the block permutation sees the real sequence.
    const comboSeries = (conds: ComboCondition[], accessor: (d: DayData) => number | null | undefined): Split => {
      const s = new Split()
      for (let i = 0; i < dense.length - 1; i++) {
        const v = accessor(dense[i + 1])
        if (v == null || !Number.isFinite(v)) continue
        // Every ingredient has to be able to answer. One unknown among three
        // makes the conjunction unknown too — `every` would have read it as a
        // no and filed the day as a control, which is the whole bug.
        const sides = conds.map(c => c.test(dense[i]))
        if (sides.some(x => x == null)) continue
        s.add(sides.every(Boolean), v)
      }
      return s
    }
    // Effect size alone — the cheap read used to rank ingredients. The
    // permutation test runs once, on the card that survives.
    const comboDelta = (s: Split): number | null => {
      const hi = s.high, lo = s.low
      if (hi.length < MIN_COMBO_DAYS || lo.length < MIN_COMBO_DAYS) return null
      const h = avg(hi), l = avg(lo)
      const base = Math.abs(l) || Math.abs(h)
      return base ? ((h - l) / base) * 100 : null
    }
    // The strongest of the parts, signed — what the whole has to beat.
    const strongest = (parts: (number | undefined)[]): number =>
      parts.reduce<number>((best, p) => (p != null && Math.abs(p) > Math.abs(best) ? p : best), 0)
    const earns = (delta: number, best: number): boolean =>
      Math.abs(delta) >= COMBO_MIN_ABS &&
      (best === 0 || (Math.sign(delta) === Math.sign(best) && Math.abs(delta) >= Math.abs(best) * COMBO_GAIN))
    const andList = (labels: string[]) =>
      labels.length <= 2 ? labels.join(" and ") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`

    for (const outcome of COMBO_OUTCOMES) {
      const single = new Map<string, number>()
      for (const c of active) {
        const d = comboDelta(comboSeries([c], outcome.accessor))
        if (d != null) single.set(c.key, d)
      }

      type Combo = { conds: ComboCondition[]; delta: number; series: Split; beats: { label: string; delta: number } }
      const pairDelta = new Map<string, number>()
      const pairs: Combo[] = []
      for (let a = 0; a < active.length; a++) {
        for (let b = a + 1; b < active.length; b++) {
          const conds = [active[a], active[b]]
          const series = comboSeries(conds, outcome.accessor)
          const delta = comboDelta(series)
          if (delta == null) continue
          pairDelta.set(`${active[a].key}+${active[b].key}`, delta)
          const sa = single.get(active[a].key), sb = single.get(active[b].key)
          const best = strongest([sa, sb])
          if (!earns(delta, best)) continue
          const beatsLabel = best === sa ? active[a].short : active[b].short
          pairs.push({ conds, delta, series, beats: { label: `${beatsLabel.toLowerCase()} alone`, delta: best } })
        }
      }

      const triples: Combo[] = []
      const seenTriple = new Set<string>()
      for (const pair of pairs) {
        for (const c of active) {
          if (pair.conds.includes(c)) continue
          const conds = [...pair.conds, c].sort((x, y) => active.indexOf(x) - active.indexOf(y))
          const key = conds.map(k => k.key).join("+")
          if (seenTriple.has(key)) continue
          seenTriple.add(key)
          const series = comboSeries(conds, outcome.accessor)
          const delta = comboDelta(series)
          if (delta == null) continue
          const subs = [[0, 1], [0, 2], [1, 2]].map(([x, y]) => ({
            label: `${conds[x].short} + ${conds[y].short}`.toLowerCase(),
            delta: pairDelta.get(`${conds[x].key}+${conds[y].key}`),
          }))
          const best = strongest(subs.map(s => s.delta))
          if (!earns(delta, best)) continue
          const beatsSub = subs.find(s => s.delta === best)
          triples.push({ conds, delta, series, beats: { label: beatsSub ? `${beatsSub.label} together` : "either pair", delta: best } })
        }
      }

      // A triple already tells its pairs' story better than they do, so a
      // pair inside an emitted triple steps aside for it.
      const coveredByTriple = (p: Combo) =>
        triples.some(t => p.conds.every(c => t.conds.includes(c)))
      const candidates = [...triples, ...pairs.filter(p => !coveredByTriple(p))]
        .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
        .slice(0, COMBO_MAX_PER_OUTCOME)

      for (const combo of candidates) {
        const labels = combo.conds.map(c => c.label)
        const ins = compareGroups({
          // Outcome first, then the ingredients. experiment-suggest.ts reads
          // this shape to offer "Run this as an experiment" — every other id in
          // the file ends in what it measured, so it had been reading a
          // condition where the outcome is and offering these cards nothing.
          id: `combo_${outcome.key}_${combo.conds.map(c => c.key).join("_")}`,
          category: "interactions",
          emoji: outcome.emoji,
          title: `${combo.conds.map(c => c.short).join(" + ")} → ${outcome.label}`,
          highGroupLabel: `days with ${andList(labels)}`,
          lowGroupLabel: "all other days",
          series: combo.series,
          minN: MIN_COMBO_DAYS,
          // Two sentences. One ran to thirty-one words and ended on a bare
          // percentage whose base was never stated — the card's own delta
          // already shows the size, so the sentence only has to say which
          // combination it is and what it beat.
          findingTemplate: (hi, lo) =>
            `${andList(labels)} together: ${outcome.label} averaged ${hi}, against ${lo} after any other day. ` +
            `That is a wider gap than ${combo.beats.label} opens on its own.`,
        })
        if (ins) insights.push(ins)
      }
    }

    // ── Body measurements ─────────────────────────────────────────
    //
    // Weight is not a day-level number. It moves a kilo on salt, water and
    // the hour of the weigh-in, and today's reading is mostly yesterday's
    // reading — which is precisely the autocorrelation a permutation test
    // assumes away. Comparing weight LEVELS between two groups of days would
    // produce confident nonsense: the groups would differ because weeks
    // differ, not because the behaviour does.
    //
    // The question that survives is the other way round. Between two
    // weigh-ins the number either rose or fell, and those stretches can be
    // compared on what was going on during them. Each span is then one
    // observation, spans never overlap, and the thing being compared is an
    // ordinary behaviour average rather than a number carrying its own
    // history.
    //
    // Body fat percentage is left out on purpose. Consumer scales measure
    // impedance and infer the rest, and the inference tracks hydration more
    // closely than fat, so a family built on it would mostly be reporting how
    // much water someone had drunk that morning.

    const bodySpans = (accessor: (d: DayData) => number | undefined, noiseFloor: number) => {
      const MIN_GAP = 3   // any shorter and the change is the scale talking
      const MAX_GAP = 21  // any longer and "what you were doing" stops meaning much
      const marks: { i: number; v: number }[] = []
      dense.forEach((d, i) => {
        const v = accessor(d)
        if (v != null && Number.isFinite(v)) marks.push({ i, v })
      })
      const spans: { from: number; to: number; change: number }[] = []
      let anchor = marks[0]
      if (!anchor) return spans
      for (const m of marks.slice(1)) {
        const gap = m.i - anchor.i
        // Walking anchor to anchor keeps the spans non-overlapping, so no day
        // is counted twice however often the scale gets stepped on.
        if (gap < MIN_GAP) continue
        if (gap <= MAX_GAP) spans.push({ from: anchor.i, to: m.i, change: m.v - anchor.v })
        anchor = m
      }
      // A span inside the noise floor didn't rise or fall; it was the same
      // number twice. Forcing it onto one side would fill both groups with
      // days that belong to neither.
      return spans.filter(sp => Math.abs(sp.change) >= noiseFloor)
    }

    // The mean of a behaviour over the days between two weigh-ins. Those are
    // the days that could have moved the number; the anchor day already gave
    // up its reading.
    const spanMean = (
      sp: { from: number; to: number },
      per: (d: DayData) => number | null,
    ): number | null => {
      const vals: number[] = []
      for (let i = sp.from + 1; i <= sp.to; i++) {
        const v = per(dense[i])
        if (v != null && Number.isFinite(v)) vals.push(v)
      }
      // Half the days have to carry the number, or a single logged lunch ends
      // up standing in for a fortnight of eating. Behaviours that read absence
      // as zero — you logged no drinks, so you drank nothing — always pass.
      if (vals.length * 2 < sp.to - sp.from) return null
      return avg(vals)
    }

    const BODY_MEASURES: {
      key: string; label: string; emoji: string
      accessor: (d: DayData) => number | undefined
      /** Below this the two readings are the same number twice. */
      noiseFloor: number
    }[] = [
      { key: "weight", label: "weight", emoji: "⚖️", accessor: d => d.weightKg, noiseFloor: 0.4 },
      { key: "waist", label: "waist", emoji: "📏", accessor: d => d.waistCm, noiseFloor: 1 },
    ]

    // Curated for the same reason the interactions above are: every extra pair
    // costs the whole run some of its false-discovery budget.
    const BODY_BEHAVIOURS: {
      key: string; label: string; unit: string
      per: (d: DayData) => number | null
      fmt?: (v: number) => string
    }[] = [
      { key: "calories", label: "Calories", unit: "kcal a day", per: d => d.calories ?? null },
      { key: "protein", label: "Protein", unit: "g of protein a day", per: d => d.proteinG ?? null },
      { key: "alcohol", label: "Alcohol", unit: "g of alcohol a day", per: d => d.alcoholG ?? 0 },
      { key: "workout", label: "Workouts", unit: "minutes of exercise a day", per: d => (sourceCovers("workout", d.date) ? (d.workoutMin ?? 0) : null) },
      { key: "steps", label: "Steps", unit: "steps a day", per: d => d.steps ?? null },
      { key: "sleep", label: "Sleep", unit: "hours of sleep a night", per: d => d.sleepDuration ?? null,
        fmt: v => v.toFixed(1) },
    ]

    for (const measure of BODY_MEASURES) {
      const spans = bodySpans(measure.accessor, measure.noiseFloor)
      if (spans.length < 10) continue
      for (const beh of BODY_BEHAVIOURS) {
        // Spans are walked anchor to anchor, so this sequence is
        // chronological too; blocks here are runs of adjacent stretches.
        const seq = new Split()
        for (const sp of spans) {
          const v = spanMean(sp, beh.per)
          if (v == null) continue
          seq.add(sp.change > 0, v)
        }
        const fmt = beh.fmt ?? ((v: number) => String(Math.round(v)))
        // "Rose" is the high group so the percentage reads as "this much more
        // of it on the stretches the number climbed" — a statement about the
        // association and not about whether climbing is good. This app takes
        // no view on that: healthyWeightRange has an under end as well as an
        // over one, and the finding text below says which way round it is.
        const ins = compareGroups({
          id: `body_${measure.key}_${beh.key}`,
          category: "body",
          emoji: measure.emoji,
          title: `${beh.label} & ${measure.label} change`,
          highGroupLabel: `stretches your ${measure.label} rose`,
          lowGroupLabel: "stretches it fell",
          series: seq,
          findingTemplate: (hi, lo) =>
            `Between weigh-ins where your ${measure.label} climbed you averaged ${fmt(hi)} ${beh.unit}; between the ones where it dropped, ${fmt(lo)}`,
        })
        if (ins) insights.push(ins)
      }
    }
  }


  // Re-tier once the lag families are folded in, so FDR is fair across all.
  assignTiers(insights)

  // Weekend guard: alcohol, late meals, spending, music and screen time all
  // cluster on weekends — and so does sleeping in. An effect that collapses or
  // flips once weekends are excluded is probably the weekend, not the habit.
  permutationsOn = false
  let weekdayVersions: Map<string, InsightResult>
  try {
    weekdayVersions = new Map(
      deriveInsights(allDays.filter(d => !isWeekendDate(d.date))).map(i => [i.id, i]),
    )
  } finally {
    permutationsOn = true
  }
  for (const ins of insights) {
    const wk = weekdayVersions.get(ins.id)
    // A handful of weekdays a side cannot call a collapse: with five values
    // per group, a 35% shrink is what shuffling the same numbers produces.
    // The flag claims "the weekend explains this", so it needs a footing of
    // its own — eight per group keeps it reachable on a 30-day window.
    if (!wk || wk.highGroupN < 8 || wk.lowGroupN < 8) continue
    if (Math.sign(wk.delta) !== Math.sign(ins.delta) || Math.abs(wk.delta) < Math.abs(ins.delta) * 0.35) {
      ins.weekendDriven = true
      // The weekday-only number was always computed and thrown away; keeping
      // it lets the card show how much of the effect the weekend was.
      ins.weekdayDelta = wk.delta
    }
  }

  return { insights: rankPatterns(insights), totalDays }
}
