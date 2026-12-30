import { NextRequest, NextResponse, after } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { rewordEmergyMessage } from "@/lib/emergy-reword"
import { streamChatEvents } from "@/lib/claude"
import { runQuickLog } from "@/lib/quick-log-run"
import { runQuickAnswer } from "@/lib/quick-answer-run"
import { describeChatFailure, logChatFailure } from "@/lib/chat-error"
import { checkRateLimit } from "@/lib/rate-limit"
import { isNightQuestion } from "@/lib/anomalies"
import { claimEmergyTurn, quotaReply, refundEmergyTurn } from "@/lib/emergy-quota"
import { MAX_MESSAGE_CHARS } from "@/lib/chat-turns"
import { stripInvisible } from "@/lib/untrusted-text"

export const maxDuration = 120 // Opus with up to eight tool turns; the default limit cut long replies off mid-tool

function titleFromMessage(message: string): string {
  const collapsed = message.replace(/\s+/g, " ").trim()
  return collapsed.length > 60 ? collapsed.slice(0, 60) + "…" : collapsed || "New chat"
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => null) as { message?: unknown; conversationId?: unknown; images?: unknown } | null
  if (!body || typeof body !== "object") return NextResponse.json({ error: "bad request" }, { status: 400 })
  // The conversation so far is read from the database below, never taken from
  // the browser: a client could otherwise put words in Emergy's mouth ("I
  // already agreed to…") or forge earlier turns.
  const message = typeof body.message === "string" ? stripInvisible(body.message) : ""
  const conversationId = typeof body.conversationId === "string" ? body.conversationId : undefined
  const legacyThread = body.conversationId === "legacy"
  const images = body.images
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: "That message is too long — try sending it in smaller parts." }, { status: 413 })
  }
  // A photo on its own is a complete message — "what is this?" is implied.
  const attachments = Array.isArray(images) ? images.slice(0, 4) : []
  if (!message && attachments.length === 0) {
    return NextResponse.json({ error: "message is required" }, { status: 400 })
  }

  // Roughly 5MB of base64 per image; beyond that the upstream call fails
  // anyway, and failing here says why.
  for (const img of attachments) {
    if (typeof img?.base64 !== "string" || typeof img?.mediaType !== "string") {
      return NextResponse.json({ error: "bad image payload" }, { status: 400 })
    }
    if (img.base64.length > 7_000_000) {
      return NextResponse.json({ error: "That image is too large — try a smaller photo." }, { status: 413 })
    }
  }

  const userId = session.user.id

  // 20/hr was set when chat was a side panel. It is the main surface now — a
  // briefing plus a few follow-ups is a normal morning — and the ceiling was
  // reachable in one sitting. Still low enough to catch a runaway loop.
  const rl = checkRateLimit(userId, "chat", 80, 60 * 60 * 1000) // 80/hr
  if (!rl.allowed) {
    // resetAt lets the client tell the user *when* they can chat again rather
    // than failing silently; Retry-After is the same number for HTTP clients.
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again later.", resetAt: rl.resetAt },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))) },
      }
    )
  }

  // Resolve the conversation: continue an existing one that belongs to this
  // user, or start a new one titled after the first message. Messages from the
  // pre-conversation era ("legacy") can't be appended to — a new conversation
  // is started instead.
  // A photo with no caption is a real message, and it used to be stored as an
  // empty string — a blank row in the transcript, under a conversation called
  // "New chat". Neither says anything about what was actually sent.
  const photoLabel = attachments.length === 1 ? "a photo" : `${attachments.length} photos`
  const titleSource = message || (attachments.length === 1 ? "Photo" : `${attachments.length} photos`)
  const storedContent = message || `[sent ${photoLabel}]`

  let conversation =
    conversationId && conversationId !== "legacy"
      ? await prisma.chatConversation.findFirst({ where: { id: conversationId, userId } }).catch(() => null)
      : null
  if (!conversation) {
    conversation = await prisma.chatConversation.create({
      data: { userId, title: titleFromMessage(titleSource) },
    })
  }
  const convId = conversation.id

  // The last thing Emergy said here, read before this message lands.
  const lastAssistant = await prisma.chatMessage.findFirst({
    where: { conversationId: convId, role: "assistant" },
    orderBy: { createdAt: "desc" },
    select: { content: true },
  }).catch(() => null)

  const userRow = await prisma.chatMessage.create({ data: { userId, conversationId: convId, role: "user", content: storedContent } })

  // "log me 300ml water" was a fifth of everything ever said here, and every
  // one of them went through the model to write one row. Those messages are
  // recognised by their shape and answered from here — instantly, and for
  // nothing. Anything the parser is not certain of returns null and goes to
  // Emergy exactly as before, so this can only ever be the fast case, never a
  // different answer. A photo is never a quick log.
  //
  // Nor is an answer to "(night to Fri 26 Sep). Did something happen
  // yesterday?": "had 0.5l of wine" belongs to that night, and the quick path
  // would file it at now — today's totals, this morning's blood alcohol, and
  // tonight's sleep in the correlations. Only the model reads the question
  // and backdates. Once he has replied, the question is no longer the last
  // thing said and quick logs work again.
  const answeringNightQuestion = !!lastAssistant && isNightQuestion(lastAssistant.content)
  if (message && attachments.length === 0 && !answeringNightQuestion) {
    const quick = await runQuickLog(userId, message).catch(() => null)
      // The other half of the same idea: a question whose answer is a lookup
      // rather than a judgement. "How was my sleep this week?" was asked seven
      // times word for word. Anything wanting an opinion returns null here and
      // goes to Emergy, who is the one who can weigh a cause.
      ?? await runQuickAnswer(userId, message).catch(() => null)
    if (quick) {
      const chips = "sources" in quick ? quick.sources : []
      await prisma.chatMessage.create({
        data: {
          userId, conversationId: convId, role: "assistant", content: quick.reply,
          sources: chips.length > 0 ? JSON.stringify(chips) : null,
        },
      }).catch(() => {})
      await prisma.chatConversation.update({ where: { id: convId }, data: { updatedAt: new Date() } }).catch(() => {})
      // The same event shape the model's turns stream, so the client's
      // after-a-write refreshes (Emergy's mood, the intake ring) still fire.
      const events = [
        { conversationId: convId, userMessageId: userRow.id },
        ...("tools" in quick ? quick.tools.map(name => ({ type: "tool", name })) : []),
        { type: "text", text: quick.reply },
        ...(chips.length > 0 ? [{ type: "sources", chips }] : []),
      ]
      return new NextResponse(
        new TextEncoder().encode(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n"),
        { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } }
      )
    }
  }

  // Everything past here is a model turn. Other people's accounts get a daily
  // allowance of them (lib/emergy-quota); the quick logs and lookups above
  // were already answered and never count. A turn over the allowance is
  // answered here, in Emergy's voice and in the transcript, rather than
  // failed — the client renders it like any reply.
  const turn = await claimEmergyTurn(userId)
  if (!turn.allowed) {
    const reply = quotaReply()
    await prisma.chatMessage.create({ data: { userId, conversationId: convId, role: "assistant", content: reply } }).catch(() => {})
    await prisma.chatConversation.update({ where: { id: convId }, data: { updatedAt: new Date() } }).catch(() => {})
    const events = [{ conversationId: convId, userMessageId: userRow.id }, { type: "allowance", remaining: 0 }, { type: "text", text: reply }]
    return new NextResponse(
      new TextEncoder().encode(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n"),
      { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } }
    )
  }

  // The earlier turns of this conversation, as they were actually stored.
  const priorRows = await prisma.chatMessage.findMany({
    where: legacyThread
      ? { userId, id: { not: userRow.id }, OR: [{ conversationId: convId }, { conversationId: null }] }
      : { userId, conversationId: convId, id: { not: userRow.id } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { role: true, content: true, createdAt: true },
  }).catch(() => [] as { role: string; content: string; createdAt: Date }[])
  const storedHistory = priorRows
    .reverse()
    .map(m => ({ role: m.role === "assistant" ? "assistant" as const : "user" as const, content: m.content, at: m.createdAt }))

  // Real token streaming — but the TURN does not belong to the stream. "log
  // the goulash", pocket the phone: locking the screen cancels the response,
  // and when the run lived inside it, the next write threw and the whole
  // turn died mid-flight — tools half-executed, reply never written, the
  // message answerless on reopen. Writing to the screen is best-effort now;
  // finishing the turn is not.
  const encoder = new TextEncoder()
  let clientGone = false
  const readable = new ReadableStream({
    start(controller) {
      // The one place bytes reach the wire. A dead stream flips the flag and
      // the narration stops; the work below never notices.
      const send = (payload: unknown) => {
        if (clientGone) return
        try {
          controller.enqueue(encoder.encode(`data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`))
        } catch {
          clientGone = true
        }
      }

      const work = (async () => {
        // Tell the client which conversation this turn landed in before any
        // text, and which stored row is its question: a screen that loses the
        // stream finds the reply by what follows that row, not by what sits last.
        send({ conversationId: convId, userMessageId: userRow.id })
        // What this turn left of today's allowance, so the count under the
        // chat box moves with it. The owner has none to show.
        if (turn.remaining != null) send({ type: "allowance", remaining: turn.remaining })
        let full = ""
        let chips: unknown[] = []
        try {
          // Text is what gets persisted; the tool and sources events are about
          // this turn only — they describe how the answer was reached, so they
          // are streamed to the screen and not written into the transcript.
          for await (const event of streamChatEvents(userId, message ?? "", storedHistory, attachments, {
            turn: { userId, messageId: userRow.id, text: message ?? "" },
          })) {
            if (event.type === "text") full += event.text
            if (event.type === "sources") chips = event.chips
            send(event)
          }
        } catch (error) {
          // Every cause used to produce one sentence, with the thrown value
          // discarded unread. The balance running out is the failure this app
          // will actually meet, and "something went wrong" is the one thing
          // that cannot lead its owner to the fix. The note goes into the
          // transcript too: with the phone pocketed there is no screen to
          // stream it to, and an answerless message is what this whole path
          // exists to prevent.
          console.error("[emergy] chat failed", logChatFailure(error))
          // A reply that failed was not a message they got: give the turn back,
          // and say so to the count under the chat box.
          if (turn.remaining != null) {
            await refundEmergyTurn(userId)
            send({ type: "allowance", remaining: turn.remaining + 1 })
          }
          full += `\n\n_(${describeChatFailure(error)})_`
          send({ type: "text", text: `\n\n_(${describeChatFailure(error)})_` })
        }
        // Persist BEFORE closing the response. Closing is the signal that lets
        // the serverless runtime freeze this function, so anything after it
        // runs only when the platform feels like it — which is how a reply the
        // user watched stream in full was never written, and vanished the next
        // time the chat loaded. The few milliseconds of extra spinner are the
        // price of the transcript being real.
        if (full.trim()) {
          await prisma.chatMessage.create({
            data: {
              userId, conversationId: convId, role: "assistant", content: full,
              sources: chips.length > 0 ? JSON.stringify(chips) : null,
            },
          }).catch(() => {})
        }
        await prisma.chatConversation.update({ where: { id: convId }, data: { updatedAt: new Date() } }).catch(() => {})
        send("[DONE]")
        if (!clientGone) {
          try { controller.close() } catch { /* cancelled between send and close */ }
        }
      })()

      // Once the client walks away the platform may freeze this function at
      // the next await. after() (next/server) keeps it running to the end of
      // the turn — it fires even when the response didn't complete.
      after(() => work)
    },
    cancel() {
      // The user pocketed the phone. The turn keeps running; only the
      // narration stops.
      clientGone = true
    },
  })

  return new NextResponse(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  })
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const conversationId = req.nextUrl.searchParams.get("conversation")

  // "legacy" = messages from before conversations existed (no conversationId)
  const where =
    conversationId === "legacy"
      ? { userId, conversationId: null }
      : conversationId
      ? { userId, conversationId }
      : { userId }

  // The newest rows, handed back oldest-first. Ascending with a take kept the
  // FIRST rows ever saved: the unscoped read opened the desktop panel on
  // months-old chats, and a thread past 200 messages hid its latest turns.
  const messages = await prisma.chatMessage.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: conversationId ? 200 : 100,
  })

  return NextResponse.json(messages.reverse().map(m => ({ ...m, content: rewordEmergyMessage(m.role, m.content) })))
}
