// Turning stored GPS points into check-ins, without anyone opening the app.
//
// Place check-ins used to need the dashboard open: it sampled the position
// once every couple of hours and logged wherever you were. A coffee at a
// saved café that you never opened the app around simply never happened, and
// imported history produced nothing until you scrolled to that day's map.
//
// This reads the points the app already stores — OwnTracks in the background,
// or a Google Timeline import — and records the visits in them.
//
// A visit is a *dwell*: consecutive points inside one saved place, spanning at
// least MIN_DWELL_MIN. Passing the café on the tram makes one or two points
// and no dwell, so it logs nothing. Leaving and coming back later is two
// visits, because accurate fixes outside the place break the run.

import { prisma } from "@/lib/prisma"
import { matchSavedPlace, type PlaceLike } from "@/lib/places"

/** Below this, it's passing through rather than being somewhere. */
export const MIN_DWELL_MIN = 20

/**
 * A gap this long used to end the current dwell even inside the same place.
 * Indoor GPS often goes quiet for longer than this while the phone sits on a
 * table, so a same-place silence is now bridged up to SAME_PLACE_GAP_MAX_MIN
 * instead. The constant stays exported because older tests and comments still
 * name the 90-minute figure.
 */
export const MAX_GAP_MIN = 90

/**
 * How long a silence inside one saved place may last before the stay is
 * treated as over. A night indoors, a workday with the phone in a drawer, and
 * a two-hour tracking gap all stay one visit; a silence longer than this is
 * long enough that "still there" is no longer the safer reading.
 */
export const SAME_PLACE_GAP_MAX_MIN = 12 * 60

/**
 * Fixes claiming worse accuracy than this are treated as noise when they land
 * outside the saved place the user is already in. A single 500 m jump 566 m
 * down the street used to end the dwell and start a second stay on the next
 * good fix.
 */
export const LOW_ACCURACY_M = 100

/**
 * How many consecutive accurate fixes outside the current saved place it
 * takes to end a dwell. One noisy jump is not a departure.
 */
export const LEAVE_CONFIRM_FIXES = 2

/**
 * Padding around a dwell when looking for a check-in that already covers it.
 *
 * This used to compare against the visit's MIDPOINT, which is stable only once
 * the visit has ended. Detection now also runs per upload batch, where the same
 * stay is seen again and again while it is still growing — and a growing dwell's
 * midpoint advances, walking out of its own match window and writing a fresh
 * check-in every so often. A night at home became a column of them.
 *
 * Matching against the whole span instead is stable: the first check-in for a
 * stay falls inside every later, longer view of that same stay. Padding by the
 * same 90 minutes that ends a dwell (MAX_GAP_MIN) keeps two genuinely separate
 * visits separate, since anything closer than that never split in two.
 */
export const DEDUPE_MIN = 90

/**
 * How far back a detection pass must look.
 *
 * Not "how stale may a visit be" — how far back the START of a stay that is
 * still in progress could be. Detection re-runs against a growing stay, and a
 * window shorter than the stay truncates its start; the check-in already
 * written then falls outside dedupeWindow and the same night is recorded again.
 * Measured at four check-ins for a ten-hour night with a 90-minute window, and
 * a 12-hour window still splits anything over about 13h40m.
 *
 * A day covers any ordinary stay. Longer stays are recovered by walking back
 * from the look-back boundary (`stitchLookback`) and by treating a later view
 * of a stay the user never left as already recorded.
 */
export const DETECTION_LOOKBACK_MIN = 24 * 60

/**
 * How far before a detection window we will walk to recover a stay that began
 * earlier. A 69-hour stay at home is still one visit; a week is enough to see
 * its start without scanning a lifetime of points on every cron tick.
 */
export const STAY_WALKBACK_MIN = 7 * 24 * 60

/** Location-page tagging looks this far before local midnight so an overnight stay is seen whole. */
export const DAY_TAG_PAD_BEFORE_MIN = 24 * 60
/** And this far past the day's end, so a stay that runs a little after midnight is not cut off. */
export const DAY_TAG_PAD_AFTER_MIN = 2 * 60

/**
 * When to treat a stay as already recorded.
 *
 * Pure and exported so the property that matters can be tested: a longer view
 * of the same stay must still cover the check-in written for the shorter one.
 * Matching near the midpoint did not, and per-batch detection turned one night
 * into a column of check-ins.
 */
export function dedupeWindow(v: { start: Date; end: Date }): { gte: Date; lte: Date } {
  return {
    gte: new Date(v.start.getTime() - DEDUPE_MIN * 60_000),
    lte: new Date(v.end.getTime() + DEDUPE_MIN * 60_000),
  }
}

/** The padded window a single calendar day should use when tagging stays. */
export function dayDetectionRange(dayStart: Date, dayEnd: Date): { from: Date; to: Date } {
  return {
    from: new Date(dayStart.getTime() - DAY_TAG_PAD_BEFORE_MIN * 60_000),
    to: new Date(dayEnd.getTime() + DAY_TAG_PAD_AFTER_MIN * 60_000),
  }
}

/** Where a visit's check-in is stamped: its middle reads better than its first fix. */
/** The note on an automatic check-in. Parsed back out when a stay grows. */
export function autoNote(minutes: number): string {
  return `Auto-detected · ${minutes} min`
}

export function visitCheckInAt(v: { start: Date; end: Date }): Date {
  return new Date((v.start.getTime() + v.end.getTime()) / 2)
}

export interface DetectedVisit {
  placeId: string
  name: string
  emoji: string
  start: Date
  end: Date
  points: number
}

export interface TrackPoint { lat: number; lng: number; accuracyM: number | null; trackedAt: Date }
type SavedPlace = PlaceLike & { id: string; name: string; emoji: string }

function isLowAccuracy(p: TrackPoint): boolean {
  return p.accuracyM != null && p.accuracyM > LOW_ACCURACY_M
}

function matchPoint(p: TrackPoint, places: SavedPlace[]) {
  return matchSavedPlace(p.lat, p.lng, places, p.accuracyM ?? 0)
}

/**
 * True when this fix is too inaccurate to be trusted as a departure from
 * `place`. A 500 m-accuracy point 566 m away is noise; a 20 m-accuracy point
 * outside the radius is a real move.
 */
export function isLowAccuracyOutlier(p: TrackPoint, place: SavedPlace, places: SavedPlace[]): boolean {
  if (!isLowAccuracy(p)) return false
  const match = matchPoint(p, places)
  return !match || match.place.id !== place.id
}

/**
 * Whether every trustworthy fix between `after` and `before` stayed inside
 * `place`. No points at all counts as never having left: indoor silence is
 * not a departure.
 */
export function neverLeftSavedPlace(
  place: SavedPlace,
  places: SavedPlace[],
  points: TrackPoint[],
  after: Date,
  before: Date,
): boolean {
  for (const p of points) {
    if (p.trackedAt.getTime() <= after.getTime() || p.trackedAt.getTime() >= before.getTime()) continue
    if (isLowAccuracyOutlier(p, place, places)) continue
    const match = matchPoint(p, places)
    if (!match || match.place.id !== place.id) return false
  }
  return true
}

/**
 * Recover a stay that began before the detection window.
 *
 * A 24-hour look-back that starts mid-stay truncates the visit's start, the
 * earlier check-in falls outside `dedupeWindow`, and the same night is written
 * again. Walking backward through earlier points while they stay inside the
 * same saved place restores the real start.
 */
export function stitchLookback(earlier: TrackPoint[], window: TrackPoint[], places: SavedPlace[]): TrackPoint[] {
  if (window.length === 0 || earlier.length === 0 || places.length === 0) return window

  const first = window[0]
  const firstMatch = matchPoint(first, places)
  if (!firstMatch) return window

  let startIdx = earlier.length
  let lastAt = first.trackedAt
  for (let i = earlier.length - 1; i >= 0; i--) {
    const p = earlier[i]
    if (isLowAccuracyOutlier(p, firstMatch.place, places)) continue
    const gapMin = (lastAt.getTime() - p.trackedAt.getTime()) / 60_000
    if (gapMin > SAME_PLACE_GAP_MAX_MIN) break
    const match = matchPoint(p, places)
    if (!match || match.place.id !== firstMatch.place.id) break
    startIdx = i
    lastAt = p.trackedAt
  }
  if (startIdx === earlier.length) return window
  return [...earlier.slice(startIdx), ...window]
}

/**
 * Group a time-ordered run of points into per-place dwells. Pure, so the
 * thresholds above can be tested without a database.
 */
export function detectDwells(points: TrackPoint[], places: SavedPlace[]): DetectedVisit[] {
  const visits: DetectedVisit[] = []
  let current: (DetectedVisit & { lastAt: Date }) | null = null
  let pendingLeave: TrackPoint[] = []

  const flush = () => {
    if (!current) return
    const minutes = (current.end.getTime() - current.start.getTime()) / 60_000
    if (minutes >= MIN_DWELL_MIN) {
      visits.push({
        placeId: current.placeId, name: current.name, emoji: current.emoji,
        start: current.start, end: current.end, points: current.points,
      })
    }
    current = null
  }

  const startAt = (p: TrackPoint, match: NonNullable<ReturnType<typeof matchPoint>>) => {
    current = {
      placeId: match.place.id, name: match.place.name, emoji: match.place.emoji,
      start: p.trackedAt, end: p.trackedAt, lastAt: p.trackedAt, points: 1,
    }
    return current
  }

  const extend = (p: TrackPoint) => {
    if (!current) return
    current.end = p.trackedAt
    current.lastAt = p.trackedAt
    current.points += 1
  }

  const confirmLeave = () => {
    const departed = pendingLeave
    pendingLeave = []
    flush()
    for (const q of departed) {
      const match = matchPoint(q, places)
      if (!match) continue
      if (current && current.placeId === match.place.id) {
        const gapMin = (q.trackedAt.getTime() - current.lastAt.getTime()) / 60_000
        if (gapMin <= SAME_PLACE_GAP_MAX_MIN) {
          extend(q)
          continue
        }
        flush()
      } else if (current) {
        flush()
      }
      startAt(q, match)
    }
  }

  for (const p of points) {
    const match = matchPoint(p, places)

    // Nested helpers assign `current`, which TypeScript's control-flow analysis
    // does not see, so the binding is read into a local the checker can narrow.
    const active = current as (DetectedVisit & { lastAt: Date }) | null
    if (active) {
      const place = places.find(pl => pl.id === active.placeId)
      if (place && isLowAccuracyOutlier(p, place, places)) continue

      if (match && match.place.id === active.placeId) {
        pendingLeave = []
        const gapMin = (p.trackedAt.getTime() - active.lastAt.getTime()) / 60_000
        if (gapMin <= SAME_PLACE_GAP_MAX_MIN) {
          extend(p)
          continue
        }
        flush()
        startAt(p, match)
        continue
      }

      // Accurate fix outside this place, or inside a different one.
      pendingLeave.push(p)
      if (pendingLeave.length < LEAVE_CONFIRM_FIXES) continue
      confirmLeave()
      continue
    }

    pendingLeave = []
    if (!match) continue
    startAt(p, match)
  }

  // A single unconfirmed outside fix at the end of the track is not a departure.
  pendingLeave = []
  flush()
  return visits
}

/**
 * Google's own visits, as stays at the user's saved places.
 *
 * A visit is already a dwell, so it goes straight to recordVisits rather than
 * through detectDwells: the importer can only render one as two points, arrival
 * and departure, and anything longer than SAME_PLACE_GAP_MAX_MIN between them
 * is two zero-length runs to the detector. A stay spanning more than twelve
 * hours of silence would otherwise vanish while a forty-minute coffee came
 * through.
 */
export function visitsAtPlaces(
  visits: { lat: number; lng: number; start: string; end: string }[],
  places: SavedPlace[],
): DetectedVisit[] {
  const out: DetectedVisit[] = []
  for (const v of visits) {
    const start = Date.parse(v.start), end = Date.parse(v.end)
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    if ((end - start) / 60_000 < MIN_DWELL_MIN) continue
    const lat = Number(v.lat), lng = Number(v.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    const match = matchSavedPlace(lat, lng, places)
    if (!match) continue
    out.push({
      placeId: match.place.id, name: match.place.name, emoji: match.place.emoji,
      start: new Date(start), end: new Date(end), points: 0,
    })
  }
  return out
}

/** Record Google's visits as check-ins at whichever saved places they fall in. */
export async function recordTimelineVisits(
  userId: string,
  visits: { lat: number; lng: number; start: string; end: string }[],
): Promise<{ created: number; detected: number }> {
  const places = await prisma.savedPlace.findMany({
    where: { userId },
    select: { id: true, name: true, emoji: true, lat: true, lng: true, radiusM: true },
  })
  if (places.length === 0) return { created: 0, detected: 0 }
  const stays = visitsAtPlaces(visits, places)
  const { created } = await recordVisits(userId, stays)
  return { created, detected: stays.length }
}

/** One back-fill pass per this many days of history. */
const BACKFILL_CHUNK_DAYS = 30

/**
 * The windows a back-fill walks, newest first.
 *
 * Newest first because the run lives inside one request's time limit and the
 * recent months are the ones anyone looks at. Each window is padded by a full
 * DETECTION_LOOKBACK_MIN on BOTH sides: walking backwards, a stay across a seam
 * is otherwise seen cut short by the older window, and a cut-short view whose
 * dedupe window misses the check-in already written writes a second one.
 * Padding both sides means both windows see it whole.
 */
export function backfillWindows(earliest: Date, now: Date): { from: Date; to: Date }[] {
  const pad = DETECTION_LOOKBACK_MIN * 60_000
  const step = BACKFILL_CHUNK_DAYS * 86_400_000
  const out: { from: Date; to: Date }[] = []
  for (let end = now.getTime(); end > earliest.getTime(); end -= step) {
    out.push({ from: new Date(end - step - pad), to: new Date(end + pad) })
  }
  return out
}

/**
 * Check-ins for one place across everything already stored.
 *
 * Detection otherwise only ever looks at the last day, so a place saved after
 * years of history were imported read as never visited until each day was
 * opened by hand. Only this place is detected: the others are already done,
 * and recordVisits makes a re-run a no-op, so saving twice is harmless.
 */
export async function backfillPlaceVisits(userId: string, placeId: string, now: Date = new Date()): Promise<{ created: number }> {
  const first = await prisma.locationPoint.findFirst({
    where: { userId },
    orderBy: { trackedAt: "asc" },
    select: { trackedAt: true },
  })
  if (!first) return { created: 0 }
  let created = 0
  for (const w of backfillWindows(first.trackedAt, now)) {
    created += (await recordPlaceVisits(userId, w.from, w.to, placeId)).created
  }
  return { created }
}

const POINT_SELECT = { lat: true, lng: true, accuracyM: true, trackedAt: true } as const

/**
 * Points for a detection window, with any stay that crosses `from` walked
 * back to its real start.
 */
export async function loadDetectionPoints(
  userId: string,
  from: Date,
  to: Date,
  places: SavedPlace[],
): Promise<TrackPoint[]> {
  const walkFrom = new Date(from.getTime() - STAY_WALKBACK_MIN * 60_000)
  const [windowPoints, earlier] = await Promise.all([
    prisma.locationPoint.findMany({
      where: { userId, trackedAt: { gte: from, lte: to } },
      select: POINT_SELECT,
      orderBy: { trackedAt: "asc" },
    }),
    prisma.locationPoint.findMany({
      where: { userId, trackedAt: { gte: walkFrom, lt: from } },
      select: POINT_SELECT,
      orderBy: { trackedAt: "asc" },
    }),
  ])
  return stitchLookback(earlier, windowPoints, places)
}

export interface RecordedPlaces {
  created: number
  detected: number
  places: { id: string; name: string; emoji: string; isNew: boolean }[]
}

/**
 * Detect and record visits in a window. Returns how many check-ins were
 * created; re-running over the same window creates nothing new, so this is
 * safe on a schedule and safe to re-run after an import.
 *
 * `placeId` limits detection to one place. Points elsewhere still end its
 * runs: they match nothing in the list, which flushes the dwell in progress.
 */
export async function recordPlaceVisits(
  userId: string,
  from: Date,
  to: Date,
  placeId?: string,
): Promise<RecordedPlaces> {
  const places = await prisma.savedPlace.findMany({
    where: placeId ? { userId, id: placeId } : { userId },
    select: { id: true, name: true, emoji: true, lat: true, lng: true, radiusM: true },
  })
  if (places.length === 0) return { created: 0, detected: 0, places: [] }

  const points = await loadDetectionPoints(userId, from, to, places)
  if (points.length === 0) return { created: 0, detected: 0, places: [] }

  const visits = detectDwells(points, places)
  const { created, places: touched } = await recordVisits(userId, visits, { points, places })
  return { created, detected: visits.length, places: touched }
}

async function coveringCheckIn(
  userId: string,
  v: DetectedVisit,
  ctx?: { points?: TrackPoint[]; places?: SavedPlace[] },
): Promise<{ id: string; note: string | null; checkedAt: Date } | null> {
  const window = dedupeWindow(v)
  const inWindow = await prisma.checkIn.findFirst({
    where: { userId, savedPlaceId: v.placeId, checkedAt: window },
    select: { id: true, note: true, checkedAt: true },
  })
  if (inWindow) return inWindow

  // A stay that began before the look-back window has its start truncated, so
  // the original check-in can sit earlier than `start - DEDUPE_MIN`. If the
  // user never left this saved place since that check-in, it is the same stay.
  const prior = await prisma.checkIn.findFirst({
    where: {
      userId,
      savedPlaceId: v.placeId,
      checkedAt: { lte: new Date(v.end.getTime() + DEDUPE_MIN * 60_000) },
    },
    orderBy: { checkedAt: "desc" },
    select: { id: true, note: true, checkedAt: true },
  })
  if (!prior) return null

  const places = ctx?.places ?? await prisma.savedPlace.findMany({
    where: { userId },
    select: { id: true, name: true, emoji: true, lat: true, lng: true, radiusM: true },
  })
  const place = places.find(p => p.id === v.placeId)
  if (!place) return null

  const points = ctx?.points ?? await prisma.locationPoint.findMany({
    where: { userId, trackedAt: { gt: prior.checkedAt, lt: v.start } },
    select: POINT_SELECT,
    orderBy: { trackedAt: "asc" },
  })
  if (!neverLeftSavedPlace(place, places, points, prior.checkedAt, v.start)) return null
  return prior
}

/**
 * Write check-ins for visits already detected, wherever they were detected
 * from.
 *
 * Split out because the location API had its own copy of this idea and it was
 * a worse one: any SINGLE point inside a saved place's radius created a
 * check-in, stamped at noon UTC because no real time was to hand. Driving past
 * home logged a visit to it, at 2pm local, whatever time you actually drove
 * past. Two rules for the same event, disagreeing — and the wrong one ran on
 * every page load.
 *
 * Returns the places touched so a caller can say what it tagged.
 */
export async function recordVisits(
  userId: string,
  visits: DetectedVisit[],
  ctx?: { points?: TrackPoint[]; places?: SavedPlace[] },
): Promise<{ created: number; places: { id: string; name: string; emoji: string; isNew: boolean }[] }> {
  let created = 0
  const touched = new Map<string, { id: string; name: string; emoji: string; isNew: boolean }>()

  for (const v of visits) {
    const at = visitCheckInAt(v)
    const minutes = Math.round((v.end.getTime() - v.start.getTime()) / 60_000)

    // Anywhere inside this stay, not just near its middle — see DEDUPE_MIN.
    // Also: the same continuous stay, even when a sliding look-back truncated
    // its start so the original check-in sits outside that window.
    const existing = await coveringCheckIn(userId, v, ctx)
    if (existing) {
      touched.set(v.placeId, touched.get(v.placeId) ?? { id: v.placeId, name: v.name, emoji: v.emoji, isNew: false })
      // The check-in is right; its DURATION was frozen at whatever the stay
      // looked like the first time detection ran — twenty minutes in. A night
      // at home read "Auto-detected · 20 min" until morning and then for ever.
      // Its time stays put, so the timeline does not reshuffle underneath you.
      const known = Number(existing.note?.match(/(\d+) min$/)?.[1] ?? -1)
      if (minutes > known) {
        await prisma.checkIn.update({
          where: { id: existing.id },
          data: { note: autoNote(minutes) },
        }).catch(() => null)
      }
      continue
    }

    const made = await prisma.checkIn.create({
      data: {
        userId,
        place: v.name,
        emoji: v.emoji,
        note: autoNote(minutes),
        checkedAt: at,
        isAuto: true,
        savedPlaceId: v.placeId,
      },
    }).catch((e: unknown) => {
      // "N visits logged" is read as N rows written; a failed one is not one.
      console.error("[place-visits] check-in write failed:", v.placeId, e)
      return null
    })
    if (!made) continue
    created++
    touched.set(v.placeId, { id: v.placeId, name: v.name, emoji: v.emoji, isNew: true })
  }

  return { created, places: [...touched.values()] }
}
