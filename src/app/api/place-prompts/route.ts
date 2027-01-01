import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { answerPrompt, checkPlaceOrderPrompts, pendingPrompts, undoPrompt } from "@/lib/place-order-prompts"

// The "At Vták? Log Vták 1, Vták 2, or nothing?" questions.
// GET returns the open ones (and looks for new visits first).
// POST answers one: { id, orderId } logs that order at the visit time,
// { id, orderId: null } means nothing. POST { id, undo: true } takes it back.

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  await checkPlaceOrderPrompts(session.user.id).catch(() => 0)
  return NextResponse.json(await pendingPrompts(session.user.id))
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await req.json().catch(() => null)
  const id = typeof body?.id === "string" ? body.id : ""
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })
  if (body?.undo === true) {
    const r = await undoPrompt(session.user.id, id)
    return NextResponse.json(r, { status: r.ok ? 200 : 400 })
  }
  const orderId = typeof body?.orderId === "string" ? body.orderId : null
  const r = await answerPrompt(session.user.id, id, orderId)
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
