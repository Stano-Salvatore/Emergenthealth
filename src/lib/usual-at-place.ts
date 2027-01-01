// The widget Usual button and the place banner log a named order of the place
// the phone is at now. They used to read the old single "usual" field, which
// only Detská Misia still had, so Usual always logged that espresso.
//
// Rules:
//   - The place is the saved place around the latest phone location, and only
//     if that point is recent. No recent point, or no saved place there: no match.
//   - One named order at that place: log it.
//   - Several: do not guess. The app asks which one.
//   - None: log nothing.
// Only points the phone app itself uploaded (source "app") are used.

import { prisma } from "@/lib/prisma"
import { distanceM } from "@/lib/places"
import { describeItems, listOrders, logOrder, type PlaceOrderView } from "@/lib/place-orders"

/** A phone point older than this is not "where the phone is now". */
export const PLACE_FIX_MAX_AGE_MS = 45 * 60_000

export type UsualDecision =
  | { kind: "no-place" }
  | { kind: "no-orders"; placeId: string; placeName: string }
  | { kind: "one"; placeId: string; placeName: string; order: PlaceOrderView }
  | { kind: "choose"; placeId: string; placeName: string; orders: PlaceOrderView[] }

export async function placeNow(userId: string, now = new Date()): Promise<{ id: string; name: string } | null> {
  const point = await prisma.locationPoint.findFirst({
    where: { userId, source: "app", trackedAt: { gte: new Date(now.getTime() - PLACE_FIX_MAX_AGE_MS) } },
    orderBy: { trackedAt: "desc" },
    select: { lat: true, lng: true },
  })
  if (!point) return null
  const places = await prisma.savedPlace.findMany({
    where: { userId },
    select: { id: true, name: true, lat: true, lng: true, radiusM: true },
  })
  let best: { id: string; name: string; d: number } | null = null
  for (const p of places) {
    const d = distanceM(point.lat, point.lng, p.lat, p.lng)
    if (d <= p.radiusM && (!best || d < best.d)) best = { id: p.id, name: p.name, d }
  }
  return best ? { id: best.id, name: best.name } : null
}

export async function decideUsual(userId: string, place: { id: string; name: string } | null): Promise<UsualDecision> {
  if (!place) return { kind: "no-place" }
  const orders = await listOrders(userId, place.id)
  if (orders.length === 0) return { kind: "no-orders", placeId: place.id, placeName: place.name }
  if (orders.length === 1) return { kind: "one", placeId: place.id, placeName: place.name, order: orders[0] }
  return { kind: "choose", placeId: place.id, placeName: place.name, orders }
}

export async function logNamedOrder(userId: string, placeName: string, order: PlaceOrderView) {
  return logOrder(userId, placeName, order, new Date())
}

export function orderSummary(order: PlaceOrderView): string {
  return `${order.name}: ${describeItems(order.items)}`
}

/** The place whose orders the widget asked the app to choose between. */
export const USUAL_CHOICE_KEY = "widget_usual_choice"

export async function rememberUsualChoice(userId: string, placeId: string): Promise<void> {
  await prisma.userPreference.upsert({
    where: { userId_key: { userId, key: USUAL_CHOICE_KEY } },
    create: { userId, key: USUAL_CHOICE_KEY, value: JSON.stringify({ placeId, at: Date.now() }) },
    update: { value: JSON.stringify({ placeId, at: Date.now() }) },
  })
}

export async function pendingUsualChoice(userId: string): Promise<{ placeId: string; placeName: string; question: string; orders: { id: string; name: string; summary: string }[] } | null> {
  const row = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: USUAL_CHOICE_KEY } } })
  if (!row) return null
  let placeId = ""
  let at = 0
  try {
    const v = JSON.parse(row.value) as { placeId?: string; at?: number }
    placeId = v.placeId ?? ""
    at = v.at ?? 0
  } catch { return null }
  if (!placeId || Date.now() - at > 2 * 3600_000) return null
  const place = await prisma.savedPlace.findFirst({ where: { id: placeId, userId }, select: { name: true } })
  if (!place) return null
  const orders = await listOrders(userId, placeId)
  if (orders.length < 2) return null
  const names = orders.map(o => o.name)
  const list = `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
  return {
    placeId,
    placeName: place.name,
    question: `At ${place.name}? Log ${list}, or nothing?`,
    orders: orders.map(o => ({ id: o.id, name: o.name, summary: describeItems(o.items) })),
  }
}

export async function clearUsualChoice(userId: string): Promise<void> {
  await prisma.userPreference.deleteMany({ where: { userId, key: USUAL_CHOICE_KEY } })
}
