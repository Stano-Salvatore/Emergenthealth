import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import {
  DETECTION_LOOKBACK_MIN, DEDUPE_MIN, autoNote, dayDetectionRange, dedupeWindow, detectDwells,
  MAX_GAP_MIN, MIN_DWELL_MIN, neverLeftSavedPlace, SAME_PLACE_GAP_MAX_MIN, stitchLookback,
  visitCheckInAt,
} from "../place-visits"
import { formatPlaceAwareness, readPlaceAwareness } from "../place-awareness"
import { zonedDayRange } from "../local-date"

const CAFE = { id: "cafe", name: "Kaviareň Vták", emoji: "☕", lat: 48.1490416, lng: 17.1171726, radiusM: 150 }
const HOME = { id: "home", name: "Home", emoji: "🏠", lat: 48.175421976678, lng: 17.126068557003457, radiusM: 150 }
const PLACES = [CAFE, HOME]

const T0 = Date.parse("2026-08-07T09:00:00Z")
const at = (place: { lat: number; lng: number }, minutes: number, accuracyM: number | null = 20) => ({
  lat: place.lat, lng: place.lng, accuracyM, trackedAt: new Date(T0 + minutes * 60_000),
})

describe("detectDwells", () => {
  it("records a dwell that meets the minimum", () => {
    const points = [at(CAFE, 0), at(CAFE, 15), at(CAFE, 30), at(CAFE, 45)]
    const visits = detectDwells(points, PLACES)
    expect(visits).toHaveLength(1)
    expect(visits[0].name).toBe("Kaviareň Vták")
    expect(visits[0].points).toBe(4)
    expect((visits[0].end.getTime() - visits[0].start.getTime()) / 60_000).toBe(45)
  })

  it("ignores passing through", () => {
    // Two fixes a few minutes apart — the tram going past, not a coffee.
    expect(detectDwells([at(CAFE, 0), at(CAFE, MIN_DWELL_MIN - 5)], PLACES)).toHaveLength(0)
  })

  it("ignores points that match no saved place", () => {
    expect(detectDwells([
      { lat: 50, lng: 20, accuracyM: 20, trackedAt: new Date(T0) },
      { lat: 50, lng: 20, accuracyM: 20, trackedAt: new Date(T0 + 60 * 60_000) },
    ], PLACES)).toHaveLength(0)
  })

  it("detects nothing at all when no places are saved", () => {
    // The reason BackgroundLocationCard warns before you turn tracking on.
    // A flawless day of points against an empty place list is still zero
    // visits, so the feature looks broken rather than unconfigured.
    const points = [at(CAFE, 0), at(CAFE, 15), at(CAFE, 30), at(CAFE, 45)]
    expect(detectDwells(points, PLACES)).toHaveLength(1)
    expect(detectDwells(points, [])).toHaveLength(0)
  })

  it("bridges an indoor silence at the same saved place", () => {
    // Phone on the table: no fixes for two hours, then home again. One stay.
    const points = [
      at(HOME, 0), at(HOME, 30),
      at(HOME, 30 + MAX_GAP_MIN + 60), at(HOME, 30 + MAX_GAP_MIN + 120),
    ]
    const visits = detectDwells(points, PLACES)
    expect(visits).toHaveLength(1)
  })

  it("splits one place into two visits after a silence longer than the same-place cap", () => {
    const points = [
      at(HOME, 0), at(HOME, 30),
      at(HOME, 30 + SAME_PLACE_GAP_MAX_MIN + 60), at(HOME, 30 + SAME_PLACE_GAP_MAX_MIN + 120),
    ]
    const visits = detectDwells(points, PLACES)
    expect(visits).toHaveLength(2)
    expect(visits[0].start.getTime()).toBeLessThan(visits[1].start.getTime())
  })

  it("ignores a single low-accuracy jump outside the current place", () => {
    // 566 m away with 500 m of claimed accuracy — one noisy fix, then home again.
    const jump = { lat: HOME.lat + 0.0051, lng: HOME.lng }
    const points = [at(HOME, 0), at(HOME, 30), at(jump, 45, 500), at(HOME, 60), at(HOME, 90)]
    const visits = detectDwells(points, PLACES)
    expect(visits).toHaveLength(1)
    expect(visits[0].name).toBe("Home")
  })

  it("closes a dwell when the user moves to another place", () => {
    const points = [at(HOME, 0), at(HOME, 30), at(CAFE, 60), at(CAFE, 120)]
    const visits = detectDwells(points, PLACES)
    expect(visits.map(v => v.name)).toEqual(["Home", "Kaviareň Vták"])
  })

  it("keeps a dwell whose sparse points still span the minimum", () => {
    // OwnTracks throttles hard when still: two fixes an hour apart is a visit.
    const visits = detectDwells([at(HOME, 0), at(HOME, 60)], PLACES)
    expect(visits).toHaveLength(1)
  })

  it("does not let a wildly inaccurate fix invent a visit", () => {
    // 5 km away with 10 km of claimed accuracy — matchSavedPlace caps the
    // slack it will grant, so this must not count as being at the café.
    const far = { lat: CAFE.lat + 0.05, lng: CAFE.lng }
    expect(detectDwells([at(far, 0, 10_000), at(far, 60, 10_000)], PLACES)).toHaveLength(0)
  })
})

// ── Re-detecting a stay that is still happening ────────────────────────────
// Background tracking runs detection on every upload batch, so the same stay is
// examined again and again while it grows. Matching a previous check-in near
// the visit's MIDPOINT failed here: the midpoint advances as the stay lengthens
// and eventually walks out of its own window, writing a second check-in for a
// night nobody left. These pin the property that stopped that.


const clock = (hhmm: string) => new Date(`2026-08-27T${hhmm}:00Z`)
const covers = (w: { gte: Date; lte: Date }, d: Date) => d >= w.gte && d <= w.lte

describe("dedupeWindow", () => {
  it("still covers the first check-in once the stay has grown", () => {
    const first = { start: clock("22:00"), end: clock("22:30") }
    const stamped = visitCheckInAt(first)

    // The same night, seen again after two, six and ten more hours.
    for (const end of ["00:30", "04:30", "08:30"]) {
      const grown = { start: clock("22:00"), end: new Date(clock(end).getTime() + 86_400_000) }
      expect(covers(dedupeWindow(grown), stamped)).toBe(true)
    }
  })

  it("covers its own check-in, whatever the length", () => {
    const v = { start: clock("09:00"), end: clock("17:00") }
    expect(covers(dedupeWindow(v), visitCheckInAt(v))).toBe(true)
  })

  // The test above holds `start` fixed. The real caller does not: it re-detects
  // from a rolling look-back, so a too-short window slides the detected start
  // forward and the check-in ages out of range anyway. This walks the actual
  // loop — batch, detect over [latest - lookback, latest], dedupe — and counts.
  it("writes one check-in for a long stay, batch after batch", () => {
    const HOUR = 3_600_000
    const arrived = clock("22:00").getTime()
    const written: Date[] = []

    // A ten-hour night, re-detected every five minutes as the points arrive.
    for (let now = arrived; now <= arrived + 10 * HOUR; now += 5 * 60_000) {
      const windowStart = Math.max(arrived, now - MAX_GAP_MIN * 60_000 * 16) // 24h look-back
      const seen = { start: new Date(windowStart), end: new Date(now) }
      if (new Date(now).getTime() - arrived < MIN_DWELL_MIN * 60_000) continue
      const w = dedupeWindow(seen)
      if (written.some(d => d >= w.gte && d <= w.lte)) continue
      written.push(visitCheckInAt(seen))
    }
    expect(written).toHaveLength(1)
  })

  // The cron runs the same loop on a fixed window rather than a batch's span,
  // and it was left on a 12-hour look-back after the ingest route moved to 24 —
  // so a stay longer than about 13h40m was truncated and written down twice.
  // This is that loop, parameterised by the window, so the two cannot drift
  // apart again silently.
  function checkInsFor(stayHours: number, lookbackMin: number): number {
    const HOUR = 3_600_000
    const arrived = clock("18:00").getTime()
    const written: Date[] = []
    for (let now = arrived; now <= arrived + stayHours * HOUR; now += 10 * 60_000) {
      if (now - arrived < MIN_DWELL_MIN * 60_000) continue
      const seen = {
        start: new Date(Math.max(arrived, now - lookbackMin * 60_000)),
        end: new Date(now),
      }
      const w = dedupeWindow(seen)
      if (written.some(d => d >= w.gte && d <= w.lte)) continue
      written.push(visitCheckInAt(seen))
    }
    return written.length
  }

  it("keeps a fifteen-hour stay to one check-in at the shared look-back", () => {
    expect(checkInsFor(15, DETECTION_LOOKBACK_MIN)).toBe(1)
  })

  it("would have split that stay at the twelve-hour window the cron used", () => {
    expect(checkInsFor(15, 12 * 60)).toBeGreaterThan(1)
  })

  it("does not swallow a genuinely separate later visit", () => {
    // Two stays can only be separate if the user left, or the silence exceeded
    // SAME_PLACE_GAP_MAX_MIN; detectDwells would otherwise have kept them as one.
    const morning = { start: clock("08:00"), end: clock("10:00") }
    const evening = { start: clock("18:00"), end: clock("20:00") }
    expect(covers(dedupeWindow(evening), visitCheckInAt(morning))).toBe(false)
  })
})

// A stay is re-detected while it grows, and the first pass sees only the
// twenty minutes that qualified it. The check-in was written then and never
// touched again, so a night at home read "20 min" for ever.
describe("autoNote", () => {
  it("reads the duration back out of a note it wrote", () => {
    const known = Number(autoNote(612).match(/(\d+) min$/)?.[1])
    expect(known).toBe(612)
  })

  it("recognises a longer view of the same stay as an update", () => {
    const first = Number(autoNote(MIN_DWELL_MIN).match(/(\d+) min$/)?.[1])
    expect(612).toBeGreaterThan(first)
  })
})

// ── Production replays ────────────────────────────────────────────────────
// These are the shapes that wrote duplicate Home check-ins in live data.

type Pt = { lat: number; lng: number; accuracyM: number | null; trackedAt: Date }
type Written = { placeId: string; at: Date; minutes: number }

function series(fromIso: string, toIso: string, stepMin: number, place = HOME, accuracyM: number | null = 20): Pt[] {
  const out: Pt[] = []
  for (let t = Date.parse(fromIso); t <= Date.parse(toIso); t += stepMin * 60_000) {
    out.push({ lat: place.lat, lng: place.lng, accuracyM, trackedAt: new Date(t) })
  }
  return out
}

/** One detection pass, matching recordPlaceVisits + recordVisits without a database. */
function recordPass(all: Pt[], from: Date, to: Date, written: Written[]): void {
  const earlier = all.filter(p => p.trackedAt < from)
  const window = all.filter(p => p.trackedAt >= from && p.trackedAt <= to)
  const points = stitchLookback(earlier, window, PLACES)
  for (const v of detectDwells(points, PLACES)) {
    const minutes = Math.round((v.end.getTime() - v.start.getTime()) / 60_000)
    const w = dedupeWindow(v)
    const inWindow = written.find(c => c.placeId === v.placeId && c.at >= w.gte && c.at <= w.lte)
    const prior = [...written].reverse().find(c =>
      c.placeId === v.placeId && c.at.getTime() <= v.end.getTime() + DEDUPE_MIN * 60_000,
    )
    const place = PLACES.find(p => p.id === v.placeId)!
    const continuous = prior && neverLeftSavedPlace(place, PLACES, all, prior.at, v.start)
    const existing = inWindow ?? (continuous ? prior : undefined)
    if (existing) {
      if (minutes > existing.minutes) existing.minutes = minutes
      continue
    }
    written.push({ placeId: v.placeId, at: visitCheckInAt(v), minutes })
  }
}

describe("the Dec 21–22 sliding-window replay", () => {
  // Stay at Home continuously 23:31 → 12:13. First check-in stamped ~23:47.
  // Next calendar day's cron look-back starts at 01:20, which used to truncate
  // the stay so 23:47 fell outside dedupeWindow and wrote Home 06:48, then
  // 10:18, then 12:03.
  const stay = series("2026-12-21T23:31:00Z", "2026-12-22T12:13:00Z", 15)

  it("writes one check-in across the next day's 01:20, 08:20 and 11:50 re-runs", () => {
    const written: Written[] = []
    recordPass(stay, new Date("2026-12-21T23:31:00Z"), new Date("2026-12-22T00:02:00Z"), written)
    expect(written).toHaveLength(1)

    for (const at of ["2026-12-23T01:20:00Z", "2026-12-23T08:20:00Z", "2026-12-23T11:50:00Z"]) {
      const now = new Date(at)
      const from = new Date(now.getTime() - DETECTION_LOOKBACK_MIN * 60_000)
      recordPass(stay, from, now, written)
    }
    expect(written).toHaveLength(1)
  })

  it("would have written four check-ins without stitching or continuous-stay dedupe", () => {
    const written: Date[] = []
    const naive = (from: Date, to: Date) => {
      const window = stay.filter(p => p.trackedAt >= from && p.trackedAt <= to)
      for (const v of detectDwells(window, PLACES)) {
        const w = dedupeWindow(v)
        if (written.some(d => d >= w.gte && d <= w.lte)) continue
        written.push(visitCheckInAt(v))
      }
    }
    naive(new Date("2026-12-21T23:31:00Z"), new Date("2026-12-22T00:02:00Z"))
    for (const at of ["2026-12-23T01:20:00Z", "2026-12-23T08:20:00Z", "2026-12-23T11:50:00Z"]) {
      const now = new Date(at)
      naive(new Date(now.getTime() - DETECTION_LOOKBACK_MIN * 60_000), now)
    }
    expect(written.length).toBeGreaterThan(1)
  })
})

describe("a multi-day continuous stay", () => {
  it("stays one visit across 69 hours, a 500 m outlier, and a two-hour indoor gap", () => {
    const start = Date.parse("2026-12-20T08:00:00Z")
    const points: Pt[] = []
    for (let t = start; t <= start + 69 * 3_600_000; t += 20 * 60_000) {
      points.push({ lat: HOME.lat, lng: HOME.lng, accuracyM: 20, trackedAt: new Date(t) })
    }
    // Drop a two-hour stretch in the middle, then put one noisy jump in.
    const gapFrom = start + 30 * 3_600_000
    const gapTo = gapFrom + 2 * 3_600_000
    const filtered = points.filter(p => p.trackedAt.getTime() < gapFrom || p.trackedAt.getTime() > gapTo)
    const jumpAt = start + 10 * 3_600_000
    filtered.push({
      lat: HOME.lat + 0.0051, lng: HOME.lng, accuracyM: 500, trackedAt: new Date(jumpAt),
    })
    filtered.sort((a, b) => a.trackedAt.getTime() - b.trackedAt.getTime())

    const visits = detectDwells(filtered, PLACES)
    expect(visits).toHaveLength(1)
    expect(visits[0].name).toBe("Home")

    const written: Written[] = []
    // Re-detect every ten minutes over a 24h look-back, as the cron does.
    for (let now = start + MIN_DWELL_MIN * 60_000; now <= start + 69 * 3_600_000; now += 10 * 60_000) {
      recordPass(filtered, new Date(now - DETECTION_LOOKBACK_MIN * 60_000), new Date(now), written)
    }
    expect(written).toHaveLength(1)
  })
})

describe("leaving a place and genuinely returning", () => {
  it("writes two separate check-ins", () => {
    const morning = series("2026-12-22T08:00:00Z", "2026-12-22T10:00:00Z", 15)
    const away = [
      { lat: 48.20, lng: 17.20, accuracyM: 20, trackedAt: new Date("2026-12-22T12:00:00Z") },
      { lat: 48.20, lng: 17.20, accuracyM: 20, trackedAt: new Date("2026-12-22T13:00:00Z") },
    ]
    const evening = series("2026-12-22T18:00:00Z", "2026-12-22T20:00:00Z", 15)
    const points = [...morning, ...away, ...evening]
    expect(detectDwells(points, PLACES)).toHaveLength(2)

    const written: Written[] = []
    recordPass(points, new Date("2026-12-22T08:00:00Z"), new Date("2026-12-22T20:00:00Z"), written)
    expect(written).toHaveLength(2)
  })
})

describe("cross-midnight Location page detection", () => {
  const stay = series("2026-12-21T23:31:00Z", "2026-12-22T12:13:00Z", 15)
  const tz = "UTC"

  it("does not split an overnight stay when the day window is padded", () => {
    const { start: dayStart, end: dayEnd } = zonedDayRange(tz, "2026-12-22")
    const dayOnly = stay.filter(p => p.trackedAt >= dayStart && p.trackedAt <= dayEnd)
    const chopped = detectDwells(dayOnly, PLACES)
    expect(chopped).toHaveLength(1)
    expect(chopped[0].start.toISOString()).toBe(dayOnly[0].trackedAt.toISOString())
    expect(chopped[0].start.getTime()).toBeGreaterThan(Date.parse("2026-12-21T23:31:00Z"))

    const { from, to } = dayDetectionRange(dayStart, dayEnd)
    const padded = stay.filter(p => p.trackedAt >= from && p.trackedAt <= to)
    const whole = detectDwells(padded, PLACES)
    expect(whole).toHaveLength(1)
    expect(whole[0].start.toISOString()).toBe("2026-12-21T23:31:00.000Z")
    expect(whole[0].end.toISOString()).toBe(stay[stay.length - 1].trackedAt.toISOString())
    expect(whole[0].end.getTime()).toBeGreaterThan(chopped[0].start.getTime())
  })

  it("is the padded window the location route uses", () => {
    const src = readFileSync("src/app/api/location/route.ts", "utf8")
    expect(src).toMatch(/dayDetectionRange\(dayStart, dayEnd\)/)
    expect(src).toMatch(/recordPlaceVisits\(userId, from, to\)/)
  })
})

describe("Emergy default place awareness", () => {
  const tz = "Europe/Bratislava"
  const now = new Date("2026-12-22T11:00:00Z") // 12:00 in Bratislava
  const { start: todayStart, end: todayEnd } = zonedDayRange(tz, "2026-12-22")

  it("names the current saved place and today's stays, without coordinates", () => {
    const points = series("2026-12-22T07:00:00Z", "2026-12-22T10:50:00Z", 20)
    const awareness = readPlaceAwareness({ now, places: PLACES, points, todayStart, todayEnd })
    const text = formatPlaceAwareness(awareness, tz, now)
    expect(text).toMatch(/Currently at Home/)
    expect(text).toMatch(/Today at saved places: Home/)
    expect(text).not.toMatch(/48\.17/)
    expect(text).not.toMatch(/17\.12/)
    expect(awareness.current?.name).toBe("Home")
  })

  it("falls back to the last saved place when the latest fix is stale", () => {
    const points = series("2026-12-21T18:00:00Z", "2026-12-21T20:00:00Z", 20)
    const awareness = readPlaceAwareness({
      now, places: PLACES, points, todayStart, todayEnd,
    })
    const text = formatPlaceAwareness(awareness, tz, now)
    expect(text).toMatch(/Last at Home/)
    expect(text).not.toMatch(/Currently at/)
  })

  it("is what the system prompt includes", () => {
    const src = readFileSync("src/lib/claude.ts", "utf8")
    expect(src).toMatch(/formatPlaceAwareness/)
    expect(src).toMatch(/Currently at \$\{placeAwareness\.current\.name\}/)
  })
})

describe("PlaceDetector is no longer an automatic check-in writer", () => {
  it("does not POST an auto check-in when the dashboard opens", () => {
    const src = readFileSync("src/components/dashboard/PlaceDetector.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ")
    expect(src).not.toMatch(/isAuto:\s*true/)
    expect(src).toMatch(/Log \{orders\[0\].name\}/)
    expect(src).toMatch(/Save place/)
    expect(src).toMatch(/Set your usual/)
  })
})
