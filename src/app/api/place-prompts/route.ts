import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { answerPrompt, checkPlaceOrderPrompts, pendingPrompts, undoPrompt } from "@/lib/place-order-prompts"
import { clearUsualChoice, pendingUsualChoice } from "@/lib/usual-at-place"
import { describeItems, listOrders, logOrder } from "@/lib/place-orders"
import { prisma } from "@/lib/prisma"

// The "At Vták? Log Vták 1, Vták 2, or nothing?" questions.
// GET returns the open ones (and looks for new visits first).
// POST answers one: { id, orderId } logs that order at the visit time,
// { id, orderId: null } means nothing. POST { id, undo: true } takes it back.

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  await checkPlaceOrderPrompts(session.user.id).catch(() => 0)
  const prompts = await pendingPrompts(session.user.id)
  const choice = await pendingUsualChoice(session.user.id)
  if (choice) {
    prompts.unshift({
      id: `usual:${choice.placeId}`,
      placeName: choice.placeName,
      question: choice.question,
      visitStart: new Date().toISOString(),
      orders: choice.orders,
    })
  }
  return NextResponse.json(prompts)
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await req.json().catch(() => null)
  const id = typeof body?.id === "string" ? body.id : ""
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })
  if (id.startsWith("usual:")) {
    const placeId = id.slice("usual:".length)
    if (body?.undo === true) return NextResponse.json({ ok: false, message: "Nothing to undo" }, { status: 400 })
    const orderId = typeof body?.orderId === "string" ? body.orderId : null
    await clearUsualChoice(session.user.id)
    if (!orderId) return NextResponse.json({ ok: true, message: "Okay, nothing logged.", intakeIds: [] })
    const place = await prisma.savedPlace.findFirst({ where: { id: placeId, userId: session.user.id }, select: { name: true } })
    const order = (await listOrders(session.user.id, placeId)).find(o => o.id === orderId)
    if (!place || !order) return NextResponse.json({ ok: false, error: "That order no longer exists" }, { status: 400 })
    const { ids } = await logOrder(session.user.id, place.name, order, new Date())
    return NextResponse.json({ ok: true, message: `Logged ${order.name}: ${describeItems(order.items)}`, intakeIds: ids })
  }
  if (body?.undo === true) {
    const r = await undoPrompt(session.user.id, id)
    return NextResponse.json(r, { status: r.ok ? 200 : 400 })
  }
  const orderId = typeof body?.orderId === "string" ? body.orderId : null
  const r = await answerPrompt(session.user.id, id, orderId)
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
