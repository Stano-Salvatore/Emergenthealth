import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { cleanItems, describeItems, listOrders, logOrder, saveOrder } from "@/lib/place-orders"

// Named orders for saved places. GET lists them (optionally for one place);
// POST creates an order or replaces the one with the same name at that place;
// DELETE removes one.

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const placeId = new URL(req.url).searchParams.get("placeId") ?? undefined
  return NextResponse.json(await listOrders(session.user.id, placeId))
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (typeof body?.logOrderId === "string" && body.logOrderId) {
    const placeId = typeof body?.placeId === "string" ? body.placeId : ""
    const place = await prisma.savedPlace.findFirst({ where: { id: placeId, userId: session.user.id }, select: { name: true } })
    const order = (await listOrders(session.user.id, placeId)).find(o => o.id === body.logOrderId)
    if (!place || !order) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const { ids } = await logOrder(session.user.id, place.name, order, new Date())
    return NextResponse.json({ ok: ids.length > 0, ids, message: `Logged ${order.name}: ${describeItems(order.items)}` })
  }
  const placeId = typeof body?.placeId === "string" ? body.placeId : ""
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 40) : ""
  if (!placeId || !name) return NextResponse.json({ error: "placeId and name required" }, { status: 400 })
  const place = await prisma.savedPlace.findUnique({ where: { id: placeId }, select: { userId: true } })
  if (!place || place.userId !== session.user.id) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const items = cleanItems(body?.items)
  if (typeof items === "string") return NextResponse.json({ error: items }, { status: 400 })

  // Editing an existing order by id (rename included).
  if (typeof body?.id === "string" && body.id) {
    const existing = await prisma.placeOrder.findUnique({ where: { id: body.id } })
    if (!existing || existing.userId !== session.user.id) return NextResponse.json({ error: "Not found" }, { status: 404 })
    await prisma.placeOrder.update({ where: { id: existing.id }, data: { name, items: JSON.stringify(items) } })
    return NextResponse.json({ id: existing.id, placeId, name, items })
  }
  return NextResponse.json(await saveOrder(session.user.id, placeId, name, items))
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await req.json().catch(() => null)
  const id = typeof body?.id === "string" ? body.id : ""
  const existing = await prisma.placeOrder.findUnique({ where: { id } })
  if (!existing || existing.userId !== session.user.id) return NextResponse.json({ error: "Not found" }, { status: 404 })
  await prisma.placeOrder.delete({ where: { id } })
  // The old single usual would otherwise be copied back in on the next read.
  const left = await prisma.placeOrder.count({ where: { placeId: existing.placeId } })
  if (left === 0) {
    await prisma.savedPlace.update({ where: { id: existing.placeId }, data: { usualType: null, usualMl: null, usualNote: null } })
  }
  return NextResponse.json({ ok: true })
}
