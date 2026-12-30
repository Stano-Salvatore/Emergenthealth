// One day's events, from every place the app keeps them.
//
// There are three: Google Calendar, the phone's own calendar (synced into
// DeviceCalendarEvent) and the app's own composer (AppEvent). The calendar
// page has always read all three; the Home card and the scripted briefing
// each need the same list, and the merge was written inline once already —
// a second copy is how two screens start disagreeing about the same day.

/** The least an event needs for merging and ordering. */
export interface DayEvent {
  id: string
  title: string
  start: string | null
  isAllDay: boolean
}

/**
 * Minute granularity, title-insensitive, so a copy mirrored into the phone's
 * calendar counts once. The minute is of the instant, not of the text: Google
 * sends "…T09:00:00+02:00" and the phone's copy of the same event is stored as
 * "…T07:00:00.000Z", and comparing their first sixteen characters listed every
 * mirrored event twice.
 */
export function eventKey(e: DayEvent): string {
  const t = e.title.trim().toLowerCase()
  if (!e.start) return `${t}|`
  if (e.isAllDay || !e.start.includes("T")) return `${t}|${e.start.slice(0, 10)}`
  const ms = Date.parse(e.start)
  return `${t}|${Number.isNaN(ms) ? e.start.slice(0, 16) : Math.floor(ms / 60_000)}`
}

/**
 * Still ahead of you at `now`: until it ends, or with no end time, until it
 * starts. An all-day entry runs all day.
 */
export function isUpcoming(e: { start: string; end?: string | null }, now: number): boolean {
  if (e.start && !e.start.includes("T")) return true
  const ref = e.end && e.end.includes("T") ? e.end : e.start
  const t = new Date(ref).getTime()
  return Number.isNaN(t) ? false : t >= now
}

/**
 * When an event happens, for sorting. An all-day entry takes the start of its
 * day so it heads the day rather than landing at whatever hour its timestamp
 * carries; anything unreadable sorts last rather than to 1970.
 */
export function eventInstant(e: DayEvent): number {
  if (!e.start) return Number.MAX_SAFE_INTEGER
  const t = Date.parse(e.isAllDay ? `${e.start.slice(0, 10)}T00:00:00Z` : e.start)
  return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t
}

type Mirrored = DayEvent & { end?: string | null; description?: string | null }

const fromGmail = (e: Mirrored) => /g\.co\/calendar|created from an email you received in Gmail/i.test(e.description ?? "")

/**
 * Google's copy of an event Gmail created (a hotel stay) is all-day, while the
 * phone's copy of that same event carries check-in and check-out times, so
 * eventKey never matched them and "Stay at Erika" was drawn twice. Same title,
 * the phone's copy inside the all-day span, and Gmail's mark on either.
 */
export function dropGmailMirrors<G extends Mirrored, D extends Mirrored>(google: G[], device: D[]): D[] {
  const spans = google.filter(e => e.isAllDay && e.start).map(e => {
    const from = Date.parse(e.start!.slice(0, 10) + "T00:00:00Z")
    const to = e.end ? Date.parse(e.end.slice(0, 10) + "T00:00:00Z") : from + 86_400_000
    return { e, title: e.title.trim().toLowerCase(), from, to }
  })
  if (!spans.length) return device
  const slack = 14 * 3_600_000 // the widest gap between a local day and UTC
  return device.filter(d => {
    if (d.isAllDay || !d.start) return true
    const start = Date.parse(d.start)
    const end = d.end ? Date.parse(d.end) : start
    const title = d.title.trim().toLowerCase()
    return !spans.some(s => s.title === title && (fromGmail(s.e) || fromGmail(d))
      && start >= s.from - slack && start < s.from + 86_400_000 + slack && end <= s.to + slack)
  })
}

/**
 * Calendar events first, then the app's own where they are not already there,
 * the whole list in time order. Ordering per source was the old behaviour, and
 * it let a phone event trail a later Google one — which matters wherever the
 * list is cut to the first few.
 */
export function mergeDayEvents<A extends DayEvent, B extends DayEvent>(calendar: A[], app: B[]): (A | B)[] {
  const seen = new Set(calendar.map(eventKey))
  const out: (A | B)[] = [...calendar]
  for (const e of app) {
    const k = eventKey(e)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(e)
  }
  return out.sort((a, b) => eventInstant(a) - eventInstant(b))
}
