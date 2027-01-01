"use client"

import { useEffect, useState, useCallback } from "react"
import {
  Trophy, Moon, Scale, Smile, FileText, Sprout, Flame, Gem, Star, TrendingDown,
  Brain, Target, PersonStanding, Droplets, Waves, BookOpen, Landmark, Pill, Leaf,
  Laptop, Bot, Rocket, Crown, Sunrise, Sun, Lock, type LucideIcon,
} from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"
import { cn } from "@/lib/utils"

const ACHIEVEMENT_ICONS: Record<string, LucideIcon> = {
  first_habit: Sprout,
  week_streak: Flame,
  month_streak: Gem,
  all_habits: Star,
  sleep_7: Moon,
  sleep_30: Moon,
  weight_5: Scale,
  weight_30: TrendingDown,
  mood_7: Smile,
  mood_30: Brain,
  focus_5: Target,
  focus_25: PersonStanding,
  journal_5: FileText,
  journal_15: FileText,
  intake_7: Droplets,
  intake_30: Waves,
  book_1: BookOpen,
  book_5: Landmark,
  supplement_7: Pill,
  supplement_30: Leaf,
  github_7: Laptop,
  github_30: Bot,
  level_5: Rocket,
  level_10: Crown,
  checkin_7: Sunrise,
  checkin_30: Sun,
}

function AchievementGlyph({ id, emoji, className = "h-7 w-7" }: { id: string; emoji: string; className?: string }) {
  const Icon = ACHIEVEMENT_ICONS[id] ?? Trophy
  return <CraftedGlyph icon={Icon} emoji={emoji} className={className} emojiClassName="text-3xl" />
}

interface HabitStreak {
  id: string
  name: string
  color: string
  icon: string | null
  currentStreak: number
  longestStreak: number
  totalCompletions: number
}

interface Achievement {
  id: string
  emoji: string
  title: string
  desc: string
  unlocked: boolean
  progress: number
  target: number
}

interface StreaksData {
  xp: {
    total: number
    byCategory: {
      habits: number; sleep: number; weight: number; mood: number
      journal: number; intake: number; focus: number; reading: number; supplements: number
      garden: number; workouts: number; github: number; checkin: number
    }
  }
  level: number
  levelName?: string
  levelEmoji?: string
  progress: number
  xpToNext: number
  xpInLevel: number
  habitStreaks: HabitStreak[]
  achievements: Achievement[]
  githubStreak: number
  checkinStreak: number
}

interface Toast {
  id: string
  emoji: string
  title: string
  desc: string
}

const STORAGE_KEY = "emergenthealth:seen_achievements"

/** How many toasts may stack before the rest become a count. */
const TOAST_LIMIT = 3

const XP_COLORS: Record<string, string> = {
  habits:      "bg-violet-500",
  sleep:       "bg-blue-500",
  weight:      "bg-emerald-500",
  mood:        "bg-yellow-500",
  journal:     "bg-orange-500",
  intake:      "bg-cyan-500",
  focus:       "bg-red-500",
  reading:     "bg-pink-500",
  supplements: "bg-green-500",
  garden:      "bg-lime-500",
  workouts:    "bg-fuchsia-500",
  github:      "bg-slate-500",
  checkin:     "bg-amber-400",
}

const XP_LABELS: Record<string, string> = {
  habits: "Habits", sleep: "Sleep", weight: "Weight", mood: "Mood",
  journal: "Journal", intake: "Intake", focus: "Focus", reading: "Reading",
  supplements: "Supplements", garden: "Garden", workouts: "Workouts", github: "GitHub", checkin: "Check-in",
}

function LevelBadge({ level }: { level: number }) {
  const colors = ["", "from-slate-400 to-slate-600", "from-green-400 to-green-600", "from-blue-400 to-blue-600",
    "from-violet-400 to-violet-600", "from-amber-400 to-amber-600", "from-orange-400 to-orange-600",
    "from-red-400 to-red-600", "from-pink-400 to-pink-600", "from-primary to-primary/70", "from-yellow-400 to-yellow-600"]
  const c = colors[Math.min(level, colors.length - 1)] ?? "from-primary to-primary/70"
  return (
    <div className={cn("inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br text-white font-black text-xl shadow-lg", c)}>
      {level}
    </div>
  )
}

function FireStreak({ n, size = "md" }: { n: number; size?: "sm" | "md" | "lg" }) {
  if (n === 0) return <span className={cn("text-muted-foreground", size === "sm" ? "text-xs" : "text-sm")}>—</span>
  const cls = size === "lg" ? "text-2xl font-black" : size === "md" ? "text-lg font-bold" : "text-sm font-semibold"
  return <span className={`${cls} inline-flex items-center gap-1`}><Flame className="inline h-4 w-4 text-amber-400" aria-hidden /> {n}d</span>
}

export default function StreaksPage() {
  const [data, setData] = useState<StreaksData | null>(null)
  const [loading, setLoading] = useState(true)
  const [toasts, setToasts] = useState<Toast[]>([])

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  useEffect(() => {
    fetch("/api/streaks")
      .then(r => r.json())
      .then((d: StreaksData) => {
        setData(d)
        // Check for newly unlocked achievements
        const seenRaw = localStorage.getItem(STORAGE_KEY)
        const seen: string[] = seenRaw ? JSON.parse(seenRaw) : []
        const seenSet = new Set(seen)
        const newlyUnlocked = d.achievements.filter(a => a.unlocked && !seenSet.has(a.id))
        if (newlyUnlocked.length > 0) {
          setToasts(newlyUnlocked.map(a => ({ id: a.id, emoji: a.emoji, title: a.title, desc: a.desc })))
          localStorage.setItem(STORAGE_KEY, JSON.stringify(d.achievements.filter(a => a.unlocked).map(a => a.id)))
          // Auto-dismiss after 5s
          setTimeout(() => setToasts([]), 5000)
        } else {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(d.achievements.filter(a => a.unlocked).map(a => a.id)))
        }
      })
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="p-6 max-w-4xl mx-auto space-y-8 animate-pulse">
      <div className="h-7 w-48 bg-secondary rounded" />
      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-5">
          <div className="w-14 h-14 rounded-2xl bg-secondary" />
          <div className="flex-1 space-y-2">
            <div className="flex justify-between">
              <div className="h-5 w-32 bg-secondary rounded" />
              <div className="h-4 w-20 bg-secondary rounded" />
            </div>
            <div className="h-3 rounded-full bg-secondary" />
            <div className="h-3 w-28 bg-secondary rounded" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl bg-secondary" />
            <div className="flex-1 space-y-1.5">
              <div className="h-4 w-28 bg-secondary rounded" />
              <div className="h-3 w-16 bg-secondary rounded" />
            </div>
            <div className="h-6 w-12 bg-secondary rounded" />
          </div>
        ))}
      </div>
    </div>
  )
  if (!data) return null

  const { xp, level, levelName, progress, xpToNext, habitStreaks, achievements, githubStreak, checkinStreak } = data
  const total = xp.total
  const cats = Object.entries(xp.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])

  const unlocked = achievements.filter(a => a.unlocked)
  const locked = achievements.filter(a => !a.unlocked).sort((a, b) => (b.progress / b.target) - (a.progress / a.target))

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-8">
      {/* Achievement toasts. Cleared over the bottom nav, which only exists
          below lg — the toast used to land squarely on top of it. Same offsets
          the What's New banner uses.

          At most three at a time. Opening this page for the first time with a
          history behind it unlocks everything at once: ten stacked toasts
          covered the entire screen, so the page you came to read was hidden
          behind the news that you had earned the right to read it. */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.length > TOAST_LIMIT && (
            <p className="pointer-events-none text-right text-xs text-muted-foreground">
              and {toasts.length - TOAST_LIMIT} more unlocked
            </p>
          )}
          {toasts.slice(0, TOAST_LIMIT).map((t, i) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-center gap-3 bg-card border border-primary/40 shadow-lg rounded-2xl px-4 py-3 min-w-[260px] animate-in slide-in-from-bottom-4 fade-in duration-300"
              style={{ animationDelay: `${i * 80}ms` }}
            >
              <span className="text-3xl leading-none">
                <AchievementGlyph id={t.id} emoji={t.emoji} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm leading-tight inline-flex items-center gap-1.5">
                  <CraftedGlyph icon={Trophy} emoji="🏆" className="h-4 w-4" /> Achievement Unlocked!
                </p>
                <p className="text-xs text-foreground font-medium">{t.title}</p>
                <p className="text-xs text-muted-foreground">{t.desc}</p>
              </div>
              <button
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss"
                /* The glyph is 15x18 and the thing you have to hit is a
                   thumb. Padding grows the target without moving the ✕,
                   and -my-2 keeps the toast the height it was. */
                className="text-muted-foreground hover:text-foreground text-lg leading-none ml-1 px-2 -mx-1 py-2 -my-2 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >✕</button>
            </div>
          ))}
        </div>
      )}

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">Streaks & Achievements</h1>
        <p className="text-muted-foreground text-sm mt-1">Your health journey progress</p>
      </div>

      {/* Level card */}
      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-5">
          <LevelBadge level={level} />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between mb-2">
              <span className="font-bold text-lg inline-flex items-center gap-1.5"><Sprout className="h-4 w-4 text-primary" aria-hidden />{levelName ?? `Level ${level}`}</span>
              <span className="text-sm text-muted-foreground">{total.toLocaleString()} XP total</span>
            </div>
            <div className="h-3 rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-primary/70 transition-all duration-700"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-1.5">{xpToNext.toLocaleString()} XP to level {level + 1}</p>
          </div>
        </div>

        {/* XP breakdown */}
        {cats.length > 0 && (
          <div className="mt-5 pt-4 border-t border-border">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">XP by category</p>
            <div className="flex h-4 rounded-full overflow-hidden gap-px">
              {cats.map(([key, val]) => (
                <div
                  key={key}
                  className={cn("transition-all", XP_COLORS[key] ?? "bg-primary")}
                  style={{ width: `${(val / total) * 100}%` }}
                  title={`${XP_LABELS[key]}: ${val} XP`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5">
              {cats.map(([key, val]) => (
                <div key={key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={cn("inline-block w-2 h-2 rounded-full", XP_COLORS[key] ?? "bg-primary")} />
                  {XP_LABELS[key]} <span className="text-foreground font-medium">{val}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Habit streaks */}
      {(habitStreaks.length > 0 || githubStreak > 0 || checkinStreak > 0) && (
        <div>
          <h2 className="text-base font-semibold mb-3">Habit Streaks</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {habitStreaks.sort((a, b) => b.currentStreak - a.currentStreak).map(h => (
              <div key={h.id} className="rounded-xl border border-border bg-card p-4 flex items-center gap-4">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0"
                  style={{ backgroundColor: h.color + "22", border: `2px solid ${h.color}44` }}
                >
                  {h.icon ?? "✅"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">{h.name}</p>
                  <p className="text-xs text-muted-foreground">{h.totalCompletions} completions</p>
                </div>
                <div className="text-right shrink-0">
                  <FireStreak n={h.currentStreak} size="md" />
                  {h.longestStreak > h.currentStreak && (
                    <p className="text-xs text-muted-foreground mt-0.5">best {h.longestStreak}d</p>
                  )}
                </div>
              </div>
            ))}
            {checkinStreak > 0 && (
              <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 bg-amber-400/10 border-2 border-amber-400/20">
                  🌅
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">Morning Check-in</p>
                  <p className="text-xs text-muted-foreground">daily check-in streak</p>
                </div>
                <div className="text-right shrink-0">
                  <FireStreak n={checkinStreak} size="md" />
                </div>
              </div>
            )}
            {githubStreak > 0 && (
              <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 bg-slate-500/10 border-2 border-slate-500/20">
                  💻
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">GitHub Commits</p>
                  <p className="text-xs text-muted-foreground">coding streak</p>
                </div>
                <div className="text-right shrink-0">
                  <FireStreak n={githubStreak} size="md" />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Achievements unlocked */}
      {unlocked.length > 0 && (
        <div>
          <h2 className="text-base font-semibold mb-3 inline-flex items-center gap-1.5">
            <CraftedGlyph icon={Trophy} emoji="🏆" className="h-4 w-4" /> Earned ({unlocked.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {unlocked.map(a => (
              <div key={a.id} className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-center">
                <div className="mb-1.5 flex justify-center leading-none">
                  <AchievementGlyph id={a.id} emoji={a.emoji} />
                </div>
                <p className="text-sm font-semibold leading-tight">{a.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{a.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Achievements locked */}
      {locked.length > 0 && (
        <div>
          <h2 className="text-base font-semibold mb-3 text-muted-foreground inline-flex items-center gap-1.5">
            <CraftedGlyph icon={Lock} emoji="🔒" className="h-4 w-4" /> Locked ({locked.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {locked.map(a => (
              <div key={a.id} className="rounded-xl border border-border bg-card/50 p-3.5 text-center opacity-60">
                <div className="mb-1.5 flex justify-center leading-none grayscale">
                  <AchievementGlyph id={a.id} emoji={a.emoji} />
                </div>
                <p className="text-sm font-semibold leading-tight">{a.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-2">{a.desc}</p>
                <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary/50"
                    style={{ width: `${Math.round((a.progress / a.target) * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">{a.progress}/{a.target}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
