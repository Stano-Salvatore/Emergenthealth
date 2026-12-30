// Filters database reads while an AI prompt is being built for someone who
// turned on "Don't send Oura data to Emergy AI". lib/ai-data-scope opens the
// scope; lib/prisma routes every query through here. Outside a scope nothing
// changes. No Node imports: this file sits under the Prisma client.

import { hasAnyValue, withoutOura, type Choices, type DaySources } from "@/lib/data-sources"

export interface AiScope {
  userId: string
  since: Date
  choices: Choices
  /** Fingerprints of replies written inside this scope. */
  cleanReplies: Set<string>
  /** Non-Oura sources per day, loaded once per scope. */
  sources: () => Promise<Map<string, DaySources>>
}

interface Holder { getStore(): AiScope | undefined }
const g = globalThis as unknown as { __ehAiScope?: Holder }
export const currentAiScope = (): AiScope | undefined => g.__ehAiScope?.getStore()
export function setAiScopeHolder(h: Holder) { g.__ehAiScope ??= h }

/** Stable short fingerprint of a reply (FNV-1a over two seeds). */
export function replyPrint(text: string): string {
  const t = text.trim()
  let a = 0x811c9dc5, b = 0x01000193 ^ t.length
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x85ebca6b)
  }
  return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36)
}

/** Stored results worked out from Oura data. */
export const DERIVED_PREF = /^(insights_|anomaly_watch|caffeine:halflife|emergy:said|emergy_weekly_review|nedory_day_story|sync_status)/

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
type Query = (args: Any, operation?: string) => Promise<Any>

const READS = new Set(["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy"])

/** Rewrite raw SQL so Oura-origin rows are out of reach. */
export function scopeSql(sql: string): string {
  return sql
    .replace(/FROM\s+"OuraTag"/g, `FROM (SELECT * FROM "OuraTag" WHERE left("id", 7) = 'manual_') AS "OuraTag"`)
    .replace(/FROM\s+"(IntakeLog|CaffeineLog)"/g, `FROM (SELECT * FROM "$1" WHERE left("id", 5) <> 'oura_') AS "$1"`)
    .replace(/FROM\s+"(HealthLog|OuraHeartRateDay|OuraSleepDetail)"/g, `FROM (SELECT * FROM "$1" WHERE false) AS "$1"`)
}

export function scopeRawArgs(args: Any): Any {
  if (Array.isArray(args)) {
    const first = args[0]
    if (Array.isArray(first)) return [Object.assign(first.map(scopeSql), { raw: first.map(scopeSql) }), ...args.slice(1)]
    if (typeof first === "string") return [scopeSql(first), ...args.slice(1)]
    return args
  }
  if (args && Array.isArray(args.strings)) {
    const copy = Object.create(Object.getPrototypeOf(args))
    Object.assign(copy, args)
    copy.strings = args.strings.map(scopeSql)
    return copy
  }
  return args
}

const and = (where: Any, extra: Any) => ({ ...(where ?? {}), AND: [...(where?.AND ? [].concat(where.AND) : []), extra] })

/** Whether a masked row still satisfies the column filters of the query. */
function stillMatches(row: Any, where: Any): boolean {
  for (const [k, cond] of Object.entries<Any>(where ?? {})) {
    if (["userId", "date", "id", "userId_date"].includes(k) || cond === undefined) continue
    if (k === "AND") { if (![].concat(cond).every(c => stillMatches(row, c))) return false; continue }
    if (k === "OR") { if (!(cond as Any[]).some(c => stillMatches(row, c))) return false; continue }
    if (!(k in row)) continue
    const v = row[k]
    if (cond === null) { if (v !== null) return false; continue }
    if (typeof cond === "object" && !(cond instanceof Date)) {
      if ("not" in cond && cond.not === null && v == null) return false
      if (("gt" in cond || "gte" in cond || "lt" in cond || "lte" in cond) && v == null) return false
      if ("gt" in cond && !(v > cond.gt)) return false
      if ("gte" in cond && !(v >= cond.gte)) return false
      if ("lt" in cond && !(v < cond.lt)) return false
      if ("lte" in cond && !(v <= cond.lte)) return false
      continue
    }
    if (v !== cond) return false
  }
  return true
}

export async function scopeQuery(scope: AiScope, model: string | undefined, operation: string, args: Any, query: Query): Promise<Any> {
  if (!model) return operation.startsWith("$queryRaw") ? query(scopeRawArgs(args)) : query(args)

  if (model === "UserPreference") {
    const key: unknown = args?.where?.userId_key?.key ?? args?.where?.key ?? args?.create?.key
    if (typeof key === "string" && DERIVED_PREF.test(key)) {
      if (operation === "findUnique" || operation === "findFirst") return null
      if (operation === "upsert" || operation === "update" || operation === "create") return args.create ?? args.data ?? {}
    }
    return query(args)
  }
  if (!READS.has(operation)) return query(args)

  if (model === "OuraTag") return query({ ...args, where: and(args?.where, { id: { startsWith: "manual_" } }) })
  if (model === "IntakeLog" || model === "CaffeineLog") return query({ ...args, where: and(args?.where, { NOT: { id: { startsWith: "oura_" } } }) })
  if (model.startsWith("Oura") || model === "HealthSourceSample") return query({ ...args, where: and(args?.where, { userId: "" }) })

  if (model === "ChatMessage") {
    if (!operation.startsWith("find")) return query({ ...args, where: and(args?.where, { userId: "" }) })
    const single = operation !== "findMany"
    const rows: Any[] = await query({
      ...args, take: undefined,
      where: and(args?.where, { createdAt: { gte: scope.since } }),
      ...(args?.select ? { select: { ...args.select, role: true, content: true } } : {}),
    }, "findMany")
    const kept = rows.filter(r => r.role !== "assistant" || scope.cleanReplies.has(replyPrint(String(r.content ?? ""))))
    if (single) return kept[0] ?? null
    return args?.take ? kept.slice(0, args.take) : kept
  }

  if (model !== "HealthLog") return query(args)
  if (operation === "aggregate" || operation === "groupBy") throw new Error("Health aggregates are unavailable while Oura data is excluded")

  const where = args?.where ?? {}
  // Column filters are applied after masking, so another source's value can match.
  const base: Any = { userId: scope.userId }
  if (where.userId_date) base.date = where.userId_date.date
  for (const k of ["date", "id"]) if (where[k] !== undefined) base[k] = where[k]
  const [rows, sources] = await Promise.all([
    query({ where: base, orderBy: args?.orderBy ?? { date: "desc" } }, "findMany") as Promise<Any[]>,
    scope.sources(),
  ])
  const masked = rows
    .map(r => withoutOura(r, sources.get(new Date(r.date).toISOString().slice(0, 10)) ?? {}, scope.choices))
    .filter(r => hasAnyValue(r) && stillMatches(r, where))
  if (operation === "count") return masked.length
  const pick = (r: Any) => args?.select ? Object.fromEntries(Object.keys(args.select).filter(k => args.select[k]).map(k => [k, r[k]])) : r
  const list = masked.slice(args?.skip ?? 0, args?.take != null ? (args?.skip ?? 0) + args.take : undefined).map(pick)
  if (operation === "findMany") return list
  if (!list.length && operation.endsWith("OrThrow")) throw new Error("No health data")
  return list[0] ?? null
}
