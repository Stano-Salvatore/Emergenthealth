/* eslint-disable @typescript-eslint/no-explicit-any */
// Local notification helper — schedules reminders, habits, medication doses and
// the daily nudges as native Android notifications via the Capacitor Local
// Notifications plugin. No-ops on the web.
//
// Anything whose time is knowable in advance belongs here rather than in a
// server cron. A local notification fires at the exact minute, with no network,
// with the app closed, and survives a reboot; a pushed one needs a cron to come
// round, the network to be up and the app to be alive. The server keeps the
// notifications it alone can decide — Emergy's water check, anomaly and
// correlation watches, digests — because those depend on data the phone
// doesn't have.

// Statically imported, deliberately. These were loaded with dynamic import()
// so the plugin's code stayed out of the web bundle — and on one phone that
// chunk request simply never came back: "no verdict after 12s — the call
// never came back (stuck at: loading plugin…)", on a page whose own clocks
// were provably ticking the whole time. Every notification feature waits
// behind that fetch, so the outage was total and permanent while the page
// itself worked fine. A static import rides in the bundle the page has
// already loaded — the card cannot render without it — so there is no
// request left to hang. Both modules are safe to evaluate without a browser
// (verified under plain Node), which keeps server rendering working.
import { Capacitor } from "@capacitor/core"
import { LocalNotifications } from "@capacitor/local-notifications"
import { intentionQuestion } from "@/lib/checkin-mode"
import { NOTIF_CHOICE_LS, notificationPromptHeld } from "@/lib/onboarding-prefs"

import { activeOn, packOf } from "@/lib/med-schedule"
import { scheduleHeadPops } from "@/lib/native/bubble"
import { chatBubbleStatus, scheduleChatNudges, type ChatNudge } from "@/lib/native/chat-bubbles"
import { chatLine, stripEmoji } from "@/lib/emergy-chat-push"
import { isScheduledOn } from "@/lib/habit-schedule"
import { normalizeRepeat, occurrencesBetween } from "@/lib/recurrence"

type Reminder = {
  id: string
  title: string
  description?: string | null
  dueDate?: string | null
  reminderTime?: string | null   // "HH:MM", the time the user actually picked
  isCompleted?: boolean
  /** "daily" | "weekdays" | "weekly" | "monthly" | "yearly" — see lib/recurrence. */
  repeat?: string | null
  repeatUntil?: string | null
}

type HabitReminder = {
  id: string
  name: string
  reminderTime?: string | null   // "HH:MM"
  completedToday?: boolean
  skippedToday?: boolean
  /** Whether the schedule asks for it today at all (off-days stay quiet). */
  dueToday?: boolean
  scheduleDays?: number[]
  timesPerWeek?: number | null
}

type MedReminder = {
  id: string
  name: string
  dose?: string | null
  times: string[]                // "HH:mm", local
  daysOfWeek: number[]           // 0 = Sunday; empty means every day
  active: boolean
  remind?: boolean
  startDate?: string | null      // YYYY-MM-DD
  endDate?: string | null
  /** A pack rhythm (the pill's 21 on, 7 off); the break days never ring. */
  packOnDays?: number | null
  packOffDays?: number | null
  packStart?: string | null
  takenToday?: number
}

type EventAlert = {
  id: string
  eventId: string
  occurrence: string
  title: string
  start: string          // ISO, or YYYY-MM-DD for all-day
  isAllDay: boolean
  alertMinutes?: number | null
  location?: string | null
}

/** Daily nudge times, from Settings. Noon and evening are on/off only. */
export type NudgePrefs = {
  morningHour: number
  noon: boolean
  evening: boolean
}

const DEFAULT_NUDGE_PREFS: NudgePrefs = { morningHour: 8, noon: true, evening: true }

// How many days ahead each habit's daily reminder is scheduled. A repeating
// alarm can't be cancelled for a single day, so instead of one repeating alarm
// per habit we lay down a short rolling window of one-shots and refresh it
// whenever the app is opened — that way a habit already ticked off today
// doesn't buzz anyway.
const HABIT_WINDOW_DAYS = 7

// Same reasoning for medication: a dose already logged today shouldn't buzz,
// which a repeating alarm can't express.
const MED_WINDOW_DAYS = 7

/** Cap per schedule, so one medication can't consume the whole id block. */
const MAX_MED_TIMES = 7

// Android will accept far more than this, but a runaway loop shouldn't be able
// to flood the notification tray.
const MAX_SCHEDULED = 400

const NUDGES_KEY = "notif_nudges" // localStorage: "off" disables daily nudges

// Action buttons on the notifications themselves, so ticking off a habit or
// logging a dose doesn't require opening the app. Each type's buttons are
// registered with Android once per sync; the ids come back verbatim in the
// localNotificationActionPerformed event handled below.
const ACTION_TYPES = [
  { id: "HABIT_REMINDER", actions: [{ id: "done", title: "✓ Done" }, { id: "snooze", title: "Snooze 30 min" }] },
  { id: "TODO_REMINDER",  actions: [{ id: "done", title: "✓ Done" }, { id: "snooze", title: "Snooze 30 min" }] },
  { id: "MED_REMINDER",   actions: [{ id: "taken", title: "✓ Took it" }, { id: "snooze", title: "Snooze 30 min" }] },
]

// Emergy fronts every notification: his silhouette is the status-bar icon
// (capacitor.config.ts), and this is the full-colour picture Android shows
// beside the text. Applied at the schedule boundary rather than at each of the
// places a notification is built, so none of them can forget him.
const EMERGY_LARGE_ICON = "ic_emergy_large"

/**
 * No emoji in anything Emergy shows as a notification or says beside his head.
 * The daily nudges were written with one ("Hydration check" carried a water
 * drop), and a phone keeps whatever was scheduled until the next sync, so the
 * strip happens here, at the one door every local notification goes through,
 * rather than in each template.
 */
function plainText<T>(value: T): T {
  if (typeof value !== "string") return value
  return stripEmoji(value).replace(/[\u2713\u2714\u2717\u2718\u2611\u2612]\uFE0F?/gu, "").replace(/\s{2,}/g, " ").trim() as T
}

function fromEmergy<T extends Record<string, any>>(notifications: T[]): T[] {
  return notifications.map(n => ({
    largeIcon: EMERGY_LARGE_ICON,
    ...n,
    ...(typeof n.title === "string" ? { title: plainText(n.title) } : {}),
    ...(typeof n.body === "string" ? { body: plainText(n.body) } : {}),
  }))
}

const SNOOZE_MINUTES = 30
const SNOOZE_ID_BASE = 950_000
const SNOOZE_ID_SPAN = 10_000

// If a native bridge call doesn't respond within `ms`, treat it as unavailable
// rather than hanging forever. On an APK built without the notifications plugin
// registered natively, the call never resolves — it goes to a native side that
// isn't listening. Every bridge call below is wrapped, because one unwrapped
// call is enough to strand the UI: "Send test" sat on "Sending…" forever not
// because the test hung, but because reading the permission afterwards did.
//
// The deadline is kept by two clocks. Samsung's power saving mode throttles a
// WebView's timer queue to a crawl, which froze every setTimeout-based
// timeout together with the calls it was guarding — "Sending…" for five
// minutes on a phone where the same call answers in 8ms with the saver off.
// A MessageChannel pump is a chain of macrotasks, not timers, and is exempt
// from that clamping (it is how React's scheduler dodges the same throttle),
// so the fallback fires on schedule even when setTimeout cannot.
function startDeadline(ms: number): Promise<void> & { cancel: () => void } {
  let stop = () => {}
  const promise = new Promise<void>(resolve => {
    const end = Date.now() + ms
    let stopped = false
    let mc: MessageChannel | null = null
    const cleanup = () => {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      if (mc) {
        mc.port1.onmessage = null
        mc.port1.close()
        mc.port2.close()
      }
    }
    const fire = () => {
      if (stopped) return
      cleanup()
      resolve()
    }
    const timer = setTimeout(fire, ms)
    stop = cleanup
    try {
      mc = new MessageChannel()
      mc.port1.onmessage = () => {
        if (stopped) return
        if (Date.now() >= end) fire()
        else mc!.port2.postMessage(0)
      }
      mc.port2.postMessage(0)
    } catch {
      // No MessageChannel — the plain timer stays as the only clock.
    }
  }) as Promise<void> & { cancel: () => void }
  promise.cancel = () => stop()
  return promise
}

/**
 * A deadline the UI can hold independently of the work it is waiting on.
 *
 * Every bounded call in this module still produced a button stuck on
 * "Sending…" past its own timeout, so the screen must be able to give a
 * verdict without trusting anything in here to resolve — a watchdog inside
 * the machinery under suspicion is no watchdog at all.
 *
 * Cancel it once the work finishes. The pump is a chain of macrotasks with no
 * delay between them, which is what makes it immune to timer throttling and
 * also what makes it expensive: left running after the race is decided it
 * spins the main thread until its deadline, and the longest deadline here is
 * a minute.
 */
export function deadline(ms: number): Promise<void> & { cancel: () => void } {
  return startDeadline(ms)
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  const d = startDeadline(ms)
  return Promise.race([p.finally(() => d.cancel()), d.then(() => fallback)])
}

const BRIDGE_TIMEOUT_MS = 6000

/** Await a bridge call, resolving to `fallback` if it never answers or throws. */
async function bridge<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await withTimeout(call(), BRIDGE_TIMEOUT_MS, fallback)
  } catch {
    return fallback
  }
}

// One success is permanent: a phone proved that raw imports and bridge calls
// can all answer in single-digit milliseconds while this wrapper reported
// "nothing there" — every user-visible feature funnels through here, so its
// null IS the notifications outage. Caching means a single good resolution
// anywhere in the session heals every later caller, and when it does fail,
// `lastPluginFailure` records which branch — the word "unavailable" alone has
// cost days.
let cachedPlugin: any | null = null
let lastPluginFailure = "not attempted yet"

/** Why the most recent getPlugin() returned null. For diagnostics display. */
export function getLastPluginFailure(): string {
  return lastPluginFailure
}

// No awaiting, no fetching, no timeout — the modules are already here by the
// time anything can call this. What is left is the only question that was
// ever worth asking: is this the native app, and did the APK register the
// plugin.
function getPlugin(): any | null {
  if (cachedPlugin) return cachedPlugin
  if (typeof window === "undefined") {
    lastPluginFailure = "server render"
    return null
  }
  if (Capacitor?.isNativePlatform?.() !== true) {
    lastPluginFailure = `isNativePlatform() returned ${String(Capacitor?.isNativePlatform?.())}`
    return null
  }
  if (!LocalNotifications) {
    lastPluginFailure = "@capacitor/local-notifications has no LocalNotifications export"
    return null
  }
  cachedPlugin = LocalNotifications
  lastPluginFailure = "loaded"
  return cachedPlugin
}

/** Request notification permission. Returns true if granted (or already granted). */
export async function ensureNotificationPermission(): Promise<boolean> {
  const ln = getPlugin()
  if (!ln) return false
  const check = await bridge<any>(() => ln.checkPermissions(), null)
  if (check?.display === "granted") return true
  // The OS prompt is user-driven, so it gets longer than a plain bridge call.
  const req = await withTimeout<any>(ln.requestPermissions().catch(() => null), 60_000, null)
  return req?.display === "granted"
}

// Local notification ids must be 32-bit ints, so cuids are hashed into one.
// The space is partitioned so the kinds can never collide:
//   0 – 399,999          to-do reminders
//   400,000 – 889,999    habit reminders (hash × 7 + day offset)
//   910,001+             the daily nudges
//   950,000 – 959,999    snoozed copies (random slot at snooze time)
//   1,000,000 – 1,999,999  medication doses (hash × 50 + day × 7 + time index)
function hashId(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (Math.imul(31, h) + id.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function reminderNotifId(id: string): number {
  return hashId(id) % 400_000
}

export function habitNotifId(habitId: string, dayOffset: number): number {
  return 400_000 + (hashId(habitId) % 70_000) * 7 + dayOffset
}

// 50 slots per schedule = 7 days × 7 times, with room to spare.
export function medNotifId(scheduleId: string, dayOffset: number, timeIndex: number): number {
  return 1_000_000 + (hashId(scheduleId) % 20_000) * 50 + dayOffset * MAX_MED_TIMES + timeIndex
}

/** App-event alerts sit between the habit block and the nudges. */
export function eventNotifId(eventId: string, occurrence: string): number {
  return 890_000 + (hashId(`${eventId}:${occurrence}`) % 20_000)
}

// A local Date for a given day offset at "HH:MM" in the phone's own timezone.
function localTimeOn(dayOffset: number, hhmm: string): Date | null {
  const [h, m] = hhmm.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(h, m, 0, 0)
  return d
}

/** YYYY-MM-DD for a day offset, in the phone's own timezone. */
function localDateOn(dayOffset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Whether daily nudges are enabled (default on). */
export function nudgesEnabled(): boolean {
  try {
    return localStorage.getItem(NUDGES_KEY) !== "off"
  } catch {
    return true
  }
}

export function setNudgesEnabled(on: boolean): void {
  try {
    localStorage.setItem(NUDGES_KEY, on ? "on" : "off")
  } catch {
    /* ignore */
  }
}

/**
 * The three daily nudges, built from the user's Settings.
 *
 * These used to be hard-coded at 08:00, 13:00 and 20:00 with no way to change
 * them — while Settings showed a morning-hour picker and noon/evening toggles
 * that drove three server crons nothing ever scheduled. So the controls you
 * could see did nothing and the notifications you actually got couldn't be
 * configured. Same preferences, now driving the notifications that really fire.
 */
export function buildNudges(prefs: NudgePrefs): { id: number; title: string; body: string; hour: number; minute: number; url: string }[] {
  // Each nudge names where it belongs: a hydration reminder that opens the
  // dashboard has asked a question and then hidden the answer.
  const out = [{
    id: 910001,
    title: "Morning check-in",
    body: "Log your energy, mood & focus — takes 10 seconds.",
    hour: Math.max(0, Math.min(23, prefs.morningHour)),
    minute: 0,
    url: "/dashboard/checkin",
  }]
  if (prefs.noon) {
    out.push({ id: 910002, title: "Hydration check", body: "How's your water intake looking today?", hour: 13, minute: 0, url: "/dashboard/intake" })
  }
  if (prefs.evening) {
    out.push({ id: 910003, title: "Habits", body: "Any habits left to close out before bed?", hour: 20, minute: 0, url: "/dashboard/habits" })
  }
  return out
}

/**
 * Cancel everything we scheduled and re-schedule from scratch: upcoming
 * reminders (one-shot) + daily nudges (repeating), unless nudges are off.
 * Returns the number of notifications scheduled.
 */
/** How many days of daily-nudge pops to lay down at a time. */
const POP_WINDOW_DAYS = 7

/** Never set more alarms than this, however the schedule grows. */
const MAX_POPS = 120

/**
 * The moments at which Emergy should appear and say something.
 *
 * One-shot notifications map straight across. Repeating daily nudges are
 * expanded into a rolling window of individual occurrences — the same way this
 * module already handles habits, because a repeating alarm has no single
 * instant and an alarm needs one.
 *
 * That expansion was left out at first, on the grounds that a computed next
 * occurrence would drift from the notification if the schedule changed. It
 * cannot: the whole set is replaced on every sync, so a changed schedule
 * corrects itself the next time the app opens. Leaving it out meant the
 * feature only ever fired for things a person might not have — for someone
 * whose only scheduled notifications are the three daily nudges it did nothing
 * at all, and reported "0 armed" as though that were an answer.
 */
export function buildPops(
  scheduled: { id: number; title: string; body?: string; schedule?: unknown }[],
  nudgePrefs: NudgePrefs,
  now: Date = new Date(),
  nudgesOn = true,
): { id: number; at: number; message: string }[] {
  const pops: { id: number; at: number; message: string }[] = []
  // Sequential ids. They are only PendingIntent request codes, and the set is
  // cancelled from a stored list rather than by recomputing them, so they need
  // to be unique among themselves and nothing more.
  const push = (at: number, title: string, body?: string) => {
    if (!Number.isFinite(at) || at <= now.getTime()) return
    const t = stripEmoji(title)
    const b = body ? stripEmoji(body) : ""
    pops.push({ id: pops.length + 1, at, message: b ? `${t} — ${b}` : t })
  }

  for (const n of scheduled) {
    const at = (n.schedule as { at?: unknown } | undefined)?.at
    if (at instanceof Date) push(at.getTime(), n.title, n.body)
  }

  if (nudgesOn) {
    for (const nudge of buildNudges(nudgePrefs)) {
      for (let day = 0; day < POP_WINDOW_DAYS; day++) {
        const at = new Date(now)
        at.setDate(at.getDate() + day)
        at.setHours(nudge.hour, nudge.minute, 0, 0)
        push(at.getTime(), nudge.title, nudge.body)
      }
    }
  }

  return pops.sort((a, b) => a.at - b.at).slice(0, MAX_POPS)
}

/** The one-shot "how did today go?" — outside the repeating nudges' ids. */
/** The daily nudges, in the shape the native chat schedules them. */
export function buildChatNudges(scheduled: { id: number; title: string; body?: string; schedule?: any; extra?: any }[]): ChatNudge[] {
  return scheduled.filter(s => s.extra?.kind === "nudge").map(s => {
    const base = { id: s.id, message: chatLine(s.title, s.body ?? "", false), link: s.extra.url as string }
    const on = s.schedule?.on
    return on ? { ...base, daily: true, hour: on.hour, minute: on.minute } : { ...base, at: new Date(s.schedule?.at).getTime() }
  })
}

const INTENTION_NUDGE_ID = 910004
const INTENTION_NUDGE_HOUR = 20

export async function syncNotifications(
  reminders: Reminder[],
  habits: HabitReminder[] = [],
  meds: MedReminder[] = [],
  nudgePrefs: NudgePrefs = DEFAULT_NUDGE_PREFS,
  events: EventAlert[] = [],
  // This morning's intention, when it has no evening answer yet. Today's
  // evening gets a one-shot asking about it; the repeating nudges carry a
  // fixed body and cannot.
  openIntention: string | null = null,
): Promise<number> {
  const ln = getPlugin()
  if (!ln) return 0

  // Scheduling must never raise the OS prompt. Onboarding and Settings are
  // the only places that ask; a first dashboard load after "Not now" used to
  // pop the Android dialog anyway, because this rebuild requested permission.
  try {
    if (notificationPromptHeld(localStorage.getItem(NOTIF_CHOICE_LS))
      && (await getNotificationPermission()) !== "granted") return 0
  } catch { /* private mode — still never prompt from a rebuild */ }
  const granted = (await getNotificationPermission()) === "granted"
  if (!granted) return 0

  try {
    // Android tolerates re-registering the same types on every sync.
    await ln.registerActionTypes?.({ types: ACTION_TYPES }).catch(() => {})

    // Clear previously scheduled notifications so we don't pile up duplicates.
    // Snoozed copies survive: the user explicitly asked for those, and this
    // rebuild would otherwise eat a snooze whenever the app gets opened
    // before it fires.
    const pending = await bridge<any>(() => ln.getPending(), null)
    const cancellable = (pending?.notifications ?? []).filter(
      (n: { id: number }) => !(n.id >= SNOOZE_ID_BASE && n.id < SNOOZE_ID_BASE + SNOOZE_ID_SPAN),
    )
    if (cancellable.length) {
      await bridge<any>(() => ln.cancel({ notifications: cancellable.map((n: { id: number }) => ({ id: n.id })) }), null)
    }

    const now = Date.now()
    const toSchedule: any[] = []

    // ── To-do reminders ──────────────────────────────────────────────────
    // These used to be scheduled at the due date itself, which is stored at
    // UTC midnight — so "Tomorrow 9am" buzzed at about 02:00 local and the
    // time the user actually picked was never used at all.
    for (const r of reminders) {
      if (r.isCompleted || !r.dueDate) continue
      const dueDay = r.dueDate.slice(0, 10)
      // A repeating reminder rings on every occurrence inside the window, not
      // only the one it currently sits on — if the current one is ticked, the
      // resync after that lays the next down; if it isn't, the next still
      // rings rather than waiting on the missed one.
      //
      // Counted from today, not from the due date: the limit caps occurrences
      // found, so one left unticked for a week or more spent all of them on
      // days already gone and never rang again. The due date stays the
      // anchor, which is what keeps a weekly one on its weekday.
      const repeat = normalizeRepeat(r.repeat)
      const today = localDateOn(0)
      const days = repeat
        ? occurrencesBetween(dueDay, repeat, dueDay > today ? dueDay : today, localDateOn(HABIT_WINDOW_DAYS), { until: r.repeatUntil?.slice(0, 10) ?? null, limit: HABIT_WINDOW_DAYS + 1 })
        : [dueDay]
      days.forEach((day, i) => {
        const [y, mo, d] = day.split("-").map(Number)
        if (!y || !mo || !d) return
        const at = new Date(y, mo - 1, d)
        const [h, m] = (r.reminderTime || "09:00").split(":").map(Number)
        // No time set means the whole day is meant, so a morning nudge beats
        // one at midnight.
        at.setHours(Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0, 0, 0)
        if (at.getTime() <= now) return
        toSchedule.push({
          id: i === 0 ? reminderNotifId(r.id) : habitNotifId(`rem:${r.id}`, i),
          title: r.title,
          body: r.description?.trim() || "Reminder",
          schedule: { at, allowWhileIdle: true },
          actionTypeId: "TODO_REMINDER",
          extra: { kind: "reminder", id: r.id, url: "/dashboard/reminders" },
        })
      })
    }

    // ── Habit reminders ──────────────────────────────────────────────────
    // Never scheduled on the device before: the per-habit 🔔 time was only
    // ever known to the server, whose delivery job required an exact-minute
    // clock match from a once-daily run, so it effectively never fired.
    for (const habit of habits) {
      if (!habit.reminderTime) continue
      const schedule = { scheduleDays: habit.scheduleDays ?? [], timesPerWeek: habit.timesPerWeek ?? null }
      for (let day = 0; day < HABIT_WINDOW_DAYS; day++) {
        // Today is skipped once it's already done (or deliberately skipped) —
        // the point of the rolling window rather than one repeating alarm.
        if (day === 0 && (habit.completedToday || habit.skippedToday || habit.dueToday === false)) continue
        // Off-days of the schedule never ring.
        if (!isScheduledOn(schedule, localDateOn(day))) continue
        const at = localTimeOn(day, habit.reminderTime)
        if (!at || at.getTime() <= now) continue
        toSchedule.push({
          id: habitNotifId(habit.id, day),
          title: "Habit reminder",
          body: `Don't forget: ${habit.name}`,
          schedule: { at, allowWhileIdle: true },
          actionTypeId: "HABIT_REMINDER",
          extra: { kind: "habit", id: habit.id, url: "/dashboard/habits" },
        })
      }
    }

    // ── Medication doses ─────────────────────────────────────────────────
    // Previously server-push only, which made the one thing that most needs
    // an exact time the least reliably delivered thing in the app: a 21:00
    // dose depended on a ten-minute poll reaching a live app. Scheduled on
    // the device it fires at 21:00, offline, with the app closed.
    for (const med of meds) {
      if (med.active === false || med.remind === false) continue
      const times = [...(med.times ?? [])].sort().slice(0, MAX_MED_TIMES)
      if (times.length === 0) continue

      for (let day = 0; day < MED_WINDOW_DAYS; day++) {
        // daysOfWeek / startDate / endDate are interpreted by exactly the same
        // function the server cron and the medications page use, so the phone
        // can't disagree with either about which days a course runs.
        if (!activeOn({
          id: med.id, name: med.name, times, daysOfWeek: med.daysOfWeek ?? [],
          active: med.active, startDate: med.startDate, endDate: med.endDate, ...packOf(med),
        }, localDateOn(day))) continue

        times.forEach((time, i) => {
          // Doses cover times in order, so today's first `takenToday` slots are
          // already dealt with — the same rule the page and the cron apply.
          if (day === 0 && i < (med.takenToday ?? 0)) return
          const at = localTimeOn(day, time)
          if (!at || at.getTime() <= now) return
          toSchedule.push({
            id: medNotifId(med.id, day, i),
            title: "Time for your dose",
            body: med.dose ? `${med.name} (${med.dose})` : med.name,
            schedule: { at, allowWhileIdle: true },
            actionTypeId: "MED_REMINDER",
            // The dose log keys on the medication's name, same as the page.
            extra: { kind: "med", name: med.name, url: "/dashboard/medications" },
          })
        })
      }
    }

    // ── Calendar event alerts ────────────────────────────────────────────
    // Only events the app owns can alert from here; Google's and the phone's
    // have their own apps ringing for them.
    for (const e of events) {
      if (e.alertMinutes == null || e.isAllDay) continue
      const startMs = Date.parse(e.start)
      if (!Number.isFinite(startMs)) continue
      const at = new Date(startMs - e.alertMinutes * 60_000)
      if (at.getTime() <= now) continue
      const when = new Date(startMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      toSchedule.push({
        id: eventNotifId(e.eventId, e.occurrence),
        title: e.title,
        body: e.alertMinutes === 0 ? `Starting now${e.location ? ` · ${e.location}` : ""}` : `At ${when}${e.location ? ` · ${e.location}` : ""}`,
        schedule: { at, allowWhileIdle: true },
        extra: { kind: "event", id: e.eventId, url: "/dashboard/calendar" },
      })
    }

    if (nudgesEnabled()) {
      for (const n of buildNudges(nudgePrefs)) {
        toSchedule.push({
          id: n.id,
          title: n.title,
          body: n.body,
          schedule: { on: { hour: n.hour, minute: n.minute }, repeats: true, allowWhileIdle: true },
          extra: { kind: "nudge", id: n.id, url: n.url },
        })
      }
      // Today only, and only while unanswered: the set is rebuilt on every
      // foreground, so an answered intention drops out on the next sync and
      // tomorrow's morning brings its own.
      if (nudgePrefs.evening && openIntention) {
        const at = new Date()
        at.setHours(INTENTION_NUDGE_HOUR, 0, 0, 0)
        if (at.getTime() > now) {
          toSchedule.push({
            id: INTENTION_NUDGE_ID,
            title: "How did today go?",
            body: intentionQuestion(openIntention),
            schedule: { at, allowWhileIdle: true },
            extra: { kind: "nudge", id: INTENTION_NUDGE_ID, url: "/dashboard/checkin" },
          })
        }
      }
    }

    if (toSchedule.length === 0) {
      await bridge(() => scheduleChatNudges([]), null)
      return 0
    }
    const capped = toSchedule.slice(0, MAX_SCHEDULED)

    // The same list, again, as alarms that make Emergy pop out and say it —
    // when that's switched on. Separate from the notification because the
    // Capacitor plugin posts those from inside itself and offers nothing to
    // hang this off, so the head keeps its own alarms set from the same source.
    //
    // Awaited, not fired and forgotten: the settings toggle reads the count
    // straight after this returns, and a race there would have the card
    // reporting the previous sync's number as if it were this one's.
    // With chats on, nudges arrive as messages from Emergy. Reminders keep
    // their own notifications, because those carry Done and Took it.
    const asChat = await bridge(() => scheduleChatNudges(buildChatNudges(capped)), null)
    const plain = asChat === null ? capped : capped.filter(s => s.extra?.kind !== "nudge")

    await scheduleHeadPops(buildPops(plain, nudgePrefs, new Date(), asChat === null && nudgesEnabled()))
    if (plain.length === 0) return capped.length

    // A schedule call that never answers means nothing was laid down, so it
    // must not be reported as success.
    const ok = await bridge(async () => { await ln.schedule({ notifications: fromEmergy(plain) }); return true }, false)
    return ok ? capped.length : 0
  } catch {
    return 0
  }
}

/**
 * Whether Android will let us schedule *exact* alarms.
 *
 * Separate from the notification permission above, and separately grantable.
 * The app declares SCHEDULE_EXACT_ALARM rather than USE_EXACT_ALARM — the
 * latter is reserved by Play for alarm-clock and calendar apps, which this
 * isn't. On Android 13+ SCHEDULE_EXACT_ALARM starts denied, so reminders land
 * via setAndAllowWhileIdle: they still fire, but Android may batch them a few
 * minutes either side. Fine for "take your vitamins", less so for someone who
 * wants 07:30 to mean 07:30 — hence the opt-in.
 */
export async function getExactAlarmPermission(): Promise<"granted" | "denied" | "unavailable"> {
  const ln = getPlugin()
  if (!ln?.checkExactNotificationSetting) return "unavailable"
  const res = await bridge<any>(() => ln.checkExactNotificationSetting(), null)
  if (!res) return "unavailable"
  return res.exact_alarm === "granted" ? "granted" : "denied"
}

/**
 * Send the user to Android's "Alarms & reminders" screen for this app. There
 * is no in-app prompt for this one — the system settings page is the only way
 * to grant it. Returns the state after they come back.
 */
export async function requestExactAlarmPermission(): Promise<"granted" | "denied" | "unavailable"> {
  const ln = getPlugin()
  if (!ln?.changeExactNotificationSetting) return "unavailable"
  try {
    const res = await ln.changeExactNotificationSetting()
    return res?.exact_alarm === "granted" ? "granted" : "denied"
  } catch {
    return "unavailable"
  }
}

/** Current notification permission state (native only). */
export async function getNotificationPermission(): Promise<"granted" | "denied" | "prompt" | "unavailable"> {
  const ln = getPlugin()
  if (!ln) return "unavailable"
  const c = await bridge<any>(() => ln.checkPermissions(), null)
  // No answer from the bridge is not "prompt" — it means this build cannot
  // schedule anything, which is what the card needs to say.
  if (!c) return "unavailable"
  if (c.display === "granted") return "granted"
  if (c.display === "denied") return "denied"
  return "prompt"
}

// Registered once per app session; the plugin queues events that arrive while
// the app is closed and replays them once a listener exists, so registering
// early in the app's lifetime is what makes closed-app button taps count.
let actionHandlerRegistered = false

/**
 * Why notifications can't work here, when they can't.
 *
 * "Unavailable" has several very different causes that all look identical from
 * the outside — an old APK with no native plugin, a web bundle that failed to
 * ship the plugin's JS, a bridge that accepts calls and never answers — and
 * telling someone to update the app is only right for one of them. Capacitor
 * can distinguish them, so ask it rather than guess.
 */
export type NotifDiagnosis =
  | "ok"                    // the plugin answered
  | "not-native"            // a browser, not the app
  | "plugin-missing-in-app" // the installed APK has no LocalNotifications
  | "js-module-missing"     // the web build didn't ship the plugin's JS
  | "bridge-silent"         // registered, but calls go unanswered

export async function diagnoseNotifications(): Promise<{ reason: NotifDiagnosis; detail: string }> {
  if (typeof window === "undefined") return { reason: "not-native", detail: "server" }

  const Cap = Capacitor
  if (!Cap?.isNativePlatform?.()) return { reason: "not-native", detail: "web browser" }

  const platform = Cap.getPlatform?.() ?? "unknown"

  // The injected bridge carries the definitive registry of what the installed
  // APK's native side registered — synchronous, no bridge round-trip, so it
  // can neither time out nor lose a race. This is what tells an out-of-date
  // *installed* APK apart from every check done on the *published* one: the
  // notifications plugin only entered the app on 2026-08-04 (#167), the app
  // never went through Play, and a shell sideloaded before then loads today's
  // web code against last month's native side. Naming what the phone actually
  // has makes that visible from the Settings screen.
  const headers = (Cap as any).PluginHeaders as { name?: string }[] | undefined
  const native = Array.isArray(headers) ? headers.map(h => h?.name).filter(Boolean) : null
  if (native && !native.includes("LocalNotifications")) {
    return {
      reason: "plugin-missing-in-app",
      detail: `${platform}: installed APK carries [${native.join(", ") || "no plugins"}] — no LocalNotifications. Sideload the current APK.`,
    }
  }

  // The bridge's own register of what the native side actually carries.
  if (Cap.isPluginAvailable?.("LocalNotifications") === false) {
    return { reason: "plugin-missing-in-app", detail: `${platform}: native plugin not registered` }
  }

  if (!LocalNotifications) {
    return { reason: "js-module-missing", detail: `${platform}: plugin JS not in this web build` }
  }

  const perms = await bridge<any>(() => LocalNotifications.checkPermissions(), null)
  if (!perms) {
    // Silence with the plugin in the registry is a different animal from
    // silence because it was never there — say which one this is.
    const registered = native ? ` (native side carries [${native.join(", ")}])` : ""
    return { reason: "bridge-silent", detail: `${platform}: no answer from the native side${registered}` }
  }

  return { reason: "ok", detail: `${platform}: permission ${perms.display}` }
}

/**
 * Where each kind of notification belongs in the app.
 *
 * Notifications are laid down in Android's alarm store days ahead, so the ones
 * already on a phone carry whatever `extra` the version that scheduled them
 * wrote. Deriving the destination from `kind` (with `extra.url` only as an
 * override) means every notification already sitting on the device lands in
 * the right place too, not just the ones scheduled from now on.
 */
const KIND_DESTINATIONS: Record<string, string> = {
  habit: "/dashboard/habits",
  reminder: "/dashboard/reminders",
  med: "/dashboard/medications",
  event: "/dashboard/calendar",
}

// The daily nudges repeat forever from a single scheduling, so copies laid
// down by an older build are still on the phone carrying no extra at all.
// Their ids are fixed, which is enough to route them until they are replaced.
const NUDGE_DESTINATIONS: Record<number, string> = {
  910001: "/dashboard/checkin",
  910004: "/dashboard/checkin",
  910002: "/dashboard/intake",
  910003: "/dashboard/habits",
}

function destinationFor(extra: Record<string, unknown> | undefined, notificationId?: unknown): string | null {
  const raw = typeof extra?.url === "string" && extra.url
    ? extra.url
    : KIND_DESTINATIONS[String(extra?.kind ?? "")]
      ?? NUDGE_DESTINATIONS[Number(notificationId)]
  // Same-origin app paths only. A notification's payload must never be able to
  // send the shell's WebView off to another site.
  if (typeof raw !== "string") return null
  if (!raw.startsWith("/") || raw.startsWith("//")) return null
  return raw
}

/**
 * Handle notification taps: the action buttons complete the habit, log the
 * dose, tick off the to-do or snooze half an hour without opening the app —
 * and a plain body tap opens the page the notification is actually about.
 *
 * That last part used to be missing. Tapping "time for your 21:00 dose" landed
 * on whatever page the WebView happened to have open, leaving the user to
 * navigate to the thing they had just been reminded of.
 */
export async function registerNotificationActionHandler(): Promise<void> {
  if (actionHandlerRegistered) return
  const ln = getPlugin()
  if (!ln) return
  actionHandlerRegistered = true

  try {
    await ln.addListener("localNotificationActionPerformed", async (event: any) => {
      try {
        const actionId: string = event?.actionId ?? ""
        const notif = event?.notification
        const extra = notif?.extra ?? {}

        // Body tap (Capacitor reports "tap"; older builds have sent "").
        if (actionId === "tap" || actionId === "") {
          const dest = destinationFor(extra, notif?.id)
          if (dest && typeof window !== "undefined" && window.location.pathname !== dest) {
            window.location.assign(dest)
          }
          return
        }

        if (actionId === "snooze") {
          await ln.schedule({
            notifications: fromEmergy([{
              id: SNOOZE_ID_BASE + Math.floor(Math.random() * SNOOZE_ID_SPAN),
              title: notif?.title ?? "Reminder",
              body: notif?.body ?? "",
              schedule: { at: new Date(Date.now() + SNOOZE_MINUTES * 60_000), allowWhileIdle: true },
              actionTypeId: notif?.actionTypeId,
              extra,
            }]),
          })
          return
        }

        let action: NotificationAction | null = null
        let label = ""
        if (actionId === "done" && extra.kind === "habit" && extra.id) {
          // The phone's date, not the server's — same rule as the habits page.
          action = { url: `/api/habits/${extra.id}/complete`, method: "POST", body: JSON.stringify({ date: localDateOn(0) }) }
          label = String(notif?.body ?? "").replace(/^Don't forget:\s*/, "")
        } else if (actionId === "done" && extra.kind === "reminder" && extra.id) {
          action = { url: `/api/reminders/${extra.id}`, method: "PATCH", body: JSON.stringify({ isCompleted: true }) }
          label = String(notif?.title ?? "")
        } else if (actionId === "taken" && extra.kind === "med" && extra.name) {
          // The moment of the tap, so a replay hours later still files the
          // dose at the time it was taken.
          action = { url: "/api/medications", method: "POST", body: JSON.stringify({ name: extra.name, takenAt: new Date().toISOString() }) }
          label = String(extra.name)
        } else {
          return
        }

        const res = await sendAction(action)
        if (!res?.ok) {
          const what = label.trim() || "That"
          // A refusal no retry changes (the habit was deleted since) is not
          // queued, and the notice must not promise that it will go through.
          const retryable = !refusedForGood(res)
          if (retryable) {
            const all = readOutbox()
            all.push({ ...action, label: what, at: Date.now() })
            writeOutbox(all)
          }
          await ln.schedule({
            notifications: fromEmergy([{
              id: SNOOZE_ID_BASE + Math.floor(Math.random() * SNOOZE_ID_SPAN),
              title: retryable ? "Couldn't log that yet" : "Couldn't log that",
              body: retryable
                ? `${what} isn't saved — it goes through next time the app can reach the server.`
                : `${what} isn't saved — open the app to log it.`,
              schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true },
              extra: { kind: "notice", url: KIND_DESTINATIONS[String(extra.kind)] },
            }]),
          }).catch(() => {})
          return
        }

        // The completion just logged makes some of today's still-pending
        // copies stale (a later dose slot, tomorrow's habit window) — rebuild.
        await resyncNotifications()
      } catch {
        // A failed action tap must never take the app down with it.
      }
    })
  } catch {
    actionHandlerRegistered = false
  }
}

/**
 * What is actually laid down on this phone right now. This is the ground truth
 * the Settings card shows: `syncNotifications` swallows every failure and
 * returns 0, so without this the difference between "everything scheduled" and
 * "nothing will ever fire" was invisible — the exact shape of the "no
 * notifications, no idea why" bug report.
 */
export interface ScheduledStatus {
  /** False when not in the native app, or the plugin is missing from this APK. */
  available: boolean
  pending: number
  /** Soonest one-shot, ISO. Null when only repeating nudges are scheduled. */
  nextAt: string | null
}

export async function getScheduledStatus(): Promise<ScheduledStatus> {
  const ln = getPlugin()
  if (!ln) return { available: false, pending: 0, nextAt: null }
  try {
    const res = await bridge<any>(() => ln.getPending(), null)
    if (!res) return { available: false, pending: 0, nextAt: null }
    const list: any[] = res.notifications ?? []
    let next: number | null = null
    for (const n of list) {
      const at = n?.schedule?.at ? new Date(n.schedule.at).getTime() : NaN
      if (Number.isFinite(at) && (next === null || at < next)) next = at
    }
    const chats = (await bridge(() => chatBubbleStatus(), null))?.scheduled ?? 0
    return { available: true, pending: list.length + chats, nextAt: next !== null ? new Date(next).toISOString() : null }
  } catch {
    return { available: false, pending: 0, nextAt: null }
  }
}

/**
 * Fire a test local notification a few seconds out so the user can confirm
 * notifications actually arrive on this phone. Returns what happened:
 *  - "scheduled": on its way (check in ~3s)
 *  - "denied": permission not granted
 *  - "unavailable": the plugin didn't load or the schedule call failed —
 *    `detail` carries the real reason, because "unavailable" alone has already
 *    proven itself a diagnostic dead end.
 *
 * `onStep` narrates each stage as it starts, because a test that says only
 * "Sending…" while it waits for an OS permission dialog is indistinguishable
 * from one that hung — which is precisely how a revoked permission spent an
 * evening masquerading as a broken bridge. The dialog wait gets a full
 * minute, not a race against a 6-second watchdog: a human is answering it.
 */
export async function scheduleTestNotification(
  onStep?: (step: string) => void,
): Promise<{ status: "scheduled" | "denied" | "unavailable"; detail?: string }> {
  onStep?.("loading plugin…")
  const ln = getPlugin()
  if (!ln) return { status: "unavailable", detail: `plugin didn't load — ${getLastPluginFailure()}` }
  onStep?.("checking permission…")
  const check = await bridge<any>(() => ln.checkPermissions(), null)
  if (!check) return { status: "unavailable", detail: "checkPermissions(): no answer from the native side" }
  if (check.display !== "granted") {
    // Deliberately not requesting it here. Granting is the Enable button's
    // job, and it waits a full minute for the dialog; a test that did the
    // same would outlive the card's own watchdog and report a failure while
    // the user was still reading Android's prompt.
    return {
      status: "denied",
      detail: `Android reports permission "${check.display}". Use Enable above, or grant it in Settings → Apps → Emergenthealth → Notifications.`,
    }
  }
  onStep?.("scheduling…")
  try {
    await withTimeout(
      ln.schedule({
        notifications: fromEmergy([{
          id: 999_001,
          title: "Test notification",
          body: "Nice — notifications work on this phone!",
          schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
          extra: { kind: "test", url: "/dashboard/settings" },
        }]),
      }),
      6000,
      "timeout",
    ).then(r => { if (r === "timeout") throw new Error(`schedule(): no answer after 6000ms`) })
    return { status: "scheduled" }
  } catch (err) {
    return { status: "unavailable", detail: err instanceof Error ? err.message : String(err) }
  }
}

// ── Self-test ───────────────────────────────────────────────────────────────
// A phone showed `ok · permission granted` rendered inside the red box that
// only exists because the same call answered nothing moments earlier: the
// bridge on that device is nondeterministic, and any summary that averages
// nondeterminism into one word will keep contradicting itself. This makes no
// summary. It runs each raw call, times it, repeats the one that flakes, and
// reports what actually came back — including the real exception text the
// production code swallows.

export interface SelfTestStep {
  step: string
  ok: boolean
  ms: number
  detail: string
}

async function timedStep<T>(
  label: string,
  call: () => Promise<T>,
  describe: (v: T) => string,
): Promise<SelfTestStep> {
  const t0 = Date.now()
  try {
    const r = await withTimeout<{ v: T } | "timeout">(call().then(v => ({ v })), BRIDGE_TIMEOUT_MS, "timeout")
    if (r === "timeout") {
      return { step: label, ok: false, ms: Date.now() - t0, detail: `no answer after ${BRIDGE_TIMEOUT_MS}ms` }
    }
    return { step: label, ok: true, ms: Date.now() - t0, detail: describe(r.v) }
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    return { step: label, ok: false, ms: Date.now() - t0, detail: msg }
  }
}

export async function runNotificationSelfTest(): Promise<SelfTestStep[]> {
  const steps: SelfTestStep[] = []
  const t0 = Date.now()
  try {
    // Timers first: every timeout below assumes setTimeout fires roughly on
    // schedule, and Samsung's power saving mode throttles a WebView's timer
    // queue to a crawl — which reads as "everything hangs forever" while taps
    // still respond. The probe races a 1s setTimeout against the untrottled
    // MessageChannel clock, so it reports the freeze instead of joining it —
    // its first version awaited the setTimeout directly and hung with
    // everything else, a probe made of the thing it was probing.
    const tTimer = Date.now()
    const timerFired = await Promise.race([
      new Promise<boolean>(r => setTimeout(() => r(true), 1000)),
      deadline(4000).then(() => false),
    ])
    const timerMs = Date.now() - tTimer
    steps.push({
      step: "timers",
      ok: timerFired && timerMs < 3000,
      ms: timerMs,
      detail: timerFired
        ? `1s setTimeout fired after ${timerMs}ms${timerMs < 3000 ? "" : " — badly delayed, power saving is throttling this WebView"}`
        : "1s setTimeout hadn't fired after 4s — power saving mode is freezing this WebView's timers. Charge the phone and turn off battery saver.",
    })

    const Cap = Capacitor
    const native = Cap?.isNativePlatform?.() === true
    const rawHeaders = (Cap as any)?.PluginHeaders
    const headers = Array.isArray(rawHeaders)
      ? rawHeaders.map((h: any) => h?.name).filter(Boolean)
      : null
    // System WebView versions carry their own bridge bugs, so name it.
    const webview = /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "unknown"
    steps.push({
      step: "bridge",
      ok: native,
      ms: Date.now() - t0,
      detail: native
        ? `${Cap.getPlatform?.() ?? "?"}, WebView ${webview}, native side carries [${headers?.join(", ") ?? "unknown"}]`
        : "not running in the native app",
    })
    if (!native) return steps

    const t1 = Date.now()
    let ln: any = null
    try {
      ln = LocalNotifications ?? null
      steps.push({
        step: "plugin JS",
        ok: !!ln,
        ms: Date.now() - t1,
        detail: ln ? "bundled with the page — no chunk fetch" : "no LocalNotifications export",
      })
    } catch (err) {
      steps.push({ step: "plugin JS", ok: false, ms: Date.now() - t1, detail: err instanceof Error ? err.message : String(err) })
    }
    if (!ln) return steps

    // The production wrapper everything else routes through. The raw calls
    // above all passing while this fails is precisely the observed outage —
    // this line is the difference between "the phone is broken" and "one
    // function in this web app is broken".
    const t2 = Date.now()
    const viaWrapper = getPlugin()
    steps.push({
      step: "getPlugin (app path)",
      ok: !!viaWrapper,
      ms: Date.now() - t2,
      detail: viaWrapper ? "plugin resolved" : getLastPluginFailure(),
    })

    // Three times over, sequentially: one dropped call renders as a missing
    // feature, and only repetition tells flaky from absent.
    for (let i = 1; i <= 3; i++) {
      steps.push(await timedStep(`checkPermissions #${i}`, () => ln.checkPermissions(), (v: any) => `display ${v?.display}`))
    }

    steps.push(await timedStep("getPending", () => ln.getPending(), (v: any) => `${v?.notifications?.length ?? 0} queued`))

    steps.push(await timedStep(
      "schedule probe",
      () => ln.schedule({
        notifications: fromEmergy([{
          id: 999_002,
          title: "Diagnostic probe",
          body: "If you can read this in your tray, scheduling works.",
          schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
        }]),
      }),
      () => "accepted — should appear in ~5s",
    ))

    steps.push(await timedStep(
      "exact alarms",
      () => (ln.checkExactNotificationSetting ? ln.checkExactNotificationSetting() : Promise.resolve(null)),
      (v: any) => (v ? `exact_alarm ${v.exact_alarm}` : "not supported by this plugin version"),
    ))
  } catch (err) {
    steps.push({
      step: "self-test",
      ok: false,
      ms: Date.now() - t0,
      detail: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    })
  }
  return steps
}

/** The parsed body, or null when the request failed — never a stand-in for it. */
async function json<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/**
 * Fetch everything schedulable and (re)schedule from scratch.
 *
 * Null when any of it failed to load, and then nothing on the phone is
 * touched. The rebuild cancels every pending alarm first, so a failed fetch
 * read as an empty list used to wipe tonight's doses and the week's habit
 * reminders whenever the app was opened without signal or with an expired
 * session — and still told the server the phone had them covered.
 */
export async function resyncNotifications(): Promise<number | null> {
  if (!getPlugin()) return 0
  try {
    const eventsTo = new Date(Date.now() + HABIT_WINDOW_DAYS * 86_400_000).toISOString()
    const [reminders, habits, medPayload, events, morning, noon, evening, checkin] = await Promise.all([
      json<Reminder[]>("/api/reminders"),
      json<HabitReminder[]>("/api/habits"),
      json<{ items?: MedReminder[] }>("/api/med-schedule"),
      json<EventAlert[]>(`/api/events?to=${encodeURIComponent(eventsTo)}`),
      json<{ hour?: number }>("/api/preferences/reminder-time"),
      json<{ enabled?: boolean }>("/api/preferences/noon-reminder"),
      json<{ enabled?: boolean }>("/api/preferences/evening-reminder"),
      json<{ checkin?: { intention?: string | null; intentionOutcome?: string | null } | null }>("/api/morning-checkin"),
    ])
    // The prefs count as much as the lists: falling back to the defaults
    // switches back on a nudge the user turned off. The check-in only adds
    // tonight's one-shot, so the rebuild goes ahead without it.
    if (!reminders || !habits || !medPayload || !events || !morning || !noon || !evening) {
      // Switching the daily nudges off is decided on the phone and needs
      // nothing from the server, so it takes effect even when the rest can't
      // be rebuilt; the settings switch otherwise said off while they rang.
      if (!nudgesEnabled()) {
        const ln = getPlugin()
        const ids = [...buildNudges({ morningHour: 0, noon: true, evening: true }).map(n => n.id), INTENTION_NUDGE_ID]
        await bridge<unknown>(() => ln.cancel({ notifications: ids.map(id => ({ id })) }), null)
        await bridge(() => scheduleChatNudges([]), null)
      }
      return null
    }
    const openIntention = checkin?.checkin?.intention?.trim() && !checkin.checkin.intentionOutcome
      ? checkin.checkin.intention.trim()
      : null

    const count = await syncNotifications(
      Array.isArray(reminders) ? reminders : [],
      Array.isArray(habits) ? habits : [],
      Array.isArray(medPayload.items) ? medPayload.items : [],
      {
        morningHour: typeof morning.hour === "number" ? morning.hour : DEFAULT_NUDGE_PREFS.morningHour,
        noon: noon.enabled !== false,
        evening: evening.enabled !== false,
      },
      Array.isArray(events) ? events : [],
      openIntention,
    )

    // Tell the server the phone has these laid down locally, so its own
    // habit-reminder push stands down rather than buzzing a second time for
    // the same thing. The timestamp expires on the server side, so if the app
    // stops being opened the push quietly takes over again as the backstop.
    if (count > 0) {
      fetch("/api/preferences/local-notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ windowDays: HABIT_WINDOW_DAYS }),
      }).catch(() => {})
    }

    return count
  } catch {
    return null
  }
}

// Notification button taps that could not reach the server. The tap happens
// with the app shut, often with no signal, and the notification is gone the
// moment it is pressed — so a failed "✓ Took it" left no dose, no retry and
// no word, and tomorrow's page showed a dose missed that was taken.
const OUTBOX_KEY = "notif_action_outbox"
const OUTBOX_MAX = 50
// /api/medications refuses a takenAt more than a week back, so an older
// replay could only be refused.
const OUTBOX_MAX_AGE_MS = 6 * 86_400_000

type NotificationAction = { url: string; method: string; body: string }
type QueuedAction = NotificationAction & { label: string; at: number }

function readOutbox(): QueuedAction[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]")
    return Array.isArray(raw)
      ? raw.filter(e => e && typeof e.url === "string" && typeof e.method === "string" && typeof e.at === "number")
      : []
  } catch {
    return []
  }
}

function writeOutbox(list: QueuedAction[]): void {
  try {
    const kept = list.filter(e => Date.now() - e.at < OUTBOX_MAX_AGE_MS).slice(-OUTBOX_MAX)
    if (kept.length > 0) localStorage.setItem(OUTBOX_KEY, JSON.stringify(kept))
    else localStorage.removeItem(OUTBOX_KEY)
  } catch { /* storage unavailable — nothing more can be kept */ }
}

function sendAction(a: NotificationAction): Promise<Response | null> {
  return fetch(a.url, { method: a.method, headers: { "Content-Type": "application/json" }, body: a.body })
    .catch(() => null)
}

/** A 4xx that time cannot fix; an expired session, a timeout or a rate limit can be. */
function refusedForGood(res: Response | null): boolean {
  return res != null && res.status >= 400 && res.status < 500 && ![401, 408, 429].includes(res.status)
}

let drainingOutbox = false

/**
 * Replay the button taps that failed, then rebuild the alarms if any landed.
 * Kept: anything that failed for a reason time can fix (offline, a server
 * error, an expired session). Dropped: a refusal no retry changes, such as a
 * habit deleted since.
 */
export async function drainActionOutbox(): Promise<void> {
  if (drainingOutbox) return
  const queued = readOutbox()
  if (queued.length === 0) return
  drainingOutbox = true
  try {
    const keep: QueuedAction[] = []
    let landed = false
    for (const a of queued) {
      const res = await sendAction(a)
      if (res?.ok) { landed = true; continue }
      if (!refusedForGood(res)) keep.push(a)
    }
    const addedMeanwhile = readOutbox().filter(e => !queued.some(q => q.at === e.at && q.url === e.url && q.body === e.body))
    writeOutbox([...keep, ...addedMeanwhile])
    if (landed) await resyncNotifications()
  } finally {
    drainingOutbox = false
  }
}
