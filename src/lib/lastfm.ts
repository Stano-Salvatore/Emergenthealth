import { prisma } from "@/lib/prisma"
import { getUserTimezone } from "@/lib/user-timezone"
import { randomUUID } from "crypto"

// Last.fm scrobbles, summarised into one row per day.
//
// Three things here are less obvious than they look:
//
//  · The API returns at most 200 tracks per request, newest first. Asking once
//    and stopping meant that anyone who played more than 200 tracks inside the
//    window got only the most recent ones — the older days of the window came
//    back empty and were filed as silence. Every "quiet day" in the music
//    correlations could be an artefact of that. So this pages.
//  · A scrobble is bucketed into the LISTENER'S day, not UTC's. Half an hour
//    past midnight in Bratislava is still 22:30 UTC, and late-night listening
//    is exactly the listening you would want to compare against sleep.
//  · Minutes are an ESTIMATE — three per track. Last.fm does not return track
//    durations on this endpoint, and fetching them would be one extra request
//    per track. Anything shown to the user says so.

export async function getLastfmKey(userId: string): Promise<{ apiKey: string; username: string } | null> {
  const rows = await prisma.$queryRaw<{ apiKey: string; username: string }[]>`
    SELECT "apiKey", "username" FROM "LastfmKey" WHERE "userId" = ${userId} LIMIT 1
  `.catch(() => [] as { apiKey: string; username: string }[])
  return rows[0] ?? null
}

interface LastfmTrack {
  name: string
  artist: { "#text": string }
  date?: { uts: string }
}

/** Rough minutes per scrobble. See the note at the top — it is an estimate. */
export const MINUTES_PER_TRACK = 3

/** Local hours that count as listening into the night. */
const LATE_FROM_HOUR = 22
const LATE_UNTIL_HOUR = 4

/** Newest-first, 200 at a time; the cap stops a runaway backfill. */
const PAGE_SIZE = 200
const MAX_PAGES = 50

export interface DayBucket {
  tracks: number
  late: number
  artists: Record<string, number>
  titles: Record<string, number>
}

/** The most-played name in a tally, or null. Ties break alphabetically so the
 * same day always reports the same winner. */
function topOf(tally: Record<string, number>): string | null {
  const entries = Object.entries(tally)
  if (entries.length === 0) return null
  entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return entries[0][0]
}

/**
 * Fold scrobbles into per-day buckets, in the listener's own timezone.
 *
 * Exported and pure so the bucketing can be tested without the network.
 */
export function bucketScrobbles(tracks: LastfmTrack[], timezone: string): Record<string, DayBucket> {
  let fmt: Intl.DateTimeFormat
  try {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    })
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC", hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    })
  }

  const byDate: Record<string, DayBucket> = {}
  for (const track of tracks) {
    if (!track.date?.uts) continue // a "now playing" row has no time
    const at = new Date(Number(track.date.uts) * 1000)
    if (Number.isNaN(at.getTime())) continue

    const parts: Record<string, string> = {}
    for (const part of fmt.formatToParts(at)) {
      if (part.type !== "literal") parts[part.type] = part.value
    }
    const date = `${parts.year}-${parts.month}-${parts.day}`
    const hour = Number(parts.hour) % 24 // some ICU builds render midnight as 24

    const bucket = byDate[date] ?? (byDate[date] = { tracks: 0, late: 0, artists: {}, titles: {} })
    bucket.tracks++
    if (hour >= LATE_FROM_HOUR || hour < LATE_UNTIL_HOUR) bucket.late++

    const artist = track.artist?.["#text"] ?? ""
    if (artist) bucket.artists[artist] = (bucket.artists[artist] ?? 0) + 1
    if (track.name) bucket.titles[track.name] = (bucket.titles[track.name] ?? 0) + 1
  }
  return byDate
}

/**
 * Every scrobble since `from`, following the pagination.
 *
 * Split out from the sync so the paging can be tested without a database: the
 * bug this replaces was that there was no paging at all, and the 201st track
 * back simply did not exist as far as this app was concerned.
 */
export async function fetchRecentTracks(
  apiKey: string,
  username: string,
  from: number,
): Promise<{ tracks: LastfmTrack[]; pages: number; truncated: boolean }> {
  const tracks: LastfmTrack[] = []
  let totalPages = 1
  let read = 0

  for (let page = 1; page <= totalPages && page <= MAX_PAGES; page++) {
    const url = `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks`
      + `&user=${encodeURIComponent(username)}&api_key=${encodeURIComponent(apiKey)}`
      + `&format=json&limit=${PAGE_SIZE}&from=${from}&page=${page}`

    const res = await fetch(url)
    // A failure on the first page is a real failure; on a later one, keep the
    // pages already read rather than throwing the whole sync away.
    if (!res.ok) {
      if (page === 1) {
        // Since 1 December 2026 Last.fm answers read methods with 403 and
        // error 33 when the account that owns the API key has no Pro
        // subscription. The key itself is fine; pasting it again changes nothing.
        const readable = typeof res.clone === "function" ? res.clone() : res
        const body = typeof readable.json === "function"
          ? await readable.json().catch(() => null) as { error?: number } | null
          : null
        if (res.status === 403 && body?.error === 33) {
          throw new Error("Last.fm now requires a Pro subscription on the account that owns your API key before it will share listening history. Copying the key again will not help; subscribe to Last.fm Pro on that account, or paste a key from an account that has Pro.")
        }
        if (res.status === 403 || body?.error === 10) {
          throw new Error("Last.fm no longer accepts your API key. Copy it again from last.fm/api/accounts and paste it here.")
        }
        throw new Error(`Last.fm refused the connection (${res.status})`)
      }
      break
    }
    read = page

    const data = await res.json() as {
      recenttracks?: { track?: LastfmTrack[] | LastfmTrack; "@attr"?: { totalPages?: string } }
    }
    const raw = data.recenttracks?.track
    // A single scrobble comes back as an object rather than a one-element array.
    const batch = Array.isArray(raw) ? raw : raw ? [raw] : []
    tracks.push(...batch)

    const reported = Number(data.recenttracks?.["@attr"]?.totalPages)
    if (page === 1 && Number.isFinite(reported) && reported > 0) totalPages = reported
    if (batch.length === 0) break
  }

  return { tracks, pages: read, truncated: totalPages > MAX_PAGES }
}

// ─── Artist genres ───────────────────────────────────────────────────────────

/** Community tags that describe the LISTENER, not the music. */
const NON_GENRE_TAGS = new Set([
  "seen live", "favorites", "favourites", "favorite", "favourite",
  "albums i own", "under 2000 listeners", "all", "spotify", "check out",
  "my music", "love", "awesome", "beautiful", "epic",
])

/**
 * The first tag that actually names a style. Last.fm normalises tag counts to
 * 0–100 per artist; anything under 20 is one person's shelf label, not a
 * consensus about the music.
 */
export function pickGenreTag(tags: { name?: string; count?: number }[]): string | null {
  for (const t of tags) {
    const name = (t.name ?? "").trim().toLowerCase()
    if (!name || name.length > 40) continue
    if (NON_GENRE_TAGS.has(name)) continue
    if ((t.count ?? 0) < 20) continue
    return name
  }
  return null
}

/**
 * Look up genres for artists this user has played that nobody has tagged yet.
 *
 * Runs after a sync or an import, best-effort and capped: the mapping is
 * global and an artist only ever needs one lookup, so a library of hundreds
 * fills in over a handful of syncs without ever hammering the API. A NULL
 * genre records "asked, nothing usable" so hopeless artists aren't re-asked;
 * a network failure stores nothing and is retried next time.
 */
export async function syncArtistGenres(
  userId: string,
  apiKey: string,
  opts: { cap?: number; budgetMs?: number } = {},
): Promise<{ looked: number; tagged: number; remaining: number }> {
  const cap = opts.cap ?? 40
  // Stop with time to spare rather than letting the platform kill the whole
  // function — a partial pass records everything it managed; a killed one
  // records nothing and loses the sync response with it.
  const deadline = Date.now() + (opts.budgetMs ?? 25_000)

  // Every artist that appears on a day, not only the one that topped it. The
  // engine labels a day's genre from the SHARE of its plays now, and a share
  // computed over only the day-winners is the old top-artist label wearing a
  // different name — the second- and third-most-played acts are exactly the
  // ones that decide whether a genre holds a majority.
  const missing = await prisma.$queryRaw<{ artist: string }[]>`
    SELECT DISTINCT artist FROM (
      SELECT LOWER("topArtist") AS artist FROM "LastfmLog"
      WHERE "userId" = ${userId} AND "topArtist" IS NOT NULL
      UNION
      SELECT DISTINCT LOWER(k) AS artist
      FROM "LastfmLog", LATERAL jsonb_object_keys("artistPlays") AS k
      WHERE "userId" = ${userId} AND "artistPlays" IS NOT NULL
    ) a
    WHERE artist NOT IN (SELECT "artist" FROM "ArtistGenre")
  `.catch(() => [] as { artist: string }[])

  let looked = 0
  let tagged = 0
  for (const { artist } of missing.slice(0, cap)) {
    if (Date.now() > deadline) break
    let genre: string | null = null
    try {
      const url = `https://ws.audioscrobbler.com/2.0/?method=artist.gettoptags`
        + `&artist=${encodeURIComponent(artist)}&autocorrect=1`
        + `&api_key=${encodeURIComponent(apiKey)}&format=json`
      const res = await fetch(url)
      if (res.status === 403) break // Pro required or key refused: do not keep asking
      if (!res.ok) continue // transient — leave unrecorded so it's retried
      const data = await res.json() as { toptags?: { tag?: unknown } }
      // Same API quirk as recenttracks: one tag arrives as an object, not a
      // one-element array.
      const raw = data.toptags?.tag
      const tags = (Array.isArray(raw) ? raw : raw ? [raw] : []) as { name?: string; count?: number }[]
      genre = pickGenreTag(tags)
    } catch {
      continue
    }
    await prisma.$executeRaw`
      INSERT INTO "ArtistGenre" ("artist", "genre")
      VALUES (${artist}, ${genre})
      ON CONFLICT ("artist") DO NOTHING
    `.catch(() => null)
    looked++
    if (genre) tagged++
  }
  return { looked, tagged, remaining: missing.length - looked }
}

export interface LastfmSyncResult {
  synced: number
  tracks: number
  pages: number
  /** True when the page cap was hit — there is more history than was read. */
  truncated: boolean
}

export async function syncLastfm(
  userId: string,
  apiKey: string,
  username: string,
  opts: { days?: number } = {},
): Promise<LastfmSyncResult> {
  const days = Math.min(Math.max(opts.days ?? 30, 1), 730)
  const from = Math.floor((Date.now() - days * 86400000) / 1000)

  const { tracks: all, pages, truncated } = await fetchRecentTracks(apiKey, username, from)

  const timezone = await getUserTimezone(userId).catch(() => "UTC")
  const byDate = bucketScrobbles(all, timezone)

  let synced = 0
  for (const [date, bucket] of Object.entries(byDate)) {
    const tracksPlayed = bucket.tracks
    const listeningMin = tracksPlayed * MINUTES_PER_TRACK
    const topArtist = topOf(bucket.artists)
    const topTrack = topOf(bucket.titles)
    const id = randomUUID()

    await prisma.$executeRaw`
      INSERT INTO "LastfmLog" ("id", "userId", "date", "tracksPlayed", "listeningMin", "topArtist", "topTrack", "lateTracks", "artistPlays")
      VALUES (${id}, ${userId}, ${date}, ${tracksPlayed}, ${listeningMin}, ${topArtist}, ${topTrack}, ${bucket.late}, ${JSON.stringify(bucket.artists)}::jsonb)
      ON CONFLICT ("userId", "date") DO UPDATE
        SET "tracksPlayed" = EXCLUDED."tracksPlayed",
            "listeningMin" = EXCLUDED."listeningMin",
            "topArtist"    = EXCLUDED."topArtist",
            "topTrack"     = EXCLUDED."topTrack",
            "lateTracks"   = EXCLUDED."lateTracks",
            "artistPlays"  = EXCLUDED."artistPlays"
    `
    synced++
  }

  return { synced, tracks: all.length, pages, truncated }
}
