import { NextRequest, NextResponse } from "next/server"
import { widgetKeyUser } from "@/lib/widget-key"
import { recordDrink } from "@/lib/intake-write"
import { markHealthDataChanged } from "@/lib/insights-invalidate"
import { decideUsual, logNamedOrder, orderSummary, placeNow, rememberUsualChoice } from "@/lib/usual-at-place"
import { describeItems } from "@/lib/place-orders"

const ALLOWED_TYPES = ["water", "coffee", "beer", "wine"] as const
type AllowedType = (typeof ALLOWED_TYPES)[number]

export async function POST(req: NextRequest) {
  const apiKey =
    req.headers.get("x-widget-key") ??
    new URL(req.url).searchParams.get("key") ??
    ""

  if (!apiKey) {
    return NextResponse.json({ error: "Missing API key" }, { status: 401 })
  }

  const who = await widgetKeyUser(apiKey)
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status })
  const userId = who.userId

  let body: { type?: unknown; amountMl?: unknown; usual?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  // { usual: true } — log the named order of the saved place the phone is at.
  // Several orders: log nothing and ask in the app. No place match: log nothing.
  if (body.usual === true) {
    const decision = await decideUsual(userId, await placeNow(userId))
    if (decision.kind === "no-place") {
      return NextResponse.json({ ok: true, logged: false, reason: "no-place", message: "Not at a saved place, so nothing was logged." })
    }
    if (decision.kind === "no-orders") {
      return NextResponse.json({ ok: true, logged: false, reason: "no-orders", place: decision.placeName, message: "This place has no saved order, so nothing was logged." })
    }
    if (decision.kind === "choose") {
      await rememberUsualChoice(userId, decision.placeId)
      return NextResponse.json({
        ok: true,
        logged: false,
        choose: true,
        place: decision.placeName,
        open: "/dashboard",
        orders: decision.orders.map(o => ({ id: o.id, name: o.name, summary: describeItems(o.items) })),
      })
    }
    const written = await logNamedOrder(userId, decision.placeName, decision.order)
    if (!written.ids.length) {
      return NextResponse.json({ error: "Could not save that order" }, { status: 500 })
    }
    void markHealthDataChanged(userId)
    const first = decision.order.items[0]
    return NextResponse.json({
      ok: true,
      logged: true,
      type: first?.type,
      amountMl: decision.order.items.reduce((n, i) => n + i.ml, 0),
      place: decision.placeName,
      label: orderSummary(decision.order),
    })
  }

  const { type, amountMl } = body

  if (!type || !ALLOWED_TYPES.includes(type as AllowedType)) {
    return NextResponse.json(
      { error: `type must be one of: ${ALLOWED_TYPES.join(", ")}` },
      { status: 400 }
    )
  }

  if (typeof amountMl !== "number" || amountMl <= 0) {
    return NextResponse.json({ error: "amountMl must be a positive number" }, { status: 400 })
  }

  const written = await recordDrink({ userId, type: type as string, amountMl: Math.round(amountMl) })
  if (!written) {
    return NextResponse.json({ error: "Could not save that drink" }, { status: 500 })
  }

  void markHealthDataChanged(userId)

  return NextResponse.json({ ok: true, type, amountMl })
}
