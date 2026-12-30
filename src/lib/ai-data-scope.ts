// "Don't send Oura data to Emergy AI" (off by default; see docs/data-sources.md).
//
// Every entry point that builds an AI prompt runs inside withAiScope. When the
// switch is on, reads in that call chain see no Oura-origin values.

import { AsyncLocalStorage } from "node:async_hooks"
import { prisma } from "@/lib/prisma"
import { currentAiScope, replyPrint, setAiScopeHolder, type AiScope } from "@/lib/ai-scope-filter"
import { loadChoices, loadSamples, loadSideSources, sourcesFor } from "@/lib/data-sources-store"
import type { DaySources } from "@/lib/data-sources"

const g = globalThis as unknown as { __ehAiScope?: AsyncLocalStorage<AiScope | undefined> }
setAiScopeHolder(new AsyncLocalStorage<AiScope | undefined>())
const als = g.__ehAiScope!

const CLEAN_KEY = "ai_scope:clean_replies"
const CLEAN_KEEP = 300

const outside = <T>(fn: () => Promise<T>): Promise<T> => als.run(undefined, async () => await fn())

async function readClean(userId: string): Promise<string[]> {
  const row = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: CLEAN_KEY } }, select: { value: true } })
  try { const v = JSON.parse(row?.value ?? "[]"); return Array.isArray(v) ? v : [] } catch { return [] }
}

async function openScope(userId: string): Promise<AiScope | null> {
  let present = false
  try { present = typeof prisma.healthSourceSettings?.findUnique === "function" } catch { present = false }
  if (!present) return null
  // A failed read throws: better no answer than one built on excluded data.
  const s = await prisma.healthSourceSettings.findUnique({ where: { userId } })
  if (!s?.excludeOuraFromAi) return null
  // Someone who never had Oura data has nothing to exclude.
  const [token, ring] = await Promise.all([
    prisma.ouraToken.findUnique({ where: { userId }, select: { userId: true } }),
    prisma.healthLog.findFirst({
      where: { userId, OR: [{ ringAt: { not: null } }, { readinessScore: { not: null } }, { activityScore: { not: null } }] },
      select: { id: true },
    }),
  ])
  if (!token && !ring) return null
  const [choices, clean] = await Promise.all([loadChoices(userId), readClean(userId)])
  let loaded: Promise<Map<string, DaySources>> | null = null
  return {
    userId, choices,
    since: s.excludeOuraSince ?? new Date(),
    cleanReplies: new Set(clean),
    sources: () => loaded ??= outside(async () => {
      const [samples, side] = await Promise.all([loadSamples(userId, undefined), loadSideSources(userId, new Date(0))])
      const out = new Map<string, DaySources>()
      for (const k of new Set([...samples.keys(), ...side.keys()])) {
        const day = sourcesFor(null, samples.get(k), side.get(k))
        delete day.oura
        delete day.earlier
        out.set(k, day)
      }
      return out
    }),
  }
}

export const ouraExcluded = () => currentAiScope() != null

export async function withAiScope<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (currentAiScope()?.userId === userId) return fn()
  const scope = await openScope(userId)
  return scope ? als.run(scope, async () => await fn()) : fn()
}

type Turn = { role: "user" | "assistant"; content: string; at?: string | Date | null }

/** History safe to resend: the user's turns since the switch, and replies written under it. */
export function scopedHistory<T extends Turn>(scope: AiScope, history: T[]): T[] {
  return history.filter(t => {
    if (t.role === "assistant") return scope.cleanReplies.has(replyPrint(String(t.content ?? "")))
    const at = t.at ? new Date(t.at).getTime() : NaN
    return Number.isFinite(at) && at >= scope.since.getTime()
  })
}

async function rememberReply(scope: AiScope, text: string) {
  if (!text.trim()) return
  await outside(async () => {
    const value = JSON.stringify([replyPrint(text), ...await readClean(scope.userId)].slice(0, CLEAN_KEEP))
    await prisma.userPreference.upsert({
      where: { userId_key: { userId: scope.userId, key: CLEAN_KEY } },
      create: { userId: scope.userId, key: CLEAN_KEY, value },
      update: { value },
    })
  }).catch(e => console.error("[ai-scope] could not note reply:", e))
}

/** The same for a streamed chat. Each step runs inside the scope. */
export async function* withAiScopeStream<T extends Turn, E extends { type: string }>(
  userId: string, history: T[], make: (history: T[]) => AsyncGenerator<E>,
): AsyncGenerator<E> {
  const scope = await openScope(userId)
  if (!scope) { yield* make(history); return }
  const inner = make(scopedHistory(scope, Array.isArray(history) ? history : []))
  let text = ""
  try {
    for (;;) {
      const step = await als.run(scope, () => inner.next())
      if (step.done) break
      const e = step.value as { type: string; text?: string }
      if (e.type === "text" && e.text) text += e.text
      yield step.value
    }
  } finally {
    await rememberReply(scope, text)
    await als.run(scope, () => inner.return(undefined))
  }
}
