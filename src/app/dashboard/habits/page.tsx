"use client"

import { useEffect, useRef, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Flame, Plus, Check, Trash2, Trophy, CheckCircle2, RotateCcw, X, Zap, Bell, AlertTriangle, Pencil, Archive, ArchiveRestore, SkipForward, Palmtree, Pill, Leaf, CloudRain, Sprout, CheckSquare } from "lucide-react"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { cn } from "@/lib/utils"
import { computeBestStreak, computeCompletionRate } from "@/lib/streak"
import { WEEKDAY_SHORT, isScheduledOn, makeOffDay } from "@/lib/habit-schedule"
import { format, subDays } from "date-fns"
import { resyncNotifications } from "@/lib/native/notifications"
import { RelevantPatterns } from "@/components/insights/RelevantPatterns"

// Google Play forbids external purchase links inside the app, so /pricing
// redirects to the dashboard there — an upsell button would just dead-end.
function isAndroidApp(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("Emergenthealth-Capacitor")
}

interface Habit {
  id: string
  name: string
  description: string | null
  icon: string | null
  color: string
  streak: number
  streakUnit?: "days" | "weeks"
  completedToday: boolean
  completions: { date: string }[]
  skips?: { date: string; reason: string | null }[]
  skippedToday?: boolean
  skipReason?: string | null
  /** Whether the schedule asks for it today (off-days are neither done nor missed). */
  dueToday?: boolean
  scheduledToday?: boolean
  scheduleDays?: number[]
  timesPerWeek?: number | null
  scheduleLabel?: string | null
  isArchived?: boolean
  reminderTime: string | null
  /** When the habit was made — a habit is not judged on days before it existed. */
  createdAt?: string | null
}

/** What the create/edit form hands back. */
interface HabitDraft {
  name: string
  type: "habit" | "medication" | "vitamin"
  dose: string
  color: string
  reminderTime: string
  scheduleMode: "daily" | "weekdays" | "custom" | "weekly"
  scheduleDays: number[]
  timesPerWeek: number
}

const EMPTY_DRAFT: HabitDraft = {
  name: "", type: "habit", dose: "", color: "#6366f1", reminderTime: "",
  scheduleMode: "daily", scheduleDays: [1, 3, 5], timesPerWeek: 3,
}

function draftFromHabit(h: Habit): HabitDraft {
  const days = h.scheduleDays ?? []
  const isWeekdays = days.length === 5 && [1, 2, 3, 4, 5].every(d => days.includes(d))
  return {
    name: h.name,
    type: h.icon === "💊" ? "medication" : h.icon === "🌿" ? "vitamin" : "habit",
    dose: h.description ?? "",
    color: h.color,
    reminderTime: h.reminderTime ?? "",
    scheduleMode: h.timesPerWeek != null ? "weekly" : days.length === 0 ? "daily" : isWeekdays ? "weekdays" : "custom",
    scheduleDays: days.length ? days : [1, 3, 5],
    timesPerWeek: h.timesPerWeek ?? 3,
  }
}

/** The wire shape for POST /api/habits and PATCH /api/habits/:id. */
function payloadFromDraft(d: HabitDraft) {
  const icon = d.type === "medication" ? "💊" : d.type === "vitamin" ? "🌿" : null
  return {
    name: d.name.trim(),
    color: d.type === "medication" ? "#ef4444" : d.type === "vitamin" ? "#22c55e" : d.color,
    icon,
    description: d.dose.trim() || null,
    reminderTime: d.reminderTime || null,
    scheduleDays: d.scheduleMode === "weekdays" ? [1, 2, 3, 4, 5] : d.scheduleMode === "custom" ? d.scheduleDays : [],
    timesPerWeek: d.scheduleMode === "weekly" ? d.timesPerWeek : null,
  }
}

const SKIP_REASONS = ["Rest day", "Sick", "Travelling", "No time", "Other"]

interface RoutineHabit {
  id: string
  name: string
  color: string
}

interface Routine {
  id: string
  name: string
  emoji: string
  habits: RoutineHabit[]
  completedCount: number
  totalCount: number
  allDone: boolean
}

function localDateStr(d: Date = new Date()): string {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-")
}

const COLORS = [
  "#6366f1","#22c55e","#f59e0b","#ef4444",
  "#8b5cf6","#06b6d4","#ec4899","#14b8a6",
]

const TEMPLATES = [
  { emoji: "⭐", name: "Morning Routine" },
  { emoji: "🌙", name: "Evening Routine" },
  { emoji: "💪", name: "Workout Prep" },
  { emoji: "🧘", name: "Mindfulness" },
]

const MILESTONES: Record<number, string> = {
  7:   "One Week! 🔥",
  14:  "Two Weeks! ⚡",
  30:  "One Month! 🌟",
  60:  "Two Months! 💎",
  100: "100 Days! 🏆",
  365: "One Year! 👑",
}
const MILESTONE_VALUES = Object.keys(MILESTONES).map(Number)

interface MilestoneState {
  habitName: string
  streak: number
}

function MilestoneBanner({ milestone, onDismiss }: { milestone: MilestoneState; onDismiss: () => void }) {
  const label = MILESTONES[milestone.streak] ?? `${milestone.streak} Day Streak!`
  // Confetti dots — deterministic positions via seeded index
  const dots = Array.from({ length: 18 }, (_, i) => ({
    left: `${(i * 5.5 + 3) % 100}%`,
    top: `${(i * 7 + 10) % 80}%`,
    color: ["#fbbf24","#f472b6","#34d399","#60a5fa","#a78bfa","#fb923c"][i % 6],
    delay: `${(i * 0.11).toFixed(2)}s`,
    size: i % 3 === 0 ? 8 : i % 3 === 1 ? 5 : 6,
  }))

  return (
    <>
      <style>{`
        @keyframes milestone-drop {
          0%   { opacity: 0; transform: translateY(-32px) scale(0.92); }
          60%  { opacity: 1; transform: translateY(4px) scale(1.02); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes confetti-fall {
          0%   { transform: translateY(-10px) rotate(0deg); opacity: 1; }
          80%  { opacity: 1; }
          100% { transform: translateY(60px) rotate(360deg); opacity: 0; }
        }
        @keyframes milestone-pulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(251,191,36,0); }
          50%       { box-shadow: 0 0 28px 6px rgba(251,191,36,0.28); }
        }
        .milestone-banner {
          animation: milestone-drop 0.45s cubic-bezier(0.34,1.56,0.64,1) both,
                     milestone-pulse 2s ease-in-out 0.5s infinite;
        }
        .confetti-dot {
          animation: confetti-fall 1.8s ease-in forwards;
        }
      `}</style>
      <div
        style={{ top: "calc(1rem + env(safe-area-inset-top))" }}
        className="milestone-banner fixed left-1/2 z-[100] w-[min(480px,calc(100vw-2rem))] -translate-x-1/2 cursor-pointer select-none overflow-hidden rounded-2xl border border-amber-400/60 bg-[#0f0a00] px-6 py-4 shadow-2xl"
        onClick={onDismiss}
        role="status"
        aria-live="polite"
      >
        {/* confetti dots */}
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {dots.map((d, i) => (
            <span
              key={i}
              className="confetti-dot absolute rounded-full"
              style={{
                left: d.left,
                top: d.top,
                width: d.size,
                height: d.size,
                background: d.color,
                animationDelay: d.delay,
              }}
            />
          ))}
        </div>

        {/* content */}
        <div className="relative flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-3xl leading-none ring-1 ring-amber-400/40">
            <CraftedGlyph icon={Flame} emoji="🔥" className="h-7 w-7 text-amber-400" emojiClassName="text-3xl" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-400/80">
              Streak Milestone
            </p>
            <p className="mt-0.5 truncate text-lg font-black text-white leading-tight">
              {milestone.habitName}
            </p>
            <p className="mt-0.5 text-sm font-bold text-amber-300">
              {label}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-4xl font-black text-amber-400 leading-none tabular-nums">
              {milestone.streak}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-400/60">days</span>
          </div>
        </div>

        {/* dismiss hint */}
        <p className="relative mt-2 text-center text-[10px] text-white/30">tap to dismiss</p>
      </div>
    </>
  )
}

function SchedulePicker({ draft, onChange }: { draft: HabitDraft; onChange: (patch: Partial<HabitDraft>) => void }) {
  const modes: { value: HabitDraft["scheduleMode"]; label: string }[] = [
    { value: "daily", label: "Every day" },
    { value: "weekdays", label: "Weekdays" },
    { value: "custom", label: "Pick days" },
    { value: "weekly", label: "Times a week" },
  ]
  // Monday first, the way the week reads; values stay 0 = Sunday underneath.
  const order = [1, 2, 3, 4, 5, 6, 0]
  return (
    <div>
      <Label className="text-xs mb-2 block">How often</Label>
      <div className="grid grid-cols-4 gap-1.5">
        {modes.map(m => (
          <button key={m.value} type="button" onClick={() => onChange({ scheduleMode: m.value })}
            className={cn("py-1.5 rounded-lg border text-[11px] font-medium transition-colors",
              draft.scheduleMode === m.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-muted-foreground")}>
            {m.label}
          </button>
        ))}
      </div>
      {draft.scheduleMode === "custom" && (
        <div className="flex gap-1 mt-2">
          {order.map(d => {
            const on = draft.scheduleDays.includes(d)
            return (
              <button key={d} type="button"
                onClick={() => onChange({ scheduleDays: on ? draft.scheduleDays.filter(x => x !== d) : [...draft.scheduleDays, d].sort() })}
                className={cn("flex-1 py-1.5 rounded-lg border text-[11px] font-medium transition-colors",
                  on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:border-muted-foreground")}>
                {WEEKDAY_SHORT[d]}
              </button>
            )
          })}
        </div>
      )}
      {draft.scheduleMode === "weekly" && (
        <div className="flex items-center gap-1.5 mt-2">
          {[1, 2, 3, 4, 5, 6].map(n => (
            <button key={n} type="button" onClick={() => onChange({ timesPerWeek: n })}
              className={cn("h-8 w-8 rounded-lg border text-xs font-medium tabular-nums transition-colors",
                draft.timesPerWeek === n ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:border-muted-foreground")}>
              {n}
            </button>
          ))}
          <span className="text-[11px] text-muted-foreground ml-1">times a week, any days</span>
        </div>
      )}
      {draft.scheduleMode === "custom" && draft.scheduleDays.length === 0 && (
        <p className="text-[11px] text-amber-400 mt-1">Pick at least one day, or it becomes daily.</p>
      )}
    </div>
  )
}

/** One form for creating and editing — the fields are the same, only the verb changes. */
function HabitForm({ initial, submitLabel, saving, onSubmit }: {
  initial: HabitDraft
  submitLabel: string
  saving: boolean
  onSubmit: (draft: HabitDraft) => void
}) {
  const [draft, setDraft] = useState<HabitDraft>(initial)
  const patch = (p: Partial<HabitDraft>) => setDraft(d => ({ ...d, ...p }))
  return (
    <form onSubmit={e => { e.preventDefault(); if (draft.name.trim()) onSubmit(draft) }} className="space-y-4">
      <div>
        <Label className="text-xs mb-2 block">Type</Label>
        <div className="flex gap-2">
          {([
            ["habit", "✅", CheckSquare, "Habit"],
            ["medication", "💊", Pill, "Medication"],
            ["vitamin", "🌿", Leaf, "Vitamin"],
          ] as const).map(([val, emoji, icon, label]) => (
            <button key={val} type="button" onClick={() => patch({ type: val })}
              className={cn("flex-1 py-1.5 rounded-lg border text-xs font-medium transition-colors inline-flex items-center justify-center gap-1",
                draft.type === val ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-muted-foreground"
              )}>
              <CraftedGlyph icon={icon} emoji={emoji} className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <Label>Name</Label>
        <Input className="mt-1" placeholder={draft.type === "medication" ? "Vitamin D, Metformin…" : draft.type === "vitamin" ? "Omega-3, Magnesium…" : "Morning run"} value={draft.name}
          onChange={e => patch({ name: e.target.value })} autoFocus />
      </div>
      {(draft.type === "medication" || draft.type === "vitamin") && (
        <div>
          <Label>Dose <span className="text-muted-foreground font-normal text-xs">(optional)</span></Label>
          <Input className="mt-1" placeholder="e.g. 500mg, 2 capsules" value={draft.dose}
            onChange={e => patch({ dose: e.target.value })} />
        </div>
      )}
      {draft.type === "habit" && (
        <div>
          <Label>Color</Label>
          <div className="flex gap-2 mt-2 flex-wrap">
            {COLORS.map(c => (
              <button key={c} type="button" onClick={() => patch({ color: c })}
                className="h-7 w-7 rounded-full border-2 transition-transform"
                style={{ backgroundColor: c, borderColor: draft.color===c?"white":"transparent", transform: draft.color===c?"scale(1.15)":"scale(1)" }} />
            ))}
          </div>
        </div>
      )}
      <SchedulePicker draft={draft} onChange={patch} />
      <div>
        <Label>Reminder <span className="text-muted-foreground font-normal text-xs">(optional)</span></Label>
        <input type="time" value={draft.reminderTime} onChange={e => patch({ reminderTime: e.target.value })}
          className="mt-1 bg-secondary/50 border border-border rounded-lg px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 w-full" />
        <p className="text-[11px] text-muted-foreground mt-1">A notification at this time on days it&apos;s due, if not done yet</p>
      </div>
      <Button type="submit" className="w-full" disabled={saving || !draft.name.trim()}>
        {saving ? "Saving…" : submitLabel}
      </Button>
    </form>
  )
}

function HeatmapRow({ habit, days, onToggleDay }: { habit: Habit; days: Date[]; onToggleDay?: (day: string, done: boolean) => void }) {
  const doneSet = new Set(habit.completions.map(c => c.date?.split("T")[0]))
  const skipSet = new Set((habit.skips ?? []).map(s => s.date?.split("T")[0]))
  const schedule = { scheduleDays: habit.scheduleDays ?? [], timesPerWeek: habit.timesPerWeek ?? null }
  const todayStr = localDateStr()
  const created = habit.createdAt ? localDateStr(new Date(habit.createdAt)) : null
  return (
    <div className="flex gap-0.5">
      {days.map((d, i) => {
        const str = localDateStr(d)
        const done = doneSet.has(str)
        const skipped = skipSet.has(str)
        const off = !isScheduledOn(schedule, str)
        const beforeStart = created != null && str < created
        const isToday = str === todayStr
        const label = done ? "done" : skipped ? "skipped" : off ? "not scheduled" : beforeStart ? "before this habit" : "not done"
        // Each square is a button: a day forgotten yesterday can be fixed
        // here rather than lost, which is the difference between a tracker
        // and a scoreboard.
        return (
          <button key={i} type="button"
            disabled={!onToggleDay || beforeStart}
            onClick={() => onToggleDay?.(str, !done)}
            aria-label={`${format(d, "MMM d")}: ${label}`}
            className="h-3 flex-1 rounded-[2px] transition-all disabled:cursor-default"
            style={{
              backgroundColor: done ? habit.color : skipped ? "transparent" : "var(--secondary)",
              backgroundImage: skipped ? `repeating-linear-gradient(45deg, ${habit.color}66 0 2px, transparent 2px 4px)` : undefined,
              opacity: done ? 1 : isToday ? 0.55 : off || beforeStart ? 0.15 : 0.35,
              outline: isToday ? `1.5px solid ${done ? habit.color : "var(--border)"}` : undefined,
              outlineOffset: "1px",
            }}
            title={`${format(d,"MMM d")}: ${label}`}
          />
        )
      })}
    </div>
  )
}

function RoutinesSection({ habits, onRefreshHabits }: { habits: Habit[]; onRefreshHabits: () => void }) {
  const [routines, setRoutines] = useState<Routine[]>([])
  const [loadingRoutines, setLoadingRoutines] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [completing, setCompleting] = useState<string | null>(null)
  const [formName, setFormName] = useState("")
  const [formEmoji, setFormEmoji] = useState("⭐")
  const [formHabitIds, setFormHabitIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function loadRoutines() {
    try {
      const res = await fetch("/api/routines")
      if (res.ok) setRoutines(await res.json())
    } catch { /* routines are secondary — the habits list still renders */ }
    finally { setLoadingRoutines(false) }
  }

  useEffect(() => { loadRoutines() }, [])

  function applyTemplate(t: { emoji: string; name: string }) {
    setFormEmoji(t.emoji)
    setFormName(t.name)
  }

  function toggleHabitSelection(id: string) {
    setFormHabitIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  async function createRoutine(e: React.FormEvent) {
    e.preventDefault()
    if (!formName.trim()) return
    setSaving(true)
    const res = await fetch("/api/routines", {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editingId ?? undefined, name: formName, emoji: formEmoji, habitIds: formHabitIds }),
    })
    if (res.ok) {
      setFormName(""); setFormEmoji("⭐"); setFormHabitIds([]); setShowForm(false); setEditingId(null)
      await loadRoutines()
    }
    setSaving(false)
  }

  function editRoutine(r: Routine) {
    setEditingId(r.id)
    setFormName(r.name)
    setFormEmoji(r.emoji)
    setFormHabitIds(r.habits.map(h => h.id))
    setShowForm(true)
  }

  async function completeRoutine(id: string) {
    setCompleting(id)
    await fetch(`/api/routines/${id}/complete`, { method: "POST" })
    await loadRoutines()
    onRefreshHabits()
    setCompleting(null)
  }

  // Two-tap delete: the first tap arms it, a second within 4s confirms. Enough
  // friction to survive a mis-tap without a full modal for something you can
  // rebuild in seconds (unlike a habit, this discards no history).
  async function deleteRoutine(id: string) {
    if (confirmDelete !== id) {
      setConfirmDelete(id)
      if (confirmTimer.current) clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmDelete(null), 4000)
      return
    }
    if (confirmTimer.current) clearTimeout(confirmTimer.current)
    setConfirmDelete(null)
    await fetch("/api/routines", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    })
    await loadRoutines()
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Routines</h2>
        <Button size="sm" variant="outline" className="h-7 gap-1 text-xs shrink-0" onClick={() => { setEditingId(null); setFormName(""); setFormEmoji("⭐"); setFormHabitIds([]); setShowForm(v => !v) }}>
          <Plus className="h-3.5 w-3.5" /> New routine
        </Button>
      </div>

      {showForm && (
        <Card className="border-dashed">
          <CardContent className="pt-4 pb-4 space-y-4">
            <div>
              <p className="text-xs text-muted-foreground mb-2">Templates</p>
              <div className="flex flex-wrap gap-2">
                {TEMPLATES.map(t => (
                  <button key={t.name} type="button" onClick={() => applyTemplate(t)}
                    className={cn(
                      "text-xs px-2.5 py-1 rounded-full border transition-colors",
                      formName === t.name && formEmoji === t.emoji
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border hover:border-muted-foreground"
                    )}>
                    {t.emoji} {t.name}
                  </button>
                ))}
              </div>
            </div>
            <form onSubmit={createRoutine} className="space-y-4">
              <div className="flex gap-2">
                <div className="w-16">
                  <Label className="text-xs">Emoji</Label>
                  <Input className="mt-1 text-center text-lg px-1" value={formEmoji}
                    onChange={e => setFormEmoji(e.target.value)} maxLength={2} />
                </div>
                <div className="flex-1">
                  <Label className="text-xs">Name</Label>
                  <Input className="mt-1" placeholder="Morning Routine" value={formName}
                    onChange={e => setFormName(e.target.value)} autoFocus />
                </div>
              </div>
              {habits.length > 0 && (
                <div>
                  <Label className="text-xs">Habits to include</Label>
                  <div className="mt-2 space-y-1.5 max-h-44 overflow-y-auto">
                    {habits.map(h => (
                      <label key={h.id} className="flex items-center gap-2.5 cursor-pointer group">
                        <input type="checkbox" checked={formHabitIds.includes(h.id)}
                          onChange={() => toggleHabitSelection(h.id)} className="rounded" />
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: h.color }} />
                        <span className="text-sm group-hover:text-foreground text-muted-foreground transition-colors">{h.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="flex-1" disabled={saving || !formName.trim()}>
                  {saving ? "Saving…" : editingId ? "Save routine" : "Create routine"}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => { setShowForm(false); setEditingId(null) }}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {loadingRoutines ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[...Array(2)].map((_, i) => (
            <Card key={i}><CardContent className="py-3">
              <div className="h-4 bg-secondary rounded animate-pulse w-28 mb-2" />
              <div className="h-3 bg-secondary rounded animate-pulse w-16" />
            </CardContent></Card>
          ))}
        </div>
      ) : routines.length === 0 && !showForm ? (
        <p className="text-xs text-muted-foreground text-center py-4">
          No routines yet — create one to complete multiple habits at once.
        </p>
      ) : routines.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {routines.map(routine => (
            <Card key={routine.id}
              className={cn("transition-all", routine.allDone && routine.totalCount > 0 ? "border-green-500/40 bg-green-500/[0.04]" : "")}>
              <CardContent className="py-3 px-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-base leading-none">{routine.emoji}</span>
                      <p className="font-semibold text-sm truncate">{routine.name}</p>
                      {routine.allDone && routine.totalCount > 0 && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {routine.allDone && routine.totalCount > 0 ? "Completed!" : `${routine.completedCount}/${routine.totalCount} habits done`}
                    </p>
                    {routine.habits.length > 0 && (
                      <div className="flex gap-1 mt-1.5 flex-wrap">
                        {routine.habits.slice(0, 5).map(h => (
                          <span key={h.id} className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: h.color }} />
                            {h.name}
                          </span>
                        ))}
                        {routine.habits.length > 5 && <span className="text-[10px] text-muted-foreground">+{routine.habits.length - 5} more</span>}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => editRoutine(routine)} aria-label={`Edit ${routine.name}`}
                      className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => deleteRoutine(routine.id)}
                      aria-label={confirmDelete === routine.id ? `Confirm deleting ${routine.name}` : `Delete ${routine.name}`}
                      className={cn(
                        "transition-colors p-1 rounded-md",
                        confirmDelete === routine.id
                          ? "text-destructive bg-destructive/15"
                          : "text-muted-foreground hover:text-destructive"
                      )}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <Button size="sm"
                      variant={routine.allDone && routine.totalCount > 0 ? "outline" : "default"}
                      className="h-7 text-xs gap-1"
                      disabled={completing === routine.id || routine.totalCount === 0}
                      onClick={() => completeRoutine(routine.id)}>
                      {completing === routine.id
                        ? <RotateCcw className="h-3 w-3 animate-spin" />
                        : routine.allDone && routine.totalCount > 0
                          ? <><Check className="h-3 w-3" /> Done</>
                          : "Complete all"}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function HabitCard({ habit, days28, onToggle, onToggleDay, onSkip, onUnskip, onDelete, onEdit, onUpdateReminder }: {
  habit: Habit
  days28: Date[]
  onToggle: (h: Habit) => void
  onToggleDay: (h: Habit, day: string, done: boolean) => void
  onSkip: (h: Habit, reason: string | null) => void
  onUnskip: (h: Habit) => void
  onDelete: (h: Habit) => void
  onEdit: (h: Habit) => void
  onUpdateReminder: (id: string, reminderTime: string | null) => void
}) {
  const [showTimePicker, setShowTimePicker] = useState(false)
  const [pendingTime, setPendingTime] = useState(habit.reminderTime ?? "")
  const [savingReminder, setSavingReminder] = useState(false)
  const [skipOpen, setSkipOpen] = useState(false)
  const [skipOther, setSkipOther] = useState("")

  const isMed = habit.icon === "💊" || habit.icon === "🌿"
  const offToday = habit.dueToday === false && !habit.completedToday
  const skipped = habit.skippedToday === true
  const unit = habit.streakUnit === "weeks" ? "wk" : "d"

  async function applyReminder(value: string | null) {
    setSavingReminder(true)
    try {
      await fetch(`/api/habits/${habit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reminderTime: value }),
      })
      onUpdateReminder(habit.id, value)
      // Reschedule the device's alarms right away instead of waiting for the
      // next app foreground. No-ops in a browser.
      resyncNotifications().catch(() => {})
    } finally {
      setSavingReminder(false)
      setShowTimePicker(false)
    }
  }

  function handleTimeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value
    setPendingTime(v)
    if (v) {
      applyReminder(v)
    }
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation()
    setPendingTime("")
    applyReminder(null)
  }

  return (
    <Card className={cn("transition-all",
      habit.completedToday ? "border-green-500/30 bg-green-500/[0.03]" : "",
      skipped ? "border-border/60 bg-secondary/20" : "",
      offToday && !skipped ? "opacity-70" : "")}>
      <CardContent className="py-4 px-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
            {isMed
              ? <CraftedGlyph icon={habit.icon === "🌿" ? Leaf : Pill} emoji={habit.icon ?? "💊"} className="h-4 w-4" emojiClassName="text-base leading-none shrink-0" />
              : <div className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: habit.color }} />
            }
            <div className="min-w-0">
              <p className="font-semibold text-sm">{habit.name}</p>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {habit.description && (
                  <span className="text-xs text-muted-foreground">{habit.description}</span>
                )}
                {/* Streak always shows — it used to disappear entirely on a
                    habit that had a dose written in and a streak of 0. */}
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Flame className="h-3 w-3 text-orange-400" />
                  {habit.description || habit.scheduleLabel ? `${habit.streak}${unit}` : `${habit.streak} ${habit.streakUnit === "weeks" ? "week" : "day"} streak`}
                </span>
                {habit.streak >= 7 && habit.streakUnit !== "weeks" && <Trophy className="h-3 w-3 text-amber-400" />}
                {habit.scheduleLabel && (
                  <span className="text-[10px] text-muted-foreground/80 rounded-full border border-border/60 px-1.5 py-px">{habit.scheduleLabel}</span>
                )}
                {offToday && !skipped && (
                  <span className="text-[10px] text-muted-foreground/70">{habit.timesPerWeek != null ? "week's quota met" : "not today"}</span>
                )}
                {skipped && (
                  <span className="text-[10px] text-amber-400/90">skipped{habit.skipReason ? ` · ${habit.skipReason}` : ""}</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick={() => onEdit(habit)}
              aria-label={`Edit ${habit.name}`}
              className="text-muted-foreground hover:text-foreground transition-colors p-1">
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button onClick={() => onDelete(habit)}
              aria-label={`Delete ${habit.name}`}
              className="text-muted-foreground hover:text-destructive transition-colors p-1">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            {!habit.completedToday && !skipped && (
              <button onClick={() => setSkipOpen(v => !v)}
                aria-label={`Skip ${habit.name} today`}
                title="Skip today"
                className={cn("text-muted-foreground hover:text-amber-400 transition-colors p-1", skipOpen && "text-amber-400")}>
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            )}
            <button onClick={() => skipped ? onUnskip(habit) : onToggle(habit)}
              aria-label={habit.completedToday ? `Mark ${habit.name} as not done` : skipped ? `Unskip ${habit.name}` : `Mark ${habit.name} as done`}
              aria-pressed={habit.completedToday}
              className={`h-9 w-9 rounded-full border-2 flex items-center justify-center transition-all ${
                habit.completedToday ? "bg-green-500 border-green-500 text-white scale-110"
                : skipped ? "border-amber-400/60 text-amber-400"
                : "border-border hover:border-green-500 hover:scale-105"
              }`}>
              {habit.completedToday && <Check className="h-4 w-4" />}
              {skipped && <SkipForward className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        {skipOpen && (
          <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
            <p className="text-[11px] text-muted-foreground mb-1.5">Skip today — the streak holds, the day doesn&apos;t count. Why?</p>
            <div className="flex flex-wrap gap-1.5">
              {SKIP_REASONS.filter(r => r !== "Other").map(r => (
                <button key={r} type="button" onClick={() => { onSkip(habit, r); setSkipOpen(false) }}
                  className="text-xs px-2.5 py-1 rounded-full border border-border text-muted-foreground hover:border-amber-400 hover:text-amber-400 transition-colors">
                  {r}
                </button>
              ))}
              <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); onSkip(habit, skipOther.trim() || null); setSkipOpen(false); setSkipOther("") }}>
                <input value={skipOther} onChange={e => setSkipOther(e.target.value)} placeholder="Other…" maxLength={120}
                  className="h-7 w-28 rounded-full border border-border bg-secondary/50 px-2.5 text-xs" />
                <button type="submit" className="text-xs text-amber-400 px-1.5">Skip</button>
              </form>
              <button type="button" onClick={() => setSkipOpen(false)} className="ml-auto text-muted-foreground hover:text-foreground p-1" aria-label="Cancel"><X className="h-3 w-3" /></button>
            </div>
          </div>
        )}
        <div>
          <div className="flex justify-between text-[9px] text-muted-foreground mb-1">
            <span>4 weeks ago · tap a day to fix it</span><span>Today</span>
          </div>
          <HeatmapRow habit={habit} days={days28} onToggleDay={(day, done) => onToggleDay(habit, day, done)} />
        </div>
        {/* Reminder section */}
        <div className="mt-3 pt-2 border-t border-border/40">
          {habit.reminderTime && !showTimePicker ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-400 border border-amber-500/30">
                <CraftedGlyph icon={Bell} emoji="🔔" className="h-3 w-3" /> {habit.reminderTime}
              </span>
              <button
                onClick={() => { setPendingTime(habit.reminderTime ?? ""); setShowTimePicker(true) }}
                className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                disabled={savingReminder}
              >
                edit
              </button>
              <button
                onClick={handleClear}
                className="ml-auto text-muted-foreground hover:text-destructive transition-colors p-0.5"
                disabled={savingReminder}
                aria-label="Clear reminder"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : !showTimePicker ? (
            <button
              onClick={() => setShowTimePicker(true)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <Bell className="h-3 w-3" />
              <span>Add reminder</span>
            </button>
          ) : null}
          {showTimePicker && (
            <div className="flex items-center gap-2">
              <Bell className="h-3 w-3 text-muted-foreground shrink-0" />
              <input
                type="time"
                value={pendingTime}
                onChange={handleTimeChange}
                autoFocus
                className="bg-secondary/50 border border-border rounded-lg px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                disabled={savingReminder}
              />
              <button
                onClick={() => setShowTimePicker(false)}
                className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                aria-label="Cancel"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function HabitsPage() {
  const [habits, setHabits] = useState<Habit[]>([])
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Habit | null>(null)
  const [archived, setArchived] = useState<Habit[]>([])
  const [showArchived, setShowArchived] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [vacation, setVacation] = useState<{ active: boolean; from: string; until: string } | null>(null)
  const [showVacation, setShowVacation] = useState(false)
  const [vacFrom, setVacFrom] = useState(() => localDateStr())
  const [vacUntil, setVacUntil] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 7); return localDateStr(d)
  })
  const [milestone, setMilestone] = useState<MilestoneState | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Habit | null>(null)
  const [deleting, setDeleting] = useState(false)
  const milestoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function showMilestone(state: MilestoneState) {
    if (milestoneTimerRef.current) clearTimeout(milestoneTimerRef.current)
    setMilestone(state)
    milestoneTimerRef.current = setTimeout(() => setMilestone(null), 4000)
  }

  function dismissMilestone() {
    if (milestoneTimerRef.current) clearTimeout(milestoneTimerRef.current)
    setMilestone(null)
  }

  const days28 = Array.from({ length: 28 }, (_, i) => subDays(new Date(), 27 - i))

  // A failed request used to reject unhandled, leaving the skeletons spinning
  // forever with no way to retry.
  async function loadHabits() {
    try {
      const res = await fetch("/api/habits?archived=1")
      if (!res.ok) throw new Error(String(res.status))
      const all: Habit[] = await res.json()
      setHabits(all.filter(h => !h.isArchived))
      setArchived(all.filter(h => h.isArchived))
      setLoadError(false)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadHabits()
    fetch("/api/habits/vacation").then(r => r.json()).then(v => { if (v.from) setVacation(v) }).catch(() => {})
  }, [])

  async function createHabit(draft: HabitDraft) {
    setSaving(true)
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadFromDraft(draft)),
    })
    if (res.status === 403) {
      const body = await res.json().catch(() => ({}))
      if (body.upgrade) {
        setSaving(false)
        setFormOpen(false)
        setShowUpgradeModal(true)
        return
      }
    }
    setFormOpen(false); setSaving(false)
    loadHabits()
    if (draft.reminderTime) resyncNotifications().catch(() => {})
  }

  async function saveEdit(draft: HabitDraft) {
    if (!editing) return
    setSaving(true)
    await fetch(`/api/habits/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadFromDraft(draft)),
    })
    setSaving(false)
    setEditing(null)
    loadHabits()
    // Schedule or reminder changes move alarms; rebuild them now.
    resyncNotifications().catch(() => {})
  }

  // A past day fixed from the heatmap. Today goes through toggleComplete so
  // the milestone check runs; earlier days just write and refresh.
  async function toggleDay(habit: Habit, day: string, done: boolean) {
    if (day === localDateStr()) return toggleComplete(habit)
    await fetch(`/api/habits/${habit.id}/complete`, {
      method: done ? "POST" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: day }),
    })
    loadHabits()
  }

  async function skipToday(habit: Habit, reason: string | null) {
    await fetch(`/api/habits/${habit.id}/skip`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: localDateStr(), reason }),
    })
    loadHabits()
    resyncNotifications().catch(() => {})
  }

  async function unskipToday(habit: Habit) {
    await fetch(`/api/habits/${habit.id}/skip`, {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: localDateStr() }),
    })
    loadHabits()
  }

  async function setArchivedState(habit: Habit, isArchived: boolean) {
    await fetch(`/api/habits/${habit.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isArchived }),
    })
    setPendingDelete(null)
    loadHabits()
    resyncNotifications().catch(() => {})
  }

  async function toggleComplete(habit: Habit) {
    const url = `/api/habits/${habit.id}/complete`
    const dateStr = localDateStr()
    const wasCompletion = !habit.completedToday
    const oldStreak = habit.streak
    if (habit.completedToday) {
      await fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: dateStr }) })
      loadHabits()
    } else {
      // Haptic feedback on completion
      if ("vibrate" in navigator) navigator.vibrate([30, 20, 60])
      await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: dateStr }) })
      // Re-fetch to get the updated streak, then check for milestones
      const res = await fetch("/api/habits")
      if (res.ok) {
        const updated: Habit[] = await res.json()
        setHabits(updated)
        setLoading(false)
        if (wasCompletion) {
          const updatedHabit = updated.find(h => h.id === habit.id)
          if (updatedHabit) {
            const newStreak = updatedHabit.streak
            const hit = MILESTONE_VALUES.find(m => m <= newStreak && m > oldStreak)
            if (hit !== undefined) {
              showMilestone({ habitName: habit.name, streak: hit })
            }
          }
        }
      }
    }
    // Done today means today's alarm stands down; undone means it rings again.
    resyncNotifications().catch(() => {})
  }

  // Deleting is permanent and takes the whole completion history with it, so it
  // now asks first — the bin sits right next to the complete button, and a
  // mis-tap used to wipe a long streak with no undo.
  async function confirmDeleteHabit() {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      await fetch(`/api/habits/${pendingDelete.id}`, { method: "DELETE" })
      setPendingDelete(null)
      await loadHabits()
    } finally {
      setDeleting(false)
    }
  }

  function updateHabitReminder(id: string, reminderTime: string | null) {
    setHabits(prev => prev.map(h => h.id === id ? { ...h, reminderTime } : h))
  }

  async function saveVacation(active: boolean) {
    const body = { active, from: vacFrom, until: vacUntil }
    await fetch("/api/habits/vacation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    setVacation(active ? body : { active: false, from: vacFrom, until: vacUntil })
    setShowVacation(false)
    loadHabits()
  }

  const inApp = isAndroidApp()
  const PRO_FEATURES = [
    "Unlimited habits & routines",
    "Full data history",
    "Daily AI insights",
  ]

  const regularHabits = habits.filter(h => !h.icon || (h.icon !== "💊" && h.icon !== "🌿"))
  const medHabits = habits.filter(h => h.icon === "💊" || h.icon === "🌿")
  // "Done today" is judged against what is due today: an off-day habit is
  // neither done nor missing, and a skipped one is settled.
  const dueHabits = habits.filter(h => h.dueToday !== false || h.completedToday)
  const completed = dueHabits.filter(h => h.completedToday || h.skippedToday).length
  const total = dueHabits.length
  const doneTodayShare = total > 0 ? completed / total : 0

  // The completions the heatmaps below already draw, read as numbers.
  //
  // "Best streak" used to be the largest CURRENT streak, so it read 0d on any
  // day nothing had been ticked yet — directly above four weeks of squares
  // saying otherwise. "Completion" used to be done-today ÷ habit-count, which
  // is the number in the tile beside it, so the row stated one fact twice and
  // called one of them a rate. Both now use the history.
  const perHabitDays = habits.map(h => ({
    completionDays: new Set(h.completions.map(c => c.date?.split("T")[0]).filter(Boolean) as string[]),
    createdDay: h.createdAt ? localDateStr(new Date(h.createdAt)) : null,
    // Off-days and skips hold the record together and are not "due".
    isOff: makeOffDay(
      { scheduleDays: h.scheduleDays ?? [], timesPerWeek: h.timesPerWeek ?? null },
      new Set((h.skips ?? []).map(s => s.date?.split("T")[0]).filter(Boolean) as string[]),
    ),
  }))
  const todayStr = localDateStr()
  const topStreak = perHabitDays.reduce((max, h) => Math.max(max, computeBestStreak(h.completionDays, h.isOff)), 0)
  const completionRate = computeCompletionRate(perHabitDays, todayStr)

  return (
    <div className="space-y-6">
      {/* Streak milestone celebration banner */}
      {milestone && <MilestoneBanner milestone={milestone} onDismiss={dismissMilestone} />}

      {/* Delete confirmation — permanent, and takes the streak with it */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={() => !deleting && setPendingDelete(null)}
        >
          <div className="w-full max-w-sm rounded-2xl bg-card border border-destructive/40 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-destructive/15">
              <AlertTriangle className="h-5 w-5 text-destructive" />
            </div>
            <h3 className="text-lg font-bold mb-1">Delete &ldquo;{pendingDelete.name}&rdquo;?</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {pendingDelete.streak > 0
                ? `Deleting permanently removes the habit and its ${pendingDelete.streak}-${pendingDelete.streakUnit === "weeks" ? "week" : "day"} streak. Archiving keeps the history and takes it off the list.`
                : "Deleting permanently removes the habit and its whole history. Archiving keeps the history and takes it off the list."}
            </p>
            <div className="flex flex-col gap-2">
              <Button variant="outline" className="w-full gap-1.5" disabled={deleting} onClick={() => setArchivedState(pendingDelete, true)}>
                <Archive className="h-3.5 w-3.5" /> Archive (keep history)
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" disabled={deleting} onClick={() => setPendingDelete(null)}>
                  Cancel
                </Button>
                <Button variant="destructive" className="flex-1" disabled={deleting} onClick={confirmDeleteHabit}>
                  {deleting ? "Deleting…" : "Delete"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade modal */}
      {showUpgradeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowUpgradeModal(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-card border border-primary/30 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div className="h-10 w-10 rounded-xl bg-primary/15 flex items-center justify-center">
                <Zap className="h-5 w-5 text-primary" />
              </div>
              <button onClick={() => setShowUpgradeModal(false)} className="text-muted-foreground hover:text-foreground transition-colors">
                <X className="h-4 w-4" />
              </button>
            </div>
            <h3 className="text-lg font-bold mb-1">You&apos;ve hit the free limit</h3>
            <p className="text-sm text-muted-foreground mb-5">
              Free plan supports up to 10 habits. Pro adds unlimited habits, full history, and daily AI insights.
            </p>
            <div className="space-y-2.5 mb-5 text-sm">
              {PRO_FEATURES.map(f => (
                <div key={f} className="flex items-center gap-2">
                  <span className="text-primary">✓</span>
                  <span>{f}</span>
                </div>
              ))}
            </div>
            {/* Inside the Android app /pricing redirects away (Play billing
                policy), so the button would silently do nothing — point people
                at the website instead of dead-ending them. */}
            {inApp ? (
              <p className="rounded-xl border border-border bg-secondary/50 px-4 py-3 text-center text-xs text-muted-foreground">
                Manage your plan at <span className="text-foreground">emergenthealth.vercel.app</span> in a browser.
              </p>
            ) : (
              <a
                href="/pricing"
                className="block w-full rounded-xl bg-primary py-3 text-center text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
              >
                Start 14-day free trial →
              </a>
            )}
            <button
              onClick={() => setShowUpgradeModal(false)}
              className="mt-2.5 block w-full text-center text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Maybe later
            </button>
          </div>
        </div>
      )}

      <CraftedHeader />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="original-only text-2xl font-bold">Habits</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {total > 0 ? `${completed} / ${total} done today` : "Track daily habits"}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => setShowVacation(v => !v)}
            className={cn(
              "text-xs px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-1.5",
              vacation?.active
                ? "border-amber-500/50 bg-amber-500/10 text-amber-400"
                : "border-border text-muted-foreground hover:text-foreground"
            )}>
            <CraftedGlyph icon={Palmtree} emoji="🌴" className="h-3.5 w-3.5" /> {vacation?.active ? "Vacation on" : "Vacation"}
          </button>
          <Dialog open={formOpen} onOpenChange={setFormOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-1"><Plus className="h-4 w-4" /> New Habit</Button>
            </DialogTrigger>
            <DialogContent className="bg-card border-border max-w-sm max-h-[90dvh] overflow-y-auto">
              <DialogHeader><DialogTitle>New Habit</DialogTitle></DialogHeader>
              {formOpen && <HabitForm initial={EMPTY_DRAFT} submitLabel="Create" saving={saving} onSubmit={createHabit} />}
            </DialogContent>
          </Dialog>
          <Dialog open={editing != null} onOpenChange={open => { if (!open) setEditing(null) }}>
            <DialogContent className="bg-card border-border max-w-sm max-h-[90dvh] overflow-y-auto">
              <DialogHeader><DialogTitle>Edit habit</DialogTitle></DialogHeader>
              {editing && <HabitForm key={editing.id} initial={draftFromHabit(editing)} submitLabel="Save changes" saving={saving} onSubmit={saveEdit} />}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Vacation mode panel */}
      {showVacation && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium inline-flex items-center gap-1.5">
              <CraftedGlyph icon={Palmtree} emoji="🌴" className="h-3.5 w-3.5" /> Vacation / Streak Freeze
            </p>
            <button onClick={() => setShowVacation(false)} className="text-muted-foreground hover:text-foreground p-1"><X className="h-3.5 w-3.5" /></button>
          </div>
          <p className="text-xs text-muted-foreground">Missing habits during this period won&apos;t break your streaks.</p>
          <div className="flex gap-3 flex-wrap">
            <div>
              <label className="text-xs text-muted-foreground block mb-1">From</label>
              <input type="date" value={vacFrom} onChange={e => setVacFrom(e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Until</label>
              <input type="date" value={vacUntil} onChange={e => setVacUntil(e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-1.5 text-sm" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => saveVacation(true)} className="bg-amber-500 hover:bg-amber-600 text-black">
              {vacation?.active ? "Update freeze" : "Activate freeze"}
            </Button>
            {vacation?.active && (
              <Button size="sm" variant="outline" onClick={() => saveVacation(false)}>Deactivate</Button>
            )}
          </div>
        </div>
      )}

      {vacation?.active && !showVacation && (
        <div className="flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
          <CraftedGlyph icon={Palmtree} emoji="🌴" className="h-3.5 w-3.5" />
          <span>Streaks frozen through {vacation.until} — enjoy your break!</span>
          <button onClick={() => saveVacation(false)} className="ml-auto text-muted-foreground hover:text-foreground"><X className="h-3 w-3" /></button>
        </div>
      )}

      <RoutinesSection habits={habits} onRefreshHabits={loadHabits} />

      {/* summary row */}
      {total > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="pt-4 pb-3 text-center">
              <p className="text-2xl font-black">{completed}<span className="text-base text-muted-foreground font-normal">/{total}</span></p>
              <p className="text-xs text-muted-foreground mt-0.5">Done today</p>
              <Progress value={doneTodayShare*100} className="h-1 mt-2" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3 text-center">
              <p className="text-2xl font-black text-orange-400">{topStreak}<span className="text-base text-muted-foreground font-normal">d</span></p>
              <p className="text-xs text-muted-foreground mt-0.5">Best streak</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3 text-center">
              {completionRate === null ? (
                <p className="text-2xl font-black text-muted-foreground">—</p>
              ) : (
                <p className="text-2xl font-black">{Math.round(completionRate*100)}<span className="text-base text-muted-foreground font-normal">%</span></p>
              )}
              <p className="text-xs text-muted-foreground mt-0.5">Last 30 days</p>
            </CardContent>
          </Card>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[...Array(4)].map((_,i) => (
            <Card key={i}><CardContent className="py-4">
              <div className="h-4 bg-secondary rounded animate-pulse w-24 mb-2" />
              <div className="h-3 bg-secondary rounded animate-pulse w-16" />
            </CardContent></Card>
          ))}
        </div>
      ) : loadError ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/50 px-8 py-16 text-center">
          <div className="mb-3 leading-none select-none">
            <CraftedGlyph icon={CloudRain} emoji="🌧️" className="h-10 w-10" emojiClassName="text-4xl" />
          </div>
          <h3 className="text-base font-semibold text-foreground">Couldn&apos;t load your habits</h3>
          <p className="mt-2 max-w-xs text-sm text-muted-foreground leading-relaxed">
            The connection dropped on the way. Your habits are safe — this is just the list.
          </p>
          <Button className="mt-5" size="sm" onClick={() => { setLoading(true); loadHabits() }}>
            Try again
          </Button>
        </div>
      ) : habits.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/50 px-8 py-16 text-center">
          <div className="mb-3 leading-none select-none">
            <CraftedGlyph icon={Sprout} emoji="🌱" className="h-10 w-10" emojiClassName="text-5xl" />
          </div>
          <h3 className="text-base font-semibold text-foreground">No habits yet</h3>
          <p className="mt-2 max-w-xs text-sm text-muted-foreground leading-relaxed">
            Start small — add one habit you want to build. Your garden grows as you stay consistent.
          </p>
          <button
            onClick={() => setFormOpen(true)}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" /> Add your first habit
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {regularHabits.length > 0 && (
            <div className="space-y-3">
              {regularHabits.map(habit => (
                <HabitCard key={habit.id} habit={habit} days28={days28} onToggle={toggleComplete} onToggleDay={toggleDay} onSkip={skipToday} onUnskip={unskipToday} onDelete={setPendingDelete} onEdit={setEditing} onUpdateReminder={updateHabitReminder} />
              ))}
            </div>
          )}
          {medHabits.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide inline-flex items-center gap-1.5">
                <CraftedGlyph icon={Pill} emoji="💊" className="h-3.5 w-3.5" /> Medications & Vitamins
              </h2>
              {medHabits.map(habit => (
                <HabitCard key={habit.id} habit={habit} days28={days28} onToggle={toggleComplete} onToggleDay={toggleDay} onSkip={skipToday} onUnskip={unskipToday} onDelete={setPendingDelete} onEdit={setEditing} onUpdateReminder={updateHabitReminder} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Archived habits keep their history and can come back. */}
      {archived.length > 0 && (
        <div className="space-y-2">
          <button onClick={() => setShowArchived(v => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide hover:text-foreground transition-colors">
            <Archive className="h-3.5 w-3.5" /> Archived ({archived.length}) {showArchived ? "▾" : "▸"}
          </button>
          {showArchived && (
            <div className="space-y-1.5">
              {archived.map(h => (
                <div key={h.id} className="flex items-center gap-3 rounded-xl border border-border/60 bg-secondary/20 px-4 py-2.5">
                  {h.icon ? <span className="text-sm leading-none">{h.icon}</span> : <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: h.color }} />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted-foreground truncate">{h.name}</p>
                    <p className="text-[10px] text-muted-foreground/60">{h.completions.length} completions kept</p>
                  </div>
                  <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setArchivedState(h, false)}>
                    <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                  </Button>
                  <button onClick={() => setPendingDelete(h)} aria-label={`Delete ${h.name}`} className="text-muted-foreground/60 hover:text-destructive p-1">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <RelevantPatterns categories={["habits", "streaks", "consistency"]} keywords={["habit"]} limit={2} eyebrow="Habit patterns" />
    </div>
  )
}
