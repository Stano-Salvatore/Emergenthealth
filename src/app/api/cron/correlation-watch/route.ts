import { NextRequest, NextResponse } from "next/server"
import { requireCronSecret } from "@/lib/cron-auth"
import { Resend } from "resend"
import { prisma } from "@/lib/prisma"
import { configurePush, loadSubscriptionsByUser, sendToUser, type Delivery } from "@/lib/push"
import { sayAsEmergy } from "@/lib/emergy-say"
import { computeCorrelations, ENGINE_VERSION } from "@/lib/correlations"
import { EMAIL_FROM, logMailFailure, sendMail } from "@/lib/email"
import { rankAndMergePatterns } from "@/lib/pattern-ranking"
import { graduatedNow, watchBodies, watchStateFor, type Change, type WatchEntry } from "@/lib/watch-message"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300 // runs 90-day and 1-year windows for active users

const WINDOW_DAYS = 90
const YEAR_WINDOW_DAYS = 365
const BIG_CHANGE = 10
const ACTIVE_DAYS = 14
const GRADUATION_LIMIT = 3

type WatchState = Record<string, WatchEntry>

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string
  ))
}

function buildEmail(name: string | null, changes: Change[], appUrl: string): string {
  const rows = changes
    .map(c => `<li style="margin-bottom:10px"><strong>${cap(c.reason)}</strong> — ${escapeHtml(c.finding)}</li>`)
    .join("")
  return `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;color:#0f0f1a">
    <h2 style="font-size:18px;margin:0 0 4px">Your patterns moved</h2>
    <p style="color:#555;font-size:14px;margin:0 0 16px">Hi ${escapeHtml(name ?? "there")}, here's what moved since the last check:</p>
    <ul style="padding-left:18px;font-size:14px;color:#333;line-height:1.5">${rows}</ul>
    <p style="margin-top:20px"><a href="${appUrl}/dashboard/insights" style="display:inline-block;background:#6366f1;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px">View on your dashboard →</a></p>
    <p style="color:#999;font-size:11px;margin-top:24px">You starred these patterns to watch, or one of them became solid. Un-star them on the Insights page to stop.</p>
  </div>`
}

async function findActiveUserIds(since: Date): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ userId: string }[]>`
    SELECT DISTINCT "userId" FROM (
      SELECT "userId" FROM "HealthLog" WHERE "date" >= ${since}
      UNION
      SELECT "userId" FROM "IntakeLog" WHERE "loggedAt" >= ${since}
      UNION
      SELECT "userId" FROM "FoodLog" WHERE "loggedAt" >= ${since}
      UNION
      SELECT "userId" FROM "CheckIn" WHERE "date" >= ${since}
      UNION
      SELECT "userId" FROM "SymptomLog" WHERE "loggedAt" >= ${since}
      UNION
      SELECT "userId" FROM "Session" WHERE "expires" >= ${since}
    ) active
  `.catch(async () => {
    // Fallback if any table name differs: HealthLog + IntakeLog cover active users.
    const [hl, il] = await Promise.all([
      prisma.healthLog.findMany({ where: { date: { gte: since } }, select: { userId: true }, distinct: ["userId"] }).catch(() => []),
      prisma.intakeLog.findMany({ where: { loggedAt: { gte: since } }, select: { userId: true }, distinct: ["userId"] }).catch(() => []),
    ])
    return [...hl, ...il]
  })
  return rows.map(r => r.userId)
}

export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req)
  if (denied) return denied

  const since = new Date(Date.now() - ACTIVE_DAYS * 86_400_000)

  const [prefs, activeIds] = await Promise.all([
    prisma.$queryRaw<{ userId: string; key: string; value: string }[]>`
      SELECT "userId", "key", "value" FROM "UserPreference"
      WHERE "key" IN ('insights_pinned', 'insights_watch_state')
    `.catch(() => [] as { userId: string; key: string; value: string }[]),
    findActiveUserIds(since),
  ])

  const pinnedByUser = new Map<string, string[]>()
  const stateByUser = new Map<string, WatchState>()
  for (const p of prefs) {
    try {
      if (p.key === "insights_pinned") pinnedByUser.set(p.userId, JSON.parse(p.value))
      else if (p.key === "insights_watch_state") stateByUser.set(p.userId, JSON.parse(p.value))
    } catch { /* skip malformed */ }
  }

  const pushReady = configurePush()
  const subsByUser = pushReady ? await loadSubscriptionsByUser() : new Map<string, Delivery>()

  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null
  const appUrl = (process.env.NEXTAUTH_URL ?? process.env.APP_URL ?? "https://emergenthealth.vercel.app").replace(/\/$/, "")

  // Run for ALL users active in the last 14 days, plus anyone with pinned
  // patterns, push subscriptions, or prior watch state.
  const userIds = Array.from(new Set([
    ...activeIds,
    ...pinnedByUser.keys(),
    ...subsByUser.keys(),
    ...stateByUser.keys(),
  ]))
  if (userIds.length === 0) {
    return NextResponse.json({ ok: true, checked: 0, pushed: 0, emailed: 0 })
  }

  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, email: true, name: true },
  })
  const userById = new Map(users.map(u => [u.id, u]))

  let checked = 0, pushed = 0, emailed = 0

  for (const userId of userIds) {
    const pinned = pinnedByUser.get(userId) ?? []
    const prevState = stateByUser.get(userId) ?? {}

    let overallRun: Awaited<ReturnType<typeof computeCorrelations>>
    let yearRun: Awaited<ReturnType<typeof computeCorrelations>> | null = null
    try {
      overallRun = await computeCorrelations(userId, WINDOW_DAYS)
      yearRun = await computeCorrelations(userId, YEAR_WINDOW_DAYS).catch(() => null)
    } catch (err) {
      console.error("[correlation-watch] computeCorrelations failed for user", userId, err)
      continue
    }

    const now = Date.now()
    const overallEnvelope = JSON.stringify({
      at: now,
      v: ENGINE_VERSION,
      payload: { insights: overallRun.insights, dataRange: { days: overallRun.totalDays } },
    })
    await prisma.userPreference.upsert({
      where: { userId_key: { userId, key: "insights_cache:overall" } },
      create: { userId, key: "insights_cache:overall", value: overallEnvelope },
      update: { value: overallEnvelope },
    }).catch(() => null)

    if (yearRun) {
      const yearEnvelope = JSON.stringify({
        at: now,
        v: ENGINE_VERSION,
        payload: { insights: yearRun.insights, dataRange: { days: yearRun.totalDays } },
      })
      await prisma.userPreference.upsert({
        where: { userId_key: { userId, key: "insights_cache:year" } },
        create: { userId, key: "insights_cache:year", value: yearEnvelope },
        update: { value: yearEnvelope },
      }).catch(() => null)
    }

    checked++
    const insights = overallRun.insights
    const byId = new Map(insights.map(i => [i.id, i]))
    const yearById = new Map((yearRun?.insights ?? []).map(i => [i.id, i]))
    const nextState: WatchState = { ...prevState }

    const changes: Change[] = []

    // Newly Solid patterns, ranked trust-first and merged by cause so alerts
    // never spam duplicate cards for the same behaviour.
    const mergedOverall = rankAndMergePatterns(insights)
    const graduated = mergedOverall
      .filter(ins => graduatedNow(ins, prevState[ins.id]))
      .slice(0, GRADUATION_LIMIT)
    for (const ins of graduated) {
      changes.push({ finding: ins.finding, reason: "is now a solid pattern" })
    }
    for (const ins of insights) {
      nextState[ins.id] = watchStateFor(ins, prevState[ins.id])
    }

    for (const id of pinned) {
      const ins = byId.get(id) ?? yearById.get(id)
      if (!ins) continue
      const prev = prevState[id]
      const cur = watchStateFor(ins, prev)
      nextState[id] = cur

      if (!prev) continue
      if (graduated.some(g => g.id === id || g.mergedIds?.includes(id))) continue

      const flipped = Math.sign(prev.delta) !== Math.sign(cur.delta) && Math.abs(cur.delta) >= 5
      const nowConfident = !prev.confident && cur.confident
      const bigChange = Math.abs(cur.delta - prev.delta) >= BIG_CHANGE
      let reason: string | null = null
      if (flipped) reason = "flipped direction"
      else if (nowConfident) reason = "has enough days to judge now"
      else if (bigChange) reason = cur.delta > prev.delta ? "strengthened" : "weakened"
      if (reason) changes.push({ finding: ins.finding, reason })
    }

    if (changes.length > 0) {
      await prisma.userPreference.upsert({
        where: { userId_key: { userId, key: "insights_watch:last_changes" } },
        create: { userId, key: "insights_watch:last_changes", value: JSON.stringify({ at: Date.now(), changes }) },
        update: { value: JSON.stringify({ at: Date.now(), changes }) },
      }).catch(() => null)
    }

    const stateJson = JSON.stringify(nextState)
    await prisma.$executeRaw`
      INSERT INTO "UserPreference" ("userId","key","value") VALUES (${userId},'insights_watch_state',${stateJson})
      ON CONFLICT ("userId","key") DO UPDATE SET "value"=${stateJson}
    `.catch(() => {})

    if (changes.length === 0) continue

    const { push: body, chat: chatBody } = watchBodies(changes)

    const userSubs = subsByUser.get(userId)
    if (userSubs && await sendToUser(userSubs, {
      title: "Pattern update",
      body,
      url: "/dashboard/insights",
      tag: "correlation-watch",
      requireInteraction: false,
    })) {
      pushed++
      await sayAsEmergy(userId, chatBody, { link: "/dashboard/insights" }).catch(() => null)
    }

    const u = userById.get(userId)
    if (resend && u?.email) {
      try {
        await sendMail(resend, {
          from: EMAIL_FROM,
          to: u.email,
          subject: `${changes.length} pattern${changes.length === 1 ? "" : "s"} changed`,
          html: buildEmail(u.name, changes, appUrl),
        })
        emailed++
      } catch (error) {
        logMailFailure("pattern-change alert", u.email, error)
      }
    }
  }

  return NextResponse.json({ ok: true, checked, pushed, emailed, users: userIds.length })
}
