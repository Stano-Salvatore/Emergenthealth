// What a Health Connect sync brings besides the daily row: workouts and heart points.

import { prisma } from "@/lib/prisma"
import { getGoals } from "@/lib/goals"
import { countsAsWorkout, heartPoints } from "@/lib/health-connect-activity"
import { normalizeWorkoutType, WORKOUT_TYPES } from "@/lib/workouts"

export const HC_WORKOUT_SOURCE = "health_connect"
const MAX_WORKOUTS = 200
const HEART_KEY = "heart_points"
const HEART_KEEP_DAYS = 30

type Timed = { startDate: Date; elapsedTimeSec: number }
const overlaps = (a: Timed, b: Timed) =>
  a.startDate.getTime() < b.startDate.getTime() + b.elapsedTimeSec * 1000 &&
  b.startDate.getTime() < a.startDate.getTime() + a.elapsedTimeSec * 1000

/**
 * Store exercise sessions beside Strava and hand-logged ones. A session that
 * overlaps one already there is the same workout from another app and is
 * skipped; a copy imported earlier gives way once Strava's own arrives.
 */
export async function importHcWorkouts(
  userId: string,
  raw: unknown,
  reconcile?: { from: string; to: string },
): Promise<number> {
  // With a window, the list is everything Health Connect holds for it, so an
  // empty list still means "remove what was deleted".
  if (!Array.isArray(raw) || (raw.length === 0 && !reconcile)) return 0
  const oldest = Date.now() - 64 * 86_400_000
  const incoming = []
  for (const w of (Array.isArray(raw) ? raw : []).slice(0, MAX_WORKOUTS)) {
    if (!w || typeof w !== "object" || typeof w.id !== "string" || !w.id || w.id.length > 100) continue
    if (typeof w.start !== "string" || typeof w.end !== "string") continue
    const start = new Date(w.start), end = new Date(w.end)
    const sec = Math.round((end.getTime() - start.getTime()) / 1000)
    if (!Number.isFinite(sec) || start.getTime() < oldest || end.getTime() > Date.now() + 3_600_000) continue
    const type = normalizeWorkoutType(w.type) ?? "Workout"
    if (!countsAsWorkout(type, sec / 60)) continue
    const utc = start.toISOString().slice(0, 10)
    const day = typeof w.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w.day) &&
      Math.abs(Date.parse(w.day) - Date.parse(utc)) <= 86_400_000 ? w.day : utc
    const title = typeof w.title === "string" ? w.title.trim().slice(0, 80) : ""
    incoming.push({
      userId, stravaId: "hc_" + w.id, source: HC_WORKOUT_SOURCE, type, day,
      name: title || WORKOUT_TYPES.find(t => t.value === type)?.label || type,
      startDate: start, movingTimeSec: sec, elapsedTimeSec: sec,
    })
  }
  if (!incoming.length && !reconcile) return 0
  incoming.sort((a, b) => b.elapsedTimeSec - a.elapsedTimeSec)
  const first = incoming.length ? Math.min(...incoming.map(w => w.startDate.getTime())) : Date.parse(reconcile!.from) - 86_400_000
  const existing = await prisma.stravaActivity.findMany({
    where: { userId, startDate: { gte: new Date(Math.min(first, reconcile ? Date.parse(reconcile.from) - 86_400_000 : first) - 86_400_000) } },
    select: { id: true, stravaId: true, source: true, startDate: true, elapsedTimeSec: true, movingTimeSec: true, type: true, name: true, day: true },
  })
  const others = existing.filter(e => e.source !== HC_WORKOUT_SOURCE)
  let mine = existing.filter(e => e.source === HC_WORKOUT_SOURCE)

  // Deleted in Health Connect: imported before, inside the window the phone
  // just read, and no longer in its list.
  if (reconcile) {
    const ids = new Set(incoming.map(w => w.stravaId))
    const gone = mine.filter(m => m.day >= reconcile.from && m.day <= reconcile.to && !ids.has(m.stravaId))
    if (gone.length) {
      await prisma.stravaActivity.deleteMany({ where: { userId, id: { in: gone.map(g => g.id) } } })
      mine = mine.filter(m => !gone.includes(m))
    }
  }

  const shadowed = mine.filter(m => others.some(o => overlaps(o, m)))
  if (shadowed.length) await prisma.stravaActivity.deleteMany({ where: { userId, id: { in: shadowed.map(s => s.id) } } })

  // The same session imported earlier: bring it up to date if it changed.
  const byId = new Map(mine.filter(m => !shadowed.includes(m)).map(m => [m.stravaId, m]))
  let updated = 0
  for (const w of incoming) {
    const m = byId.get(w.stravaId)
    if (!m) continue
    if (m.startDate.getTime() === w.startDate.getTime() && m.elapsedTimeSec === w.elapsedTimeSec && m.movingTimeSec === w.movingTimeSec && m.type === w.type && m.name === w.name && m.day === w.day) continue
    await prisma.stravaActivity.update({
      where: { id: m.id },
      data: { startDate: w.startDate, elapsedTimeSec: w.elapsedTimeSec, movingTimeSec: w.movingTimeSec, type: w.type, name: w.name, day: w.day },
    })
    Object.assign(m, { startDate: w.startDate, elapsedTimeSec: w.elapsedTimeSec })
    updated++
  }

  type Kept = Timed & { source: string; type: string }
  const kept: Kept[] = [
    ...others.map(o => ({ ...o, type: "" })),
    ...mine.filter(m => !shadowed.includes(m)).map(m => ({ ...m, source: HC_WORKOUT_SOURCE })),
  ]
  const ids = new Set(mine.map(m => m.stravaId))
  // Two Health Connect sessions of different kinds that overlap are two
  // workouts (a run logged by one app while another logged the strength
  // part). The same kind at the same time is one workout seen by two apps.
  const duplicate = (k: Kept, w: { type: string }) =>
    k.source !== HC_WORKOUT_SOURCE || !k.type || !w.type || k.type === w.type
  const fresh = []
  for (const w of incoming) {
    if (ids.has(w.stravaId) || kept.some(k => overlaps(k, w) && duplicate(k, w))) continue
    ids.add(w.stravaId); kept.push({ ...w, source: HC_WORKOUT_SOURCE }); fresh.push(w)
  }
  if (!fresh.length) return updated
  return updated + (await prisma.stravaActivity.createMany({ data: fresh, skipDuplicates: true })).count
}

async function readHeartPoints(userId: string): Promise<Record<string, number>> {
  const row = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: HEART_KEY } } })
  try { return row ? JSON.parse(row.value) ?? {} : {} } catch { return {} }
}

/** Heart points for one day, or null when that day had no heart-rate data. */
export async function loadHeartPoints(userId: string, date: Date | null | undefined): Promise<number | null> {
  if (!date) return null
  const v = (await readHeartPoints(userId).catch(() => ({} as Record<string, number>)))[date.toISOString().slice(0, 10)]
  return typeof v === "number" ? v : null
}

export async function saveHeartPoints(userId: string, days: { date: string; hrMinutes?: unknown; restingHR?: number }[]) {
  const withHr = days.filter(d => d.hrMinutes != null)
  if (!withHr.length) return
  const [goals, stored] = await Promise.all([getGoals(userId), readHeartPoints(userId)])
  const age = goals.birthYear ? new Date().getUTCFullYear() - goals.birthYear : null
  const rests = days.map(d => d.restingHR).filter((r): r is number => typeof r === "number" && r >= 30 && r <= 110).sort((a, b) => a - b)
  const usual = rests.length ? rests[Math.floor(rests.length / 2)] : null
  let any = false
  for (const d of withHr) {
    const p = heartPoints(d.hrMinutes, usual, age)
    if (p != null) { stored[d.date] = p; any = true }
  }
  if (!any) return
  const value = JSON.stringify(Object.fromEntries(Object.keys(stored).sort().slice(-HEART_KEEP_DAYS).map(k => [k, stored[k]])))
  await prisma.userPreference.upsert({
    where: { userId_key: { userId, key: HEART_KEY } },
    create: { userId, key: HEART_KEY, value }, update: { value },
  })
}
