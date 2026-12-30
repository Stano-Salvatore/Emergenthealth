import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { loadBpTrend } from "@/lib/ringconn-cards-load"
import { bpTrendSentence } from "@/lib/bp-trend"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const trend = await loadBpTrend(session.user.id)
  return NextResponse.json({ ...trend, sentence: bpTrendSentence(trend) })
}
