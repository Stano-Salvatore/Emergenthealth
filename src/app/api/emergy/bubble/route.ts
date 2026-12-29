import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { sayAsEmergy, SAY_MAX_LEN } from "@/lib/emergy-say"
import { rewordEmergyMessage } from "@/lib/emergy-reword"
import { localDateStr, zonedDayRange } from "@/lib/local-date"
import { getUserTimezone } from "@/lib/user-timezone"
import { checkRateLimit } from "@/lib/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const RECENT_MS = 12 * 60 * 60 * 1000

/**
 * Today's thread for the compact chat in the Android bubble. When a nudge
 * raised the bubble and is not in the chat yet, it is written there first, so
 * the reply has something to answer. Replies go through /api/chat as usual.
 */
export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const body = await req.json().catch(() => null) as { message?: unknown; link?: unknown; saved?: unknown } | null
  const line = typeof body?.message === "string" ? body.message.replace(/\s+/g, " ").trim().slice(0, SAY_MAX_LEN) : ""
  const link = typeof body?.link === "string" ? body.link : null

  let conversationId: string | null = null
  if (line) {
    const already = await prisma.chatMessage.findFirst({
      where: {
        userId, role: "assistant", content: { startsWith: line },
        createdAt: { gte: new Date(Date.now() - RECENT_MS) }, conversationId: { not: null },
      },
      orderBy: { createdAt: "desc" },
      select: { conversationId: true },
    }).catch(() => null)
    if (already?.conversationId) conversationId = already.conversationId
    else if (body?.saved !== true && checkRateLimit(userId, "emergy-bubble-say", 20, 60 * 60 * 1000).allowed) {
      conversationId = (await sayAsEmergy(userId, line, { link }).catch(() => null))?.conversationId ?? null
    }
  }

  if (!conversationId) {
    const tz = await getUserTimezone(userId)
    const dayStart = zonedDayRange(tz, localDateStr(tz)).start
    // A message from late last night is still the one being answered.
    const since = line && body?.saved === true ? new Date(Math.min(dayStart.getTime(), Date.now() - RECENT_MS)) : dayStart
    const latest = await prisma.chatConversation.findFirst({
      where: { userId, updatedAt: { gte: since } },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    }).catch(() => null)
    conversationId = latest?.id ?? null
  }

  const rows = conversationId
    ? await prisma.chatMessage.findMany({
        where: { userId, conversationId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, role: true, content: true },
      })
    : []

  return NextResponse.json({
    conversationId,
    messages: rows.reverse().map(m => ({ ...m, content: rewordEmergyMessage(m.role, m.content) })),
  })
}
