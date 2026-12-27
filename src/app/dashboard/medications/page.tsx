"use client"

import { useEffect, useState, useCallback } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { RefreshCw, Search, Pencil, CalendarDays, Tag, X, Pill, Zap, Clock, Hourglass, AlertTriangle } from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { MedCategoryGlyph } from "@/components/crafted/log-icons"
import { format } from "date-fns"
import { cn } from "@/lib/utils"
import { formatDose, parseDose, parseDoseEdit } from "@/lib/dose"
import { supplementInfoFor, fractionRemaining, PHARMA_DISCLAIMER } from "@/lib/supplement-info"
import { MedScheduleCard } from "@/components/medications/MedScheduleCard"
import { resyncNotifications } from "@/lib/native/notifications"

interface TagItem {
  id: string
  day: string
  timestamp: Date
  doseAmount?: number | null
  doseUnit?: string | null
  tagName: string | null
  rawName?: string | null    // pre-normalization label from Oura
  text: string | null
  tags: string[]
  category: string
  emoji: string
}

const CATEGORIES = [
  { id: "",            label: "All",         emoji: "✨" },
  { id: "Medications", label: "Medications", emoji: "💊" },
  { id: "Vitamins",    label: "Vitamins",    emoji: "🌿" },
  { id: "Drinks",      label: "Drinks",      emoji: "🥤" },
  { id: "General",     label: "General",     emoji: "🏷️" },
]

const CATEGORY_BG: Record<string, string> = {
  Medications: "bg-red-500/10 text-red-400 border-red-500/20",
  Vitamins:    "bg-green-500/10 text-green-400 border-green-500/20",
  Drinks:      "bg-sky-500/10 text-sky-400 border-sky-500/20",
  General:     "bg-primary/10 text-primary border-primary/20",
}

// ── By-Type view: one card per unique tag type ───────────────────────────────

interface TagGroup {
  key: string
  uuids: string[]          // every Oura tag type merged into this group
  name: string | null
  variants: string[]       // distinct raw labels that normalized to this name
  category: string
  emoji: string
  entries: TagItem[]
}

function buildGroups(items: TagItem[]): TagGroup[] {
  const map = new Map<string, TagGroup>()
  for (const item of items) {
    // Named tags group by (normalized) display name so different Oura tag
    // types that mean the same thing merge into one card; unnamed tags fall
    // back to their type UUID.
    const key = item.tagName
      ? `name:${item.tagName.toLowerCase()}`
      : item.tags[0] ? `uuid:${item.tags[0]}` : `id:${item.id}`
    if (!map.has(key)) {
      map.set(key, {
        key,
        uuids: [],
        name: item.tagName,
        variants: [],
        category: item.category,
        emoji: item.emoji,
        entries: [],
      })
    }
    const g = map.get(key)!
    if (!g.name && item.tagName) { g.name = item.tagName; g.category = item.category; g.emoji = item.emoji }
    if (item.tags[0] && !g.uuids.includes(item.tags[0])) g.uuids.push(item.tags[0])
    const raw = item.rawName?.trim()
    if (raw && raw.toLowerCase() !== (g.name ?? "").toLowerCase()
        && !g.variants.some(v => v.toLowerCase() === raw.toLowerCase())) {
      g.variants.push(raw)
    }
    g.entries.push(item)
  }

  // Sort: named groups first (alphabetically), then unnamed (stable order)
  return [...map.values()].sort((a, b) => {
    if (a.name && !b.name) return -1
    if (!a.name && b.name) return 1
    if (a.name && b.name) return a.name.localeCompare(b.name)
    return a.key.localeCompare(b.key)
  })
}

/**
 * Time, dose and delete for one logged entry — the three corrections a
 * mis-logged dose needs.
 *
 * Shared deliberately. These controls first shipped inside the type view only,
 * so the date view — the one you actually browse, day by day — had no way to
 * fix anything, and the one pencil on screen there renamed the whole substance
 * rather than editing the entry under it. One component means the two views
 * cannot drift apart again.
 *
 * Oura's own tags stay read-only: they come back on the next sync, so an edit
 * here would be a lie the ring quietly undoes.
 */
function MedEntryControls({ entry, onChanged, compact = false }: {
  entry: TagItem
  onChanged: () => void
  compact?: boolean
}) {
  const [editingTime, setEditingTime] = useState(false)
  const [editingDose, setEditingDose] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const editable = entry.id.startsWith("manual_")
  const timeText = format(new Date(entry.timestamp), "HH:mm")

  async function patch(body: Record<string, unknown>, failure: string) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/medications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, ...body }),
      })
      if (res.ok) onChanged()
      else setError((await res.json().catch(() => null))?.error ?? failure)
    } catch {
      setError(failure)
    } finally {
      setSaving(false)
      setEditingTime(false)
      setEditingDose(false)
    }
  }

  /** The picked time stays on the entry's own day. */
  function saveTime(hhmm: string) {
    const [h, m] = hhmm.split(":").map(Number)
    if (!Number.isFinite(h) || !Number.isFinite(m)) { setEditingTime(false); return }
    const d = new Date(entry.day + "T00:00:00")
    d.setHours(h, m, 0, 0)
    void patch({ takenAt: d.toISOString() }, "Couldn't change the time — try again.")
  }

  /** An empty value clears the dose back to unknown, which is honest — zero
   *  would claim they took nothing. */
  function saveDose(raw: string) {
    const read = parseDoseEdit(raw, entry.doseUnit)
    if ("error" in read) {
      setError(read.error)
      setEditingDose(false)
      return
    }
    void patch(
      { doseAmount: read.dose?.amount ?? null, doseUnit: read.dose?.unit ?? null },
      "Couldn't change the dose — try again.",
    )
  }

  async function remove() {
    if (!window.confirm(`Delete this ${entry.tagName ?? "entry"} from ${format(new Date(entry.timestamp), "MMM d, HH:mm")}?`)) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/medications?id=${encodeURIComponent(entry.id)}`, { method: "DELETE" })
      if (res.ok) onChanged()
      else setError((await res.json().catch(() => null))?.error ?? "Couldn't delete that — try again.")
    } catch {
      setError("Couldn't delete that — try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {editingTime ? (
        <input
          type="time"
          autoFocus
          defaultValue={timeText}
          aria-label="Time this dose was taken"
          onBlur={ev => { if (ev.target.value) saveTime(ev.target.value); else setEditingTime(false) }}
          onKeyDown={ev => {
            if (ev.key === "Enter") (ev.target as HTMLInputElement).blur()
            if (ev.key === "Escape") setEditingTime(false)
          }}
          className="rounded border border-primary bg-background px-1 py-0 text-xs outline-none"
        />
      ) : editable ? (
        <button
          onClick={() => setEditingTime(true)}
          disabled={saving}
          title="Change the time this dose was taken"
          className={cn(
            "underline decoration-dotted underline-offset-2 hover:text-primary transition-colors disabled:opacity-50",
            compact ? "text-muted-foreground/50" : "text-xs text-muted-foreground/60",
          )}
        >
          {saving ? "…" : timeText}
        </button>
      ) : (
        <span className={compact ? "text-muted-foreground/50" : "text-xs text-muted-foreground/60"}>{timeText}</span>
      )}

      {editingDose ? (
        <input
          type="text"
          // A dose with no unit yet has to be typed with one ("400mg", "½"),
          // which a phone's number pad cannot write.
          inputMode={entry.doseUnit === "mg" || entry.doseUnit === "tablet" ? "decimal" : "text"}
          autoFocus
          defaultValue={entry.doseAmount != null ? String(entry.doseAmount) : ""}
          placeholder={entry.doseUnit === "mg" ? "mg" : entry.doseUnit === "tablet" ? "tablets" : "400mg, ½"}
          aria-label="Dose amount"
          onBlur={ev => saveDose(ev.target.value)}
          onKeyDown={ev => {
            if (ev.key === "Enter") (ev.target as HTMLInputElement).blur()
            if (ev.key === "Escape") setEditingDose(false)
          }}
          className="w-16 shrink-0 rounded border border-primary bg-background px-1 py-0 text-[10px] outline-none"
        />
      ) : editable ? (
        <button
          onClick={() => setEditingDose(true)}
          disabled={saving}
          title="Change the dose"
          className="shrink-0 rounded px-1.5 py-0.5 bg-secondary text-[10px] text-foreground/70 hover:text-primary transition-colors disabled:opacity-50"
        >
          {formatDose(entry.doseAmount, entry.doseUnit) ?? "+ dose"}
        </button>
      ) : formatDose(entry.doseAmount, entry.doseUnit) ? (
        <span className="shrink-0 rounded px-1.5 py-0.5 bg-secondary text-[10px] text-foreground/70">
          {formatDose(entry.doseAmount, entry.doseUnit)}
        </span>
      ) : null}

      {editable && (
        <button
          onClick={remove}
          disabled={saving}
          aria-label="Delete this entry"
          title="Delete this entry"
          className="shrink-0 rounded p-0.5 text-muted-foreground/40 hover:text-red-400 transition-colors disabled:opacity-50"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {error && <span className="text-[11px] text-red-400 basis-full">{error}</span>}
    </>
  )
}

function TypeCard({
  group,
  onRename,
  onChanged,
}: {
  group: TagGroup
  onRename: (uuids: string[], manualIds: string[], current: string) => void
  onChanged: () => void
}) {
  const [expanded, setExpanded] = useState(false)

  const sorted = [...group.entries].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  )
  const preview = sorted.slice(0, expanded ? sorted.length : 3)
  const lastSeen = sorted[0]?.day

  // Pharmacology info + decay estimate for short-half-life substances.
  // "now" is frozen at first render — a decay percentage doesn't need to tick.
  const [mountedAt] = useState(() => Date.now())
  const info = group.name ? supplementInfoFor(group.name) : null
  let activePct: number | null = null
  let hoursAgo = 0
  if (info?.halfLifeH != null && sorted[0]?.timestamp) {
    const h = (mountedAt - new Date(sorted[0].timestamp).getTime()) / 3_600_000
    const frac = fractionRemaining(info, h)
    if (frac != null && h >= 0) {
      activePct = Math.round(frac * 100)
      hoursAgo = Math.round(h * 10) / 10
    }
  }

  return (
    <Card className={cn("border-border/50", !group.name && "border-amber-500/20 bg-amber-500/3")}>
      <CardContent className="pt-3 pb-3">
        <div className="flex items-center gap-3">
          <div className={cn(
            "h-9 w-9 rounded-full flex items-center justify-center shrink-0 border text-lg leading-none",
            CATEGORY_BG[group.category] ?? "bg-primary/10 text-primary border-primary/20"
          )}>
            <MedCategoryGlyph category={group.category} emoji={group.emoji} className="h-4 w-4" emojiClassName="text-lg leading-none" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className={cn("text-sm font-semibold leading-snug", !group.name && "text-amber-400/80 italic")}>
                {group.name ?? "Unnamed tag"}
              </p>
              {group.uuids.length > 0 && (
                <button
                  onClick={() => onRename(
                    group.uuids,
                    group.entries.filter(e => e.id.startsWith("manual_")).map(e => e.id),
                    group.name ?? "",
                  )}
                  className="flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground/40 hover:text-primary hover:bg-primary/10 active:bg-primary/20 transition-colors shrink-0"
                  title="Rename this tag type"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {group.entries.length} {group.entries.length === 1 ? "entry" : "entries"}
              {lastSeen && ` · last ${format(new Date(lastSeen + "T12:00:00"), "MMM d")}`}
              {group.uuids.length > 1 && (
                <>
                  <span className="original-only">{` · ${group.uuids.length} Oura tags merged`}</span>
                  <span className="crafted-only inline">{` · ${group.uuids.length} synced tags merged`}</span>
                </>
              )}
            </p>
            {group.variants.length > 0 && (
              <p className="text-[10px] text-muted-foreground/60 mt-0.5 truncate">
                aka {group.variants.slice(0, 4).join(", ")}{group.variants.length > 4 ? "…" : ""}
              </p>
            )}
          </div>
          <button
            onClick={() => setExpanded(e => !e)}
            className="text-xs text-muted-foreground/60 hover:text-foreground px-2 py-1 rounded transition-colors shrink-0"
          >
            {expanded ? "less" : "more"}
          </button>
        </div>

        {/* Pharmacology: how long it stays, when to take it, what to watch */}
        {info && (
          <div className="mt-2 ml-12 rounded-lg bg-secondary/40 border border-border/50 px-2.5 py-2 space-y-1">
            {activePct != null && activePct >= 3 && (
              <p className="text-[11px] text-emerald-400 log-good inline-flex items-start gap-1">
                <CraftedGlyph icon={Zap} emoji="⚡" className="h-3 w-3 mt-0.5 shrink-0" />
                ≈{activePct}% of the last dose still circulating (taken {hoursAgo}h ago, half-life ≈{info.halfLifeH}h)
              </p>
            )}
            <p className="text-[11px] text-muted-foreground inline-flex items-start gap-1">
              <CraftedGlyph icon={Hourglass} emoji="⏳" className="h-3 w-3 mt-0.5 shrink-0" />
              {info.duration}
            </p>
            <p className="text-[11px] text-muted-foreground inline-flex items-start gap-1">
              <CraftedGlyph icon={Clock} emoji="🕐" className="h-3 w-3 mt-0.5 shrink-0" />
              {info.timing}
            </p>
            {info.caution && (
              <p className="text-[11px] text-amber-400/80 log-watch inline-flex items-start gap-1">
                <CraftedGlyph icon={AlertTriangle} emoji="⚠️" className="h-3 w-3 mt-0.5 shrink-0" />
                {info.caution}
              </p>
            )}
          </div>
        )}

        {/* Entry list */}
        <div className="mt-2 space-y-1 ml-12">
          {preview.map(e => (
            <div key={e.id} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{format(new Date(e.day + "T12:00:00"), "MMM d")}</span>
              <MedEntryControls entry={e} onChanged={onChanged} compact />
              {e.text && e.text !== e.tagName && (
                <span className="flex-1 truncate text-left ml-2 italic">{e.text}</span>
              )}
            </div>
          ))}
          {!expanded && sorted.length > 3 && (
            <p className="text-xs text-muted-foreground/40 italic">+{sorted.length - 3} more…</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function MedicationsPage() {
  const [items, setItems] = useState<TagItem[]>([])
  const [filter, setFilter] = useState("")
  const [activeCategory, setActiveCategory] = useState("")
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<"date" | "type">("type")
  const [renaming, setRenaming] = useState<{ uuids: string[]; manualIds: string[]; current: string } | null>(null)
  const [renameValue, setRenameValue] = useState("")
  const [renameSaving, setRenameSaving] = useState(false)
  // Manual dose logging — no ring required
  const [doseName, setDoseName] = useState("")
  const [doseMinutesAgo, setDoseMinutesAgo] = useState(0)
  const [doseTime, setDoseTime] = useState("") // HH:MM — exact taken-at time; "" means "use the presets"
  const [doseAmount, setDoseAmount] = useState("") // how much, e.g. "12.5" or "0.5"
  const [doseUnit, setDoseUnit] = useState<"mg" | "tablet">("tablet")
  const [logging, setLogging] = useState<string | null>(null)

  const load = useCallback(async (q = filter, cat = activeCategory) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (q) params.set("filter", q)
      if (cat) params.set("category", cat)
      const res = await fetch(`/api/medications${params.toString() ? `?${params}` : ""}`)
      const data = await res.json()
      if (data.error) setError(data.error)
      setItems(data.items ?? [])
    } catch {
      setError("Failed to load")
    } finally {
      setLoading(false)
    }
  }, [filter, activeCategory])

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Today's doses decide which of the phone's later dose alarms still ring,
  // so an edited or deleted one has to reach them.
  const doseChanged = () => { load(); resyncNotifications().catch(() => {}) }

  async function logDose(name: string) {
    const clean = name.trim()
    if (!clean) return
    setLogging(clean)
    try {
      // A picked time is today's; a time still ahead of the clock means the
      // dose crossed midnight (23:50 logged at 00:10) and was yesterday.
      let takenAt: string | undefined
      if (doseTime) {
        const [h, m] = doseTime.split(":").map(Number)
        const d = new Date(); d.setHours(h, m, 0, 0)
        if (d.getTime() > Date.now() + 5 * 60_000) d.setDate(d.getDate() - 1)
        takenAt = d.toISOString()
      }
      const amount = doseAmount.trim() ? Number(doseAmount.replace(",", ".")) : null
      const res = await fetch("/api/medications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: clean,
          minutesAgo: doseMinutesAgo,
          takenAt,
          // Only sent when the user typed one — otherwise the server reads a
          // dose off the label, so "Atarax - half" still records ½ tablet.
          ...(amount && Number.isFinite(amount) && amount > 0 ? { doseAmount: amount, doseUnit } : {}),
        }),
      })
      if (res.ok) {
        setDoseName("")
        setDoseMinutesAgo(0)
        setDoseTime("")
        setDoseAmount("")
        await load()
        resyncNotifications().catch(() => {})
      } else {
        setError("Couldn't log that dose — try again.")
      }
    } catch {
      setError("Couldn't log that dose — try again.")
    } finally {
      setLogging(null)
    }
  }

  async function handleSync() {
    setSyncing(true)
    try {
      const res = await fetch("/api/sync/oura", { method: "POST" })
      const data = await res.json()
      if (data.success) await load()
    } finally {
      setSyncing(false)
    }
  }

  function switchCategory(cat: string) {
    setActiveCategory(cat)
    load(filter, cat)
  }

  function startRename(uuids: string[], manualIds: string[], current: string) {
    setRenaming({ uuids, manualIds, current })
    setRenameValue(current)
  }

  async function submitRename() {
    if (!renaming || !renameValue.trim()) { setRenaming(null); return }
    setRenameSaving(true)
    try {
      // A merged group covers several Oura tag types — the new name applies
      // to all of them so they stay together. Manual doses have no tag type
      // ("manual" is a shared marker, and an alias on it once renamed every
      // manually logged dose at once), so their rows are renamed directly.
      const name = renameValue.trim()
      const ops = renaming.uuids
        .filter(uuid => uuid !== "manual")
        .map(uuid =>
          fetch("/api/tag-aliases", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tagTypeUuid: uuid, name }),
          })
        )
      if (renaming.manualIds.length > 0) {
        ops.push(fetch("/api/medications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ renameIds: renaming.manualIds, renameTo: name }),
        }))
      }
      await Promise.all(ops)
      setRenaming(null)
      await load()
    } finally {
      setRenameSaving(false)
    }
  }

  // Computed values
  const counts = items.reduce<Record<string, number>>((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + 1
    return acc
  }, {})

  const unnamedTypeCount = new Set(
    items.filter(i => !i.tagName && i.tags[0]).map(i => i.tags[0])
  ).size

  // By-date grouping
  const byDay = items.reduce<Record<string, TagItem[]>>((acc, item) => {
    acc[item.day] = [...(acc[item.day] ?? []), item]
    return acc
  }, {})
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a))

  // By-type grouping
  const groups = buildGroups(items)

  // Quick-log chips: the meds and supplements this user actually takes, most
  // recently logged first. Drinks are excluded — those belong to Intake.
  const recentNames = [...new Set(
    items
      .filter(i => i.tagName && i.category !== "Drinks")
      .map(i => i.tagName as string)
  )].slice(0, 8)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <CraftedGlyph icon={Pill} emoji="💊" className="h-6 w-6" emojiClassName="text-2xl" />
            <span className="original-only">Tag Log</span>
            <span className="crafted-only inline">Medications</span>
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            <span className="original-only">Medications, vitamins &amp; drinks logged via Oura Ring tags</span>
            <span className="crafted-only inline">Medications, vitamins, and drinks</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Filter…"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              onKeyDown={e => e.key === "Enter" && load(filter, activeCategory)}
              className="h-8 pl-8 pr-3 text-sm rounded-lg border border-border bg-secondary/50 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 w-36"
            />
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 h-8 px-3 text-sm rounded-lg bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing…" : "Sync"}
          </button>
        </div>
      </div>

      {/* View toggle + category tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {CATEGORIES.map(cat => {
            const count = cat.id ? (counts[cat.id] ?? 0) : items.length
            return (
              <button
                key={cat.id}
                onClick={() => switchCategory(cat.id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all border",
                  activeCategory === cat.id
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-secondary/50 text-muted-foreground border-border hover:text-foreground hover:border-primary/30"
                )}
              >
                <MedCategoryGlyph category={cat.id} emoji={cat.emoji} />
                {cat.label}
                {count > 0 && (
                  <span className={cn(
                    "text-[10px] rounded-full px-1.5 py-0.5 leading-none",
                    activeCategory === cat.id ? "bg-primary-foreground/20 text-primary-foreground" : "bg-secondary text-muted-foreground"
                  )}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* View mode toggle */}
        <div className="flex items-center rounded-lg border border-border bg-secondary/30 p-0.5 gap-0.5 shrink-0">
          <button
            onClick={() => setViewMode("type")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all",
              viewMode === "type" ? "bg-background shadow text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Tag className="h-3 w-3" />
            By Type
          </button>
          <button
            onClick={() => setViewMode("date")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all",
              viewMode === "date" ? "bg-background shadow text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CalendarDays className="h-3 w-3" />
            By Date
          </button>
        </div>
      </div>

      {/* What you're meant to take today, and whether it happened */}
      <MedScheduleCard onDoseLogged={() => load()} />

      {/* Log a dose — the app no longer depends on the ring to know about meds */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-3 pb-3 space-y-2.5">
          {/* Wraps. Four chips plus a native time input — which has a large
              intrinsic width and will not shrink — squeezed the label to one
              word per line at phone width: "Log / a / dose". */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5">
              <CraftedGlyph icon={Pill} emoji="💊" className="h-3.5 w-3.5" />
              Log a dose
            </p>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {[[0, "now"], [30, "30m ago"], [60, "1h ago"], [180, "3h ago"]].map(([mins, label]) => (
                <button
                  key={mins}
                  onClick={() => { setDoseMinutesAgo(mins as number); setDoseTime("") }}
                  className={cn(
                    "px-2 py-0.5 rounded-md text-[10px] transition-colors",
                    !doseTime && doseMinutesAgo === mins
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
              <input
                type="time"
                value={doseTime}
                onChange={e => setDoseTime(e.target.value)}
                aria-label="Exact time the dose was taken"
                className={cn(
                  "rounded-md border bg-background px-1.5 py-0.5 text-[10px] outline-none transition-colors",
                  doseTime ? "border-primary text-foreground" : "border-border text-muted-foreground",
                )}
              />
            </div>
          </div>

          {/* One tap for anything already logged before */}
          {recentNames.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {recentNames.map(name => (
                <button
                  key={name}
                  onClick={() => logDose(name)}
                  disabled={logging !== null}
                  className="px-2.5 py-1 rounded-lg border border-border bg-card text-xs hover:border-primary/50 hover:bg-secondary/50 transition-colors disabled:opacity-50"
                >
                  {logging === name ? "…" : `+ ${name}`}
                </button>
              ))}
            </div>
          )}

          {/* How much. Left blank, a dose written into the name is used
              instead — "Atarax - half" records ½ tablet either way. */}
          <div className="flex items-center gap-1.5">
            <input
              value={doseAmount}
              onChange={e => setDoseAmount(e.target.value)}
              inputMode="decimal"
              placeholder="Dose (optional)"
              aria-label="Dose amount"
              className="w-28 rounded-lg border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            />
            <div className="flex rounded-lg border border-border overflow-hidden">
              {(["tablet", "mg"] as const).map(u => (
                <button
                  key={u}
                  onClick={() => setDoseUnit(u)}
                  className={cn(
                    "px-2 py-1.5 text-[10px] transition-colors",
                    doseUnit === u ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground",
                  )}
                >
                  {u === "tablet" ? "tablets" : "mg"}
                </button>
              ))}
            </div>
            {!doseAmount.trim() && parseDose(doseName) && (
              <span className="text-[10px] text-muted-foreground">
                reads {formatDose(parseDose(doseName)!.amount, parseDose(doseName)!.unit)} from the name
              </span>
            )}
          </div>

          <div className="flex gap-1.5">
            <input
              value={doseName}
              onChange={e => setDoseName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") logDose(doseName) }}
              placeholder="Anything else — e.g. Frontin"
              className="flex-1 rounded-lg border bg-background px-3 py-1.5 text-xs outline-none focus:border-primary"
            />
            <button
              onClick={() => logDose(doseName)}
              disabled={!doseName.trim() || logging !== null}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium disabled:opacity-40"
            >
              Log
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Unnamed tags prompt */}
      {unnamedTypeCount > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="pt-3 pb-3">
            <p className="text-xs text-amber-400">
              <span className="font-semibold">{unnamedTypeCount} unnamed {unnamedTypeCount === 1 ? "medication" : "medications"}</span>
              {" "}— tap the pencil to name {unnamedTypeCount === 1 ? "it" : "them"}. Naming one names every entry of that kind.
            </p>
          </CardContent>
        </Card>
      )}

      {error && (
        <Card className="border-yellow-500/30 bg-yellow-500/5">
          <CardContent className="pt-3 pb-3 text-sm text-yellow-400">
            {error.includes("tag") || error.includes("scope")
              ? "Tag scope not granted yet. Re-connect your Oura Ring in Settings to enable tag sync."
              : error}
          </CardContent>
        </Card>
      )}

      {!error && items.length === 0 && !loading && (
        <Card className="border-dashed">
          <CardContent className="pt-8 pb-8 text-center space-y-2">
            <p className="flex justify-center">
              <CraftedGlyph icon={Pill} emoji="💊" className="h-10 w-10" emojiClassName="text-4xl" />
            </p>
            <p className="text-sm text-muted-foreground">No tags found yet.</p>
            <p className="text-xs text-muted-foreground/60">
              <span className="original-only">Log tags in your Oura app (e.g. &quot;Vitamin D&quot;, &quot;Coffee&quot;), then click Sync above.</span>
              <span className="crafted-only inline">Log a dose above, or sync tags from a connected device (e.g. &quot;Vitamin D&quot;, &quot;Coffee&quot;).</span>
            </p>
          </CardContent>
        </Card>
      )}

      {loading && (
        <div className="space-y-3 animate-pulse">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-xl border border-border bg-card p-4 flex items-center gap-3">
              <div className="h-8 w-8 rounded-full bg-secondary shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-4 bg-secondary rounded w-1/3" />
                <div className="h-3 bg-secondary rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── By Type view ── */}
      {!loading && viewMode === "type" && groups.length > 0 && (
        <div className="space-y-3">
          {groups.map(group => (
            <TypeCard
              key={group.key}
              group={group}
              onRename={startRename}
              onChanged={doseChanged}
            />
          ))}
          <p className="text-[10px] text-muted-foreground/50 px-1 pt-1">{PHARMA_DISCLAIMER}</p>
        </div>
      )}

      {/* ── By Date view ── */}
      {!loading && viewMode === "date" && (
        <div className="space-y-8">
          {days.map(day => {
            const dayItems = byDay[day]
            const byCat = dayItems.reduce<Record<string, TagItem[]>>((acc, item) => {
              acc[item.category] = [...(acc[item.category] ?? []), item]
              return acc
            }, {})
            const catOrder = ["Medications", "Vitamins", "Drinks", "General"]
            const presentCats = catOrder.filter(c => byCat[c]?.length)

            return (
              <div key={day}>
                <p className="text-xs font-semibold text-muted-foreground/60 uppercase tracking-widest mb-3">
                  {format(new Date(day + "T12:00:00"), "EEEE, MMMM d")}
                </p>
                <div className="space-y-4">
                  {presentCats.map(cat => (
                    <div key={cat}>
                      {!activeCategory && (
                        <p className="text-xs font-medium text-muted-foreground/50 mb-1.5 flex items-center gap-1.5 pl-1">
                          <MedCategoryGlyph category={cat} emoji={CATEGORIES.find(c => c.id === cat)?.emoji ?? "🏷️"} />
                          {cat}
                        </p>
                      )}
                      <div className="space-y-2">
                        {byCat[cat].map(item => (
                          <Card key={item.id} className="border-border/50">
                            <CardContent className="pt-3 pb-3 flex items-start gap-3">
                              <div className={cn(
                                "mt-0.5 h-8 w-8 rounded-full flex items-center justify-center shrink-0 border text-lg leading-none",
                                CATEGORY_BG[item.category] ?? "bg-primary/10 text-primary border-primary/20"
                              )}>
                                <MedCategoryGlyph category={item.category} emoji={item.emoji} className="h-4 w-4" emojiClassName="text-lg leading-none" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className={cn("text-sm font-semibold leading-snug", !item.tagName && "text-amber-400/80 italic")}>
                                    {item.tagName ?? "Unnamed tag"}
                                  </p>
                                  {item.tags[0] && (
                                    <button
                                      onClick={() => startRename(
                                        [item.tags[0]],
                                        items.filter(i => i.id.startsWith("manual_") && i.tagName === item.tagName).map(i => i.id),
                                        item.tagName ?? "",
                                      )}
                                      className="flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground/40 hover:text-primary hover:bg-primary/10 active:bg-primary/20 transition-colors shrink-0"
                                      title={`Rename every "${item.tagName ?? "unnamed"}" entry`}
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                                {item.text && item.text !== item.tagName && (
                                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                                    {item.text}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0 mt-0.5 flex-wrap justify-end">
                                <MedEntryControls entry={item} onChanged={doseChanged} />
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Rename modal */}
      {renaming && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={e => { if (e.target === e.currentTarget) setRenaming(null) }}
        >
          <div className="w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl p-5 space-y-4">
            <div>
              <h3 className="font-semibold text-base">Name this tag type</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Renames all entries across all days{renaming.uuids.length > 1 ? ` (${renaming.uuids.length} merged tag types)` : ""}.
              </p>
            </div>
            <input
              autoFocus
              value={renameValue}
              onChange={e => setRenameValue(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") submitRename(); if (e.key === "Escape") setRenaming(null) }}
              placeholder="e.g. Vitamin D, Coffee, Ibuprofen…"
              className="w-full text-sm bg-secondary/60 border border-border rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary/50"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setRenaming(null)}
                className="flex-1 h-11 rounded-xl border border-border text-sm text-muted-foreground hover:bg-secondary/50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={submitRename}
                disabled={renameSaving || !renameValue.trim()}
                className="flex-1 h-11 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {renameSaving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
