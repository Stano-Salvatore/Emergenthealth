// "At Kaviareň Vták? Log Vták 1, Vták 2, or nothing?"
//
// When a stay at a saved place passes the usual 20-minute check and the place
// has orders, Emergy asks which order to log. Nothing is logged until the
// user taps an answer. One question per visit; no question when a drink was
// already logged during the visit.

import { prisma } from "@/lib/prisma"
import { listOrders, logOrder, deleteIntakeIds, describeItems, type PlaceOrderView } from "@/lib/place-orders"
import { sayAsEmergy } from "@/lib/emergy-say"
import { configurePush, loadSubscriptionsByUser, sendToUser } from "@/lib/push"

/** Only visits that ended this recently get a question — never old back-filled history. */
const RECENT_VISIT_MS = 6 * 3600_000
/** A drink logged from a bit before arrival until a bit after leaving counts as "already logged". */
const DRINK_PAD_BEFORE_MS = 15 * 60_000
const DRINK_PAD_AFTER_MS = 45 * 60_000
/** An unanswered question stops showing after this long. */
const PROMPT_TTL_MS = 12 * 3600_000

export function promptQuestion(placeName: string, orders: PlaceOrderView[]): string {
  const names = orders.map(o => o.name)
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
  return `At ${placeName}? Log ${list}, or nothing?`
}

async function drinkLoggedDuring(userId: string, start: Date, end: Date): Promise<boolean> {
  const n = await prisma.intakeLog.count({
    where: {
      userId,
      loggedAt: { gte: new Date(start.getTime() - DRINK_PAD_BEFORE_MS), lte: new Date(end.getTime() + DRINK_PAD_AFTER_MS) },
    },
  })
  return n > 0
}

async function notify(userId: string, text: string): Promise<void> {
  if (!configurePush()) return
  const delivery = (await loadSubscriptionsByUser([userId])).get(userId)
  await sendToUser(delivery, { title: "Emergy", body: text, url: "/dashboard", tag: "place-order" }).catch(() => false)
}

/**
 * Looks at recent visits to places that have orders and asks about the ones
 * not asked about yet. Safe to call often: a visit gets at most one question.
 */
export async function checkPlaceOrderPrompts(userId: string, now: Date = new Date()): Promise<number> {
  const orders = await listOrders(userId)
  if (orders.length === 0) return 0
  const placeIds = [...new Set(orders.map(o => o.placeId))]

  const visits = await prisma.checkIn.findMany({
    where: {
      userId,
      isAuto: true,
      savedPlaceId: { in: placeIds },
      checkedAt: { gte: new Date(now.getTime() - 24 * 3600_000) },
    },
    orderBy: { checkedAt: "asc" },
  })

  let asked = 0
  for (const v of visits) {
    const minutes = Number(v.note?.match(/Auto-detected · (\d+) min/)?.[1] ?? 0)
    if (minutes < 20) continue
    // The check-in sits at the middle of the stay.
    const half = (minutes * 60_000) / 2
    const start = new Date(v.checkedAt.getTime() - half)
    const end = new Date(v.checkedAt.getTime() + half)
    if (now.getTime() - end.getTime() > RECENT_VISIT_MS) continue

    const already = await prisma.placeOrderPrompt.findUnique({ where: { checkInId: v.id } })
    if (already) continue

    const placeOrders = orders.filter(o => o.placeId === v.savedPlaceId)
    const skip = await drinkLoggedDuring(userId, start, end)
    const created = await prisma.placeOrderPrompt.create({
      data: {
        userId,
        placeId: v.savedPlaceId!,
        checkInId: v.id,
        visitStart: start,
        visitEnd: end,
        status: skip ? "skipped" : "pending",
      },
    }).catch(() => null) // unique checkInId: a parallel run already asked
    if (!created || skip) continue

    const place = await prisma.savedPlace.findUnique({ where: { id: v.savedPlaceId! }, select: { name: true } })
    const text = promptQuestion(place?.name ?? v.place, placeOrders)
    await sayAsEmergy(userId, `${text} You can answer here, or tap it on the Today page.`).catch(() => null)
    await notify(userId, text)
    asked++
  }
  return asked
}

export interface PendingPrompt {
  id: string
  placeName: string
  question: string
  visitStart: string
  orders: { id: string; name: string; summary: string }[]
}

export async function pendingPrompts(userId: string, now: Date = new Date()): Promise<PendingPrompt[]> {
  const rows = await prisma.placeOrderPrompt.findMany({
    where: { userId, status: "pending", createdAt: { gte: new Date(now.getTime() - PROMPT_TTL_MS) } },
    orderBy: { createdAt: "desc" },
  })
  const out: PendingPrompt[] = []
  for (const r of rows) {
    const place = await prisma.savedPlace.findUnique({ where: { id: r.placeId }, select: { name: true } })
    if (!place) continue
    const orders = await listOrders(userId, r.placeId)
    if (orders.length === 0) continue
    out.push({
      id: r.id,
      placeName: place.name,
      question: promptQuestion(place.name, orders),
      visitStart: r.visitStart.toISOString(),
      orders: orders.map(o => ({ id: o.id, name: o.name, summary: describeItems(o.items) })),
    })
  }
  return out
}

/** Answers a question: logs the chosen order at the visit's start, or dismisses it. */
export async function answerPrompt(
  userId: string,
  promptId: string,
  orderId: string | null,
): Promise<{ ok: true; message: string; intakeIds: string[] } | { ok: false; error: string }> {
  const p = await prisma.placeOrderPrompt.findUnique({ where: { id: promptId } })
  if (!p || p.userId !== userId) return { ok: false, error: "Not found" }
  if (p.status !== "pending") return { ok: false, error: "Already answered" }

  if (!orderId) {
    await prisma.placeOrderPrompt.update({ where: { id: p.id }, data: { status: "dismissed", resolvedAt: new Date() } })
    return { ok: true, message: "Okay, nothing logged.", intakeIds: [] }
  }
  const order = (await listOrders(userId, p.placeId)).find(o => o.id === orderId)
  if (!order) return { ok: false, error: "That order no longer exists" }
  const place = await prisma.savedPlace.findUnique({ where: { id: p.placeId }, select: { name: true } })
  const { ids } = await logOrder(userId, place?.name ?? "", order, p.visitStart)
  await prisma.placeOrderPrompt.update({
    where: { id: p.id },
    data: { status: "logged", orderId: order.id, intakeIds: JSON.stringify(ids), resolvedAt: new Date() },
  })
  return { ok: true, message: `Logged ${order.name}: ${describeItems(order.items)}`, intakeIds: ids }
}

/** Takes back what answering a question logged. */
export async function undoPrompt(userId: string, promptId: string): Promise<{ ok: boolean; message: string }> {
  const p = await prisma.placeOrderPrompt.findUnique({ where: { id: promptId } })
  if (!p || p.userId !== userId) return { ok: false, message: "Not found" }
  if (p.status !== "logged") return { ok: false, message: "Nothing to undo" }
  let ids: string[] = []
  try { ids = JSON.parse(p.intakeIds ?? "[]") } catch { ids = [] }
  const n = await deleteIntakeIds(userId, ids)
  await prisma.placeOrderPrompt.update({ where: { id: p.id }, data: { status: "dismissed", intakeIds: null } })
  return { ok: true, message: `Undone — removed ${n} drink${n === 1 ? "" : "s"}.` }
}
