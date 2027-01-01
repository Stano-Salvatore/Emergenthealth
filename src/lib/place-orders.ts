// Named orders at a saved place — "Vták 1" = batch brew 200 ml + water 200 ml.
//
// A saved place used to hold one "usual" drink (usualType/usualMl/usualNote).
// That could not say "coffee AND water", nor offer two sizes. Orders live in
// PlaceOrder now; the old usual is copied into an order called "Usual" the
// first time a place's orders are read, so nothing set up before is lost.

import { prisma } from "@/lib/prisma"
import { recordDrink, forgetDrinkCaffeine } from "@/lib/intake-write"

export interface OrderItem {
  type: string
  ml: number
  note: string | null
}

export interface PlaceOrderView {
  id: string
  placeId: string
  name: string
  items: OrderItem[]
}

export const ORDER_DRINK_TYPES = new Set([
  "water", "sparkling", "coffee", "tea", "matcha", "mate", "beer", "wine",
  "spirits", "alcohol", "juice", "soda", "milk", "other",
])

export function parseItems(json: string): OrderItem[] {
  try {
    const raw = JSON.parse(json)
    if (!Array.isArray(raw)) return []
    return raw
      .filter(i => i && typeof i.type === "string" && Number(i.ml) > 0)
      .map(i => ({ type: i.type, ml: Math.round(Number(i.ml)), note: typeof i.note === "string" && i.note.trim() ? i.note.trim() : null }))
  } catch {
    return []
  }
}

/** Validates drinks coming from the UI or from Emergy. Returns an error sentence instead when something is off. */
export function cleanItems(raw: unknown): OrderItem[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "An order needs at least one drink."
  if (raw.length > 6) return "An order can have at most 6 drinks."
  const items: OrderItem[] = []
  for (const i of raw as Record<string, unknown>[]) {
    const type = typeof i?.type === "string" ? i.type.trim().toLowerCase() : ""
    if (!ORDER_DRINK_TYPES.has(type)) return `Unknown drink type "${type}". Use one of: ${[...ORDER_DRINK_TYPES].join(", ")}.`
    const ml = Math.round(Number(i?.ml))
    if (!Number.isFinite(ml) || ml <= 0 || ml > 3000) return "Each drink needs an amount in ml between 1 and 3000."
    const note = typeof i?.note === "string" && i.note.trim() ? i.note.trim().slice(0, 60) : null
    items.push({ type, ml, note })
  }
  return items
}

export function describeItems(items: OrderItem[]): string {
  return items.map(i => `${i.note ?? i.type} ${i.ml} ml`).join(" + ")
}

/** Copies each place's old single usual into an order, once. */
export async function migrateLegacyUsuals(userId: string): Promise<void> {
  const places = await prisma.savedPlace.findMany({
    where: { userId, usualType: { not: null }, usualMl: { not: null } },
    select: { id: true, usualType: true, usualMl: true, usualNote: true, orders: { select: { id: true } } },
  })
  for (const p of places) {
    if (p.orders.length > 0 || !p.usualType || !p.usualMl) continue
    await prisma.placeOrder.create({
      data: {
        userId,
        placeId: p.id,
        name: "Usual",
        items: JSON.stringify([{ type: p.usualType, ml: p.usualMl, note: p.usualNote }]),
      },
    }).catch(() => null)
  }
}

export async function listOrders(userId: string, placeId?: string): Promise<PlaceOrderView[]> {
  await migrateLegacyUsuals(userId)
  const rows = await prisma.placeOrder.findMany({
    where: { userId, ...(placeId ? { placeId } : {}) },
    orderBy: { createdAt: "asc" },
  })
  return rows.map(r => ({ id: r.id, placeId: r.placeId, name: r.name, items: parseItems(r.items) }))
}

/** Loose name match: ignores case, accents and spaces ("vtak 1" finds "Vták 1"). */
export function nameKey(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

export function findPlaceByName<T extends { name: string }>(places: T[], query: string): T | null {
  const q = nameKey(query)
  if (!q) return null
  return places.find(p => nameKey(p.name) === q)
    ?? places.find(p => nameKey(p.name).includes(q) || q.includes(nameKey(p.name)))
    ?? null
}

export function findOrderByName(orders: PlaceOrderView[], query: string): PlaceOrderView | null {
  const q = nameKey(query)
  if (!q) return null
  return orders.find(o => nameKey(o.name) === q)
    ?? orders.find(o => nameKey(o.name).includes(q))
    ?? null
}

/** Creates an order, or replaces the drinks of the order with the same name at that place. */
export async function saveOrder(userId: string, placeId: string, name: string, items: OrderItem[]): Promise<PlaceOrderView> {
  const existing = (await listOrders(userId, placeId)).find(o => nameKey(o.name) === nameKey(name))
  const row = existing
    ? await prisma.placeOrder.update({ where: { id: existing.id }, data: { name, items: JSON.stringify(items) } })
    : await prisma.placeOrder.create({ data: { userId, placeId, name, items: JSON.stringify(items) } })
  return { id: row.id, placeId, name: row.name, items }
}

/** Logs every drink of an order at `at`. Returns the intake ids, for undo. */
export async function logOrder(
  userId: string,
  placeName: string,
  order: PlaceOrderView,
  at: Date,
): Promise<{ ids: string[]; caffeineMg: number }> {
  const ids: string[] = []
  let caffeineMg = 0
  for (const item of order.items) {
    const written = await recordDrink({
      userId,
      type: item.type,
      amountMl: item.ml,
      note: `${item.note ?? item.type} @ ${placeName} (${order.name})`,
      // The note names the place; a café called Espresso House must not turn water into a shot.
      caffeineLabel: item.note ?? item.type,
      at,
    })
    if (written) {
      ids.push(written.id)
      caffeineMg += written.caffeineMg ?? 0
    }
  }
  return { ids, caffeineMg }
}

export async function deleteIntakeIds(userId: string, ids: string[]): Promise<number> {
  let n = 0
  for (const id of ids) {
    const res = await prisma.intakeLog.deleteMany({ where: { id, userId } })
    if (res.count > 0) {
      await forgetDrinkCaffeine(userId, { intakeId: id })
      n++
    }
  }
  return n
}
