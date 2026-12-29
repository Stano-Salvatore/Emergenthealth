import { prisma } from "@/lib/prisma"
import { getUserTimezone } from "@/lib/user-timezone"
import { localDateStr } from "@/lib/local-date"
import { loadSyncOverview } from "@/lib/sync-status-load"
import { agoLabel, isOverdue, SYNC_OVERDUE_HOURS } from "@/lib/sync-status"
import { CHAT_ID_KEY } from "@/lib/telegram"
import { SAID_KEY, parseSaid } from "@/lib/emergy-say"
import { agoShort, broughtBackLabel, dayLabel, freshnessTone, latestDayIn, type StatusRow } from "@/lib/status-rows"
import { SCREEN_TIME_READABLE } from "@/lib/native/screen-time"

// Everything the app is connected to, and when it last did its job — one
// query batch, one screen. Every line is something that was recorded or an
// honest "not connected"; nothing is called fine because it hasn't complained.

const PREF_KEYS = [
  CHAT_ID_KEY, "local_notifications_synced", "widget_api_key",
  "reminders_sent", "daily_nudges_sent", "emergy_push:sent", "wind_down_last_sent", SAID_KEY,
]


/** Older Last.fm failures were stored as the raw status. Say what to do instead. */
function plainSyncError(id: string, error: string | undefined): string | undefined {
  if (id === "lastfm" && error && /refused the connection \(403\)/.test(error)) {
    return "Last.fm refused to share listening history (403). Since December 2026 that usually means the account that owns the API key needs Last.fm Pro; copying the key again only helps if the key itself was rejected."
  }
  return error
}

export async function loadStatusOverview(
  userId: string,
  opts: { isOwner?: boolean } = {},
): Promise<{
  rows: StatusRow[]
  today: string
  cadenceMinutes: number
  /** The rule the rows above were painted with, so the screen can state it. */
  overdueHours: number
  newestHealthDate: string | null
  /** Connected sources a "sync now" can actually drive from the server. */
  serverSources: string[]
}> {
  const timezone = await getUserTimezone(userId)
  const today = localDateStr(timezone)

  const [
    sync, lastfmLog, rescueLog, screenLog, weatherLog, locationPoint, github,
    webPush, fcmCount, fcmNewest, prefs, lastReply, medSchedules,
  ] = await Promise.all([
    loadSyncOverview(userId),
    prisma.lastfmLog.findFirst({ where: { userId }, orderBy: { date: "desc" }, select: { date: true } }).catch(() => null),
    prisma.rescuetimeLog.findFirst({ where: { userId }, orderBy: { date: "desc" }, select: { date: true } }).catch(() => null),
    prisma.screenTimeLog.findFirst({ where: { userId }, orderBy: { date: "desc" }, select: { date: true } }).catch(() => null),
    prisma.weatherLog.findFirst({ where: { userId }, orderBy: { date: "desc" }, select: { date: true } }).catch(() => null),
    prisma.locationPoint.findFirst({ where: { userId }, orderBy: { trackedAt: "desc" }, select: { trackedAt: true } }).catch(() => null),
    prisma.gitHubProfile.findFirst({ where: { userId }, select: { username: true } }).catch(() => null),
    prisma.pushSubscription.count({ where: { userId } }).catch(() => 0),
    prisma.fcmToken.count({ where: { userId } }).catch(() => 0),
    prisma.fcmToken.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }).catch(() => null),
    prisma.userPreference.findMany({ where: { userId, key: { in: PREF_KEYS } }, select: { key: true, value: true } })
      .catch(() => [] as { key: string; value: string }[]),
    prisma.chatMessage.findFirst({ where: { userId, role: "assistant" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }).catch(() => null),
    prisma.medSchedule.count({ where: { userId, active: true } }).catch(() => 0),
  ])

  const pref = (key: string) => prefs.find(p => p.key === key)?.value ?? null
  const rows: StatusRow[] = []

  // ── Data sources ──────────────────────────────────────────────────────────
  const newestBySource: Record<string, string | null | undefined> = {
    oura: sync.newestHealthDate,
    lastfm: lastfmLog?.date ?? null,
    rescuetime: rescueLog?.date ?? null,
  }
  for (const s of sync.sources) {
    if (!s.connected) {
      rows.push({ id: s.id, group: "Data", label: s.label, tone: "off", value: "not connected" })
      continue
    }
    if (!s.run) {
      rows.push({ id: s.id, group: "Data", label: s.label, tone: "warn", value: "connected, never synced" })
      continue
    }
    const when = agoLabel(s.run.at) ?? "unknown"
    if (!s.run.ok) {
      rows.push({ id: s.id, group: "Data", label: s.label, tone: "bad", value: `failed ${when}`, detail: plainSyncError(s.id, s.run.error) })
      continue
    }
    // A server source that should have run and hasn't is worth an amber; a
    // phone source only runs when the phone does, so it is never "late".
    // The rule itself lives in sync-status.ts, where it can be tested.
    const late = isOverdue(s.run, s.driver)
    const brought = broughtBackLabel(s.run.items)
    // A second opinion where we hold one: a sync can report success and
    // still be bringing back nothing, and "synced 10 minutes ago" over
    // three-week-old data is exactly the state worth seeing at a glance.
    const newest = newestBySource[s.id]
    // A source can report a clean run while part of it was refused — a scope
    // the token was never granted looks exactly like a quiet endpoint from
    // here. Named, not coloured: on a plan that simply doesn't include one of
    // them this is permanent, and a permanent amber is a dot nobody reads.
    // The reason itself is on the screen showing the blank it caused.
    const refused = Object.values(s.run.endpoints ?? {}).filter(e => e.state === "failed").length
    const base = newest ? `data to ${dayLabel(newest, today)}` : brought ?? undefined
    const detail = refused
      ? `${base ? `${base} · ` : ""}${refused} request${refused === 1 ? "" : "s"} refused`
      : base
    rows.push({ id: s.id, group: "Data", label: s.label, tone: late ? "warn" : "ok", value: `synced ${when}`, detail })
  }
  /**
   * A source we know by "has any log ever landed": screen time, weather, and
   * anything where the connection lives on the phone rather than as a key in
   * a table. Ancient data is not proof of a live link — it is proof of an
   * old one — so past staleAfterDays we call it what it is: went quiet.
   */
  const dayRow = (id: string, label: string, connected: boolean, day: string | null, warnAfter: number, staleAfterDays = 14) => {
    if (!connected) return rows.push({ id, group: "Data", label, tone: "off", value: "not connected" })
    if (!day) return rows.push({ id, group: "Data", label, tone: "warn", value: "connected, no data yet" })
    const ageDays = Math.max(0, Math.round((Date.parse(today + "T12:00:00Z") - Date.parse(day + "T12:00:00Z")) / 86400000))
    if (ageDays > staleAfterDays) {
      return rows.push({ id, group: "Data", label, tone: "off", value: `went quiet ${dayLabel(day, today)}` })
    }
    rows.push({ id, group: "Data", label, tone: freshnessTone(day, today, warnAfter), value: `data ${dayLabel(day, today)}` })
  }
  // Last.fm and RescueTime used to be dayRows; since they joined
  // SYNC_SOURCES the loop above owns them (their data freshness rides in
  // its detail), and keeping both painted each of them twice under the
  // same React key with two different answers.
  if (SCREEN_TIME_READABLE) {
    dayRow("screentime", "Screen time", !!screenLog, screenLog?.date ?? null, 2)
  }
  dayRow("weather", "Weather", !!weatherLog, weatherLog?.date ?? null, 1)
  if (locationPoint) {
    const ageH = (Date.now() - locationPoint.trackedAt.getTime()) / 3600000
    rows.push({ id: "location", group: "Data", label: "Location", tone: ageH > 12 ? "warn" : "ok", value: `last updated ${agoShort(locationPoint.trackedAt)}` })
  } else {
    rows.push({ id: "location", group: "Data", label: "Location", tone: "off", value: "no fixes yet" })
  }
  rows.push(github
    ? { id: "github", group: "Data", label: "GitHub", tone: "ok", value: `@${github.username}` }
    : { id: "github", group: "Data", label: "GitHub", tone: "off", value: "not connected" })

  // ── Notifications ─────────────────────────────────────────────────────────
  rows.push(fcmCount > 0
    ? { id: "fcm", group: "Notifications", label: "App push (phone)", tone: "ok", value: `${fcmCount} device${fcmCount === 1 ? "" : "s"}`, detail: fcmNewest ? `registered ${agoShort(fcmNewest.updatedAt)}` : undefined }
    : { id: "fcm", group: "Notifications", label: "App push (phone)", tone: process.env.FCM_SERVICE_ACCOUNT ? "off" : "warn", value: process.env.FCM_SERVICE_ACCOUNT ? "no device registered" : "not set up yet" })
  rows.push(webPush > 0
    ? { id: "webpush", group: "Notifications", label: "Browser push", tone: "ok", value: `${webPush} browser${webPush === 1 ? "" : "s"}` }
    : { id: "webpush", group: "Notifications", label: "Browser push", tone: "off", value: "none" })
  const localSync = (() => { try { return JSON.parse(pref("local_notifications_synced") ?? "null") as { syncedAt?: string; windowDays?: number } | null } catch { return null } })()
  rows.push(localSync?.syncedAt
    ? { id: "local", group: "Notifications", label: "Phone reminders", tone: (Date.now() - Date.parse(localSync.syncedAt)) / 86400000 > 3 ? "warn" : "ok", value: `scheduled ${agoShort(localSync.syncedAt)}`, detail: localSync.windowDays ? `${localSync.windowDays} days ahead` : undefined }
    : { id: "local", group: "Notifications", label: "Phone reminders", tone: "off", value: "never scheduled" })
  const sentDays = ["reminders_sent", "daily_nudges_sent", "emergy_push:sent", "wind_down_last_sent"].map(k => latestDayIn(pref(k))).filter((d): d is string => !!d)
  const lastDelivery = sentDays.length ? sentDays.reduce((a, b) => (a > b ? a : b)) : null
  rows.push({
    id: "delivery", group: "Notifications", label: "Scheduled deliveries",
    tone: !process.env.CRON_SECRET ? "bad" : lastDelivery ? freshnessTone(lastDelivery, today, 1) : "off",
    value: !process.env.CRON_SECRET ? "Schedules are paused" : lastDelivery ? `last sent ${dayLabel(lastDelivery, today)}` : "nothing sent yet",
  })
  if (process.env.TELEGRAM_BOT_TOKEN || opts.isOwner || pref(CHAT_ID_KEY)) {
    rows.push(pref(CHAT_ID_KEY)
      ? { id: "telegram", group: "Notifications", label: "Telegram", tone: "ok", value: "linked" }
      : { id: "telegram", group: "Notifications", label: "Telegram", tone: "off", value: process.env.TELEGRAM_BOT_TOKEN ? "not linked" : "not available yet" })
  }
  rows.push({
    id: "email", group: "Notifications", label: "Email",
    tone: !process.env.RESEND_API_KEY ? "off" : process.env.EMAIL_FROM?.trim() ? "ok" : "warn",
    value: !process.env.RESEND_API_KEY
      ? "not available yet"
      : process.env.EMAIL_FROM?.trim()
        ? "ready"
        : opts.isOwner
          ? "sandbox sender — reaches only the owner"
          : "email summaries aren't fully set up yet",
  })
  rows.push(pref("widget_api_key")
    ? { id: "widget", group: "Notifications", label: "Home-screen widgets", tone: "ok", value: "activated" }
    : { id: "widget", group: "Notifications", label: "Home-screen widgets", tone: "off", value: "not activated" })

  // ── Emergy ────────────────────────────────────────────────────────────────
  rows.push(process.env.ANTHROPIC_API_KEY
    ? { id: "emergy", group: "Emergy", label: "Emergy", tone: "ok", value: lastReply ? `last replied ${agoShort(lastReply.createdAt)}` : "ready, never chatted" }
    : { id: "emergy", group: "Emergy", label: "Emergy", tone: "bad", value: opts.isOwner ? "ANTHROPIC_API_KEY missing" : "Emergy isn't available right now" })
  const said = parseSaid(pref(SAID_KEY))
  rows.push({ id: "said", group: "Emergy", label: "Nudges from him", tone: said.length ? "ok" : "off", value: said.length ? `last ${agoShort(said[0].at)}` : "none yet" })
  rows.push({ id: "meds", group: "Emergy", label: "Medication schedules", tone: medSchedules ? "ok" : "off", value: medSchedules ? `${medSchedules} active` : "none" })

  return {
    rows, today,
    cadenceMinutes: sync.cadenceMinutes,
    overdueHours: SYNC_OVERDUE_HOURS,
    newestHealthDate: sync.newestHealthDate,
    serverSources: sync.sources.filter(s => s.connected && s.driver === "server").map(s => s.id),
  }
}
