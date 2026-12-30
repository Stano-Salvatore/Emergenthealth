import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { canChoose, metricById } from "@/lib/data-sources"
import { setChoice } from "@/lib/data-sources-store"
import { loadDataSources, setExcludeOura } from "@/lib/data-sources-overview"
import { markHealthDataChanged } from "@/lib/insights-invalidate"

export const runtime = "nodejs"
export const maxDuration = 60

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return NextResponse.json(await loadDataSources(session.user.id))
}

export async function PUT(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id
  const body = await req.json().catch(() => null) as { metric?: unknown; source?: unknown; excludeOuraFromAi?: unknown } | null

  let changed = 0
  if (typeof body?.excludeOuraFromAi === "boolean") {
    await setExcludeOura(userId, body.excludeOuraFromAi)
    await markHealthDataChanged(userId, true)
  } else if (typeof body?.metric === "string" && typeof body.source === "string" && metricById(body.metric)
    && (body.source === "auto" || canChoose(body.metric, body.source))) {
    changed = await setChoice(userId, body.metric, body.source)
  } else {
    return NextResponse.json({ error: "That source isn't available for this metric." }, { status: 400 })
  }
  return NextResponse.json({ ...(await loadDataSources(userId)), changed })
}
