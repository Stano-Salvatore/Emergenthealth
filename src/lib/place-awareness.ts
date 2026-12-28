// Saved-place awareness for Emergy's default context.
//
// The movement block already says how far someone moved. It never named the
// places they saved, so "where are they" needed a get_day_journey call. This
// is the short version: current or last saved place, and today's stays there.
// Names only — never coordinates.

import { detectDwells, type TrackPoint } from "@/lib/place-visits"
import { matchSavedPlace, type PlaceLike } from "@/lib/places"

type SavedPlace = PlaceLike & { id: string; name: string; emoji: string }

/** A fix older than this is "last at", not "currently at". */
export const CURRENT_FIX_MAX_AGE_MIN = 3 * 60

export interface PlaceAwareness {
  current: { name: string; since: Date } | null
  last: { name: string; at: Date } | null
  today: { name: string; start: Date; end: Date }[]
}

function fmtWhen(tz: string, at: Date, now: Date): string {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short" }).format(at)
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(at)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now)
  const thatDay = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(at)
  return thatDay === today ? time : `${day} ${time}`
}

function fmtSpan(tz: string, start: Date, end: Date): string {
  const t = (d: Date) => new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d)
  return `${t(start)}–${t(end)}`
}

/**
 * Where they are, from saved places and stored points. Pure so the prompt
 * line can be tested without a database.
 */
export function readPlaceAwareness(opts: {
  now: Date
  places: SavedPlace[]
  points: TrackPoint[]
  todayStart: Date
  todayEnd: Date
}): PlaceAwareness {
  const { now, places, points, todayStart, todayEnd } = opts
  const empty: PlaceAwareness = { current: null, last: null, today: [] }
  if (places.length === 0 || points.length === 0) return empty

  const visits = detectDwells(points, places)
  const today = visits
    .filter(v => v.end.getTime() >= todayStart.getTime() && v.start.getTime() <= todayEnd.getTime())
    .map(v => ({ name: v.name, start: v.start, end: v.end }))

  const lastPoint = points[points.length - 1]
  const lastMatch = matchSavedPlace(lastPoint.lat, lastPoint.lng, places, lastPoint.accuracyM ?? 0)
  const ageMin = (now.getTime() - lastPoint.trackedAt.getTime()) / 60_000
  const openVisit = [...visits].reverse().find(v =>
    lastMatch && v.placeId === lastMatch.place.id && v.end.getTime() === lastPoint.trackedAt.getTime(),
  ) ?? [...visits].reverse().find(v => lastMatch && v.placeId === lastMatch.place.id)

  if (lastMatch && ageMin <= CURRENT_FIX_MAX_AGE_MIN) {
    return {
      current: { name: lastMatch.place.name, since: openVisit?.start ?? lastPoint.trackedAt },
      last: null,
      today,
    }
  }

  const lastVisit = visits[visits.length - 1]
  if (lastVisit) {
    return {
      current: null,
      last: { name: lastVisit.name, at: lastVisit.end },
      today,
    }
  }
  if (lastMatch) {
    return {
      current: null,
      last: { name: lastMatch.place.name, at: lastPoint.trackedAt },
      today,
    }
  }
  return { ...empty, today }
}

/** The prompt lines Emergy sees. Place names only. */
export function formatPlaceAwareness(
  awareness: PlaceAwareness,
  tz: string,
  now: Date,
): string | null {
  const lines: string[] = []
  if (awareness.current) {
    lines.push(`Currently at ${awareness.current.name} (since ${fmtWhen(tz, awareness.current.since, now)})`)
  } else if (awareness.last) {
    lines.push(`Last at ${awareness.last.name}`)
  }
  if (awareness.today.length > 0) {
    lines.push(`Today at saved places: ${awareness.today.map(s => `${s.name} ${fmtSpan(tz, s.start, s.end)}`).join(", ")}`)
  }
  return lines.length > 0 ? lines.join("\n") : null
}
