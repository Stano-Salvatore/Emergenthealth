"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import Link from "next/link"
import {
  Flame, Zap, ArrowLeft, Pencil, Sunrise, Moon, BatteryLow, BatteryMedium,
  Meh, Smile, Frown, Angry, Laugh, CircleCheck, Check, ListChecks, Droplets,
  NotebookPen, House, ChevronRight, Tags,
} from "lucide-react"
import { DailyTags } from "@/components/dashboard/DailyTags"
import { EveningCheckIn } from "@/components/checkin/EveningCheckIn"
import { CheckInGlyph } from "@/components/checkin/CheckInGlyph"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { checkInModeFor, type CheckInMode } from "@/lib/checkin-mode"
import { cn } from "@/lib/utils"
import { describeFetchFailure, HttpStatusError } from "@/lib/fetch-error"
import { RelevantPatterns } from "@/components/insights/RelevantPatterns"

type CheckIn = {
  energy: number
  mood: number
  intention: string | null
  waterGoalMl: number
}

const ENERGY_OPTIONS = [
  { value: 1, emoji: "😴", label: "Exhausted", icon: BatteryLow },
  { value: 2, emoji: "😪", label: "Tired", icon: BatteryMedium },
  { value: 3, emoji: "😐", label: "OK", icon: Meh },
  { value: 4, emoji: "😊", label: "Good", icon: Smile },
  { value: 5, emoji: "⚡", label: "Amazing", icon: Zap },
]

const MOOD_OPTIONS = [
  { value: 1, emoji: "😞", label: "Low", icon: Angry },
  { value: 2, emoji: "😟", label: "Meh", icon: Frown },
  { value: 3, emoji: "😐", label: "Neutral", icon: Meh },
  { value: 4, emoji: "🙂", label: "Good", icon: Smile },
  { value: 5, emoji: "😄", label: "Great", icon: Laugh },
]

const WATER_OPTIONS = [1500, 2000, 2500, 3000]

const STEP_LABELS = ["Energy", "Mood", "Focus", "Water"]

type Step = 0 | 1 | 2 | 3 | "done"

function BackButton({ to, onBack }: { to: 0 | 1 | 2; onBack: (s: 0 | 1 | 2) => void }) {
  return (
    <button
      onClick={() => onBack(to)}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
      aria-label="Back to previous step"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back
    </button>
  )
}

function ProgressBar({ step }: { step: Step }) {
  const current = step === "done" ? 4 : (step as number)
  const pct = (current / 4) * 100
  return (
    <div className="mb-8">
      <div className="flex justify-between mb-2">
        {STEP_LABELS.map((label, i) => (
          <span
            key={label}
            className={`text-[10px] font-medium transition-colors ${
              i < current ? "text-primary" : i === current ? "text-foreground" : "text-muted-foreground/50"
            }`}
          >
            {label}
          </span>
        ))}
      </div>
      <div className="h-1 rounded-full bg-border overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${pct}%`, background: "var(--primary)" }}
        />
      </div>
    </div>
  )
}

export default function CheckInPage() {
  // Which half of the day this tab opens on. One route and one nav row for
  // both check-ins: a separate "Evening" entry would be wrong for most of the
  // day, and the sidebar already lost five rows for exactly that reason. The
  // clock only picks the default — the switch below overrides it, because
  // "I'm doing tomorrow's tonight" is a normal thing to want.
  // Null until mounted, then the clock decides. It cannot be a lazy useState
  // initialiser: this component is server-rendered too, and the server's hour
  // is not the user's, so the first paint would disagree with the hydration.
  const [mode, setMode] = useState<CheckInMode | null>(null)
  useEffect(() => {
    void Promise.resolve().then(() => setMode(checkInModeFor(new Date().getHours())))
  }, [])

  const [step, setStep] = useState<Step>(0)
  const [energy, setEnergy] = useState<number | null>(null)
  const [mood, setMood] = useState<number | null>(null)
  const [intention, setIntention] = useState("")
  const [waterGoalMl, setWaterGoalMl] = useState<number>(2000)
  const [existing, setExisting] = useState<CheckIn | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedEnergy, setSelectedEnergy] = useState<number | null>(null)
  const [selectedMood, setSelectedMood] = useState<number | null>(null)
  const [streak, setStreak] = useState(0)
  const [isNewCheckin, setIsNewCheckin] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  // The morning note writes to the same daily journal the Journal page shows
  // and Emergy already reads — a second, check-in-only note would split the
  // day's writing across two places and be invisible to both.
  const [note, setNote] = useState("")
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle")
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    const today = new Date()
    const localDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-")
    fetch(`/api/morning-checkin?date=${localDate}`)
      .then(r => r.json())
      .then(data => {
        if (data.checkin) {
          setExisting(data.checkin)
          setStep("done")
        }
        if (data.streak) setStreak(data.streak)
        setLoading(false)
      })
      .catch(() => setLoading(false))

    fetch(`/api/daily-note?date=${localDate}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.content) setNote(d.content) })
      .catch(() => {})
  }, [])

  async function saveNote() {
    setNoteStatus("saving")
    const today = new Date()
    const localDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-")
    try {
      const res = await fetch("/api/daily-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: note, date: localDate }),
      })
      if (!res.ok) throw new HttpStatusError(res.status)
      setNoteStatus("saved")
      setTimeout(() => setNoteStatus("idle"), 2000)
    } catch {
      setNoteStatus("failed")
    }
  }

  async function save(waterMl: number) {
    const today = new Date()
    const localDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-")
    const res = await fetch("/api/morning-checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        energy,
        mood,
        intention: intention.trim() || null,
        waterGoalMl: waterMl,
        date: localDate,
      }),
    })
    // Everything below tells the user the check-in exists. A 401 or a cold
    // 500 used to celebrate anyway, and the day's mood and energy were then
    // missing from the score and the correlations with nothing ever said.
    if (!res.ok) throw new HttpStatusError(res.status)
    const data = await res.json().catch(() => ({}))
    if (data.streak) setStreak(data.streak)
    // Keep the summary in step with what was just saved — otherwise an edit
    // would still render the previous answers.
    if (energy != null && mood != null) {
      setExisting({ energy, mood, intention: intention.trim() || null, waterGoalMl: waterMl })
    }
    // Editing upserts the same row, so no check-in is added and no XP is
    // earned — don't celebrate it as a fresh one.
    setIsNewCheckin(!isEditing)
    setIsEditing(false)
    // Haptic feedback: short buzz on completion
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([30, 20, 60, 20, 100])
    }
  }

  // The wizard stays on the water step when the save fails, so another tap
  // retries it.
  async function saveAndFinish(waterMl: number) {
    setSaveError(null)
    try {
      await save(waterMl)
      setStep("done")
    } catch (e) {
      setSaveError(describeFetchFailure(e))
    }
  }

  function handleEnergySelect(value: number) {
    setSelectedEnergy(value)
    setEnergy(value)
    setTimeout(() => { setStep(1); setSelectedEnergy(null) }, 150)
  }

  function handleMoodSelect(value: number) {
    setSelectedMood(value)
    setMood(value)
    setTimeout(() => { setStep(2); setSelectedMood(null) }, 150)
  }

  // Re-open the wizard on today's saved answers. The API upserts, so saving
  // again overwrites rather than duplicating — a mistapped emoji shouldn't be
  // locked in for the rest of the day (and fed to Emergy and correlations).
  function editCheckin() {
    const src = existing
    if (src) {
      setEnergy(src.energy)
      setMood(src.mood)
      setIntention(src.intention ?? "")
      setWaterGoalMl(src.waterGoalMl)
    }
    setIsNewCheckin(false)
    setIsEditing(true)
    setStep(0)
  }

  // Steps 1-3 can go back; step 0 is the start and "done" is terminal.
  if (loading) {
    return (
      <div className="space-y-4">
        <CraftedHeader />
      <div className="flex flex-col items-center px-4 pt-6 pb-10" style={{ paddingBottom: "calc(2.5rem + env(safe-area-inset-bottom))" }}>
        <div className="w-full max-w-sm space-y-6 animate-pulse">
          <div className="h-1 rounded-full bg-border w-full" />
          <div className="rounded-xl border bg-card p-6 space-y-4">
            <div className="h-5 rounded bg-border w-48 mx-auto" />
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-12 rounded-xl bg-border" />
              ))}
            </div>
          </div>
        </div>
      </div>
      </div>
    )
  }

  return (
    // Top-aligned, not vertically centered: the "done" state is taller than the
    // viewport (completion card + summary + tags + quick actions), and centering
    // it inside 100vh pushed the top off-screen and clipped the bottom behind the
    // Android nav bar — you had to scroll to find things. Flowing from the top
    // (with safe-area padding) keeps everything reachable with a normal scroll.
    <div className="space-y-4">
      <CraftedHeader />
    <div
      className="flex flex-col items-center px-4 pt-6 pb-10"
      style={{ paddingBottom: "calc(2.5rem + env(safe-area-inset-bottom))" }}
    >
      <div className="w-full max-w-sm">
        {/* Both check-ins live behind one tab. The label says which one you are
            looking at and the other side of it is one tap away — without this
            the evening flow would be reachable only between 17:00 and midnight,
            and the morning one not at all after tea. */}
        <div className="flex items-center justify-center gap-1 mb-4 rounded-lg border border-border/60 p-0.5">
          <button
            onClick={() => setMode("morning")}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-xs transition-colors",
              mode === "morning" ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <span className="original-only">🌅</span>
              <Sunrise className="crafted-only h-3.5 w-3.5" />
              Morning
            </span>
          </button>
          <button
            onClick={() => setMode("evening")}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-xs transition-colors",
              mode === "evening" ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <span className="original-only">🌙</span>
              <Moon className="crafted-only h-3.5 w-3.5" />
              Evening
            </span>
          </button>
        </div>

        {mode === "evening" && <EveningCheckIn />}

        {mode === "evening" ? null : <>
        {step !== "done" && <ProgressBar step={step} />}

        {step === 0 && (
          <Card>
            <CardContent className="pt-8 pb-6 px-6">
              <p className="text-center text-xl font-semibold mb-6">How&apos;s your energy?</p>
              <div className="grid grid-cols-5 gap-2">
                {ENERGY_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => handleEnergySelect(opt.value)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 min-h-[72px] transition-all duration-150 active:scale-95 ${
                      selectedEnergy === opt.value
                        ? "border-primary bg-primary/10 scale-105"
                        : "border-border hover:border-primary/40 hover:bg-primary/5"
                    }`}
                  >
                    <CheckInGlyph icon={opt.icon} emoji={opt.emoji} />
                    <span className="text-[10px] text-muted-foreground text-center leading-tight">{opt.label}</span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {step === 1 && (
          <Card>
            <CardContent className="pt-8 pb-6 px-6">
              <div className="mb-4"><BackButton to={0} onBack={setStep} /></div>
              <p className="text-center text-xl font-semibold mb-6">How&apos;s your mood?</p>
              <div className="grid grid-cols-5 gap-2">
                {MOOD_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => handleMoodSelect(opt.value)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 min-h-[72px] transition-all duration-150 active:scale-95 ${
                      selectedMood === opt.value
                        ? "border-primary bg-primary/10 scale-105"
                        : "border-border hover:border-primary/40 hover:bg-primary/5"
                    }`}
                  >
                    <CheckInGlyph icon={opt.icon} emoji={opt.emoji} />
                    <span className="text-[10px] text-muted-foreground text-center leading-tight">{opt.label}</span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {step === 2 && (
          <Card>
            <CardContent className="pt-8 pb-6 px-6">
              <div className="mb-4"><BackButton to={1} onBack={setStep} /></div>
              <p className="text-center text-xl font-semibold mb-2">What&apos;s your focus today?</p>
              <p className="text-center text-sm text-muted-foreground mb-5">Optional — skip if you prefer</p>
              <Textarea
                value={intention}
                onChange={e => setIntention(e.target.value)}
                placeholder="e.g. deep work on the project, stay calm, exercise..."
                className="resize-none mb-4"
                rows={3}
                autoFocus
              />
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setStep(3)}
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Skip
                </button>
                <Button onClick={() => setStep(3)} size="sm">
                  <span className="original-only">Next →</span>
                  <span className="crafted-only inline-flex items-center gap-1">Next <ChevronRight className="h-3.5 w-3.5" /></span>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {step === 3 && (
          <Card>
            <CardContent className="pt-8 pb-6 px-6">
              <div className="mb-4"><BackButton to={2} onBack={setStep} /></div>
              <p className="text-center text-xl font-semibold mb-2">Daily water goal?</p>
              <p className="text-center text-sm text-muted-foreground mb-6">Tap to save and finish</p>
              <div className="grid grid-cols-2 gap-3">
                {WATER_OPTIONS.map(ml => (
                  <button
                    key={ml}
                    onClick={() => {
                      setWaterGoalMl(ml)
                      void saveAndFinish(ml)
                    }}
                    className={`flex flex-col items-center justify-center rounded-xl border py-4 min-h-[72px] text-lg font-semibold tabular-nums transition-all active:scale-95 ${
                      waterGoalMl === ml
                        ? "border-primary bg-primary/10"
                        : "border-border hover:border-primary/40 hover:bg-primary/5"
                    }`}
                  >
                    {ml >= 1000 ? `${ml / 1000}L` : `${ml}ml`}
                    <span className="text-xs font-normal text-muted-foreground mt-0.5">{ml}ml</span>
                  </button>
                ))}
              </div>
              {/* The only step with no way past it without choosing — finish
                  with whatever goal is already set (2L default). */}
              <button
                onClick={() => void saveAndFinish(waterGoalMl)}
                className="mt-4 w-full text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Skip — keep {waterGoalMl >= 1000 ? `${waterGoalMl / 1000}L` : `${waterGoalMl}ml`}
              </button>
              {saveError && (
                <p role="alert" className="mt-3 text-sm text-destructive text-center">
                  Not saved. {saveError}
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {step === "done" && (
          <div className="space-y-4">
            <Card className="border-primary/30 bg-primary/5 overflow-hidden">
              <CardContent className="pt-8 pb-6 px-6 text-center">
                <p className={`text-5xl mb-3 original-only ${isNewCheckin ? "animate-bounce" : ""}`}>
                  {isNewCheckin ? "🎉" : "✅"}
                </p>
                <CircleCheck className={`crafted-only mx-auto mb-3 h-10 w-10 text-primary ${isNewCheckin ? "animate-bounce" : ""}`} />
                <p className="text-xl font-semibold mb-0.5">
                  {isNewCheckin ? "Check-in complete!" : "All set for today!"}
                </p>
                {isNewCheckin && (
                  <p className="text-sm text-muted-foreground mb-3">Nice work starting the day intentionally.</p>
                )}

                {/* XP + Streak row */}
                <div className="flex items-center justify-center gap-3 mt-3 mb-4">
                  {isNewCheckin && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 text-primary px-3 py-1 text-xs font-semibold">
                      <Zap className="h-3 w-3" />
                      +10 XP
                    </span>
                  )}
                  {streak > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/15 text-orange-500 px-3 py-1 text-xs font-semibold">
                      <Flame className="h-3 w-3" />
                      {streak} day streak
                    </span>
                  )}
                </div>

                {/* Morning note. Deliberately after the celebration rather than
                    as a fifth step: the check-in stays four taps for anyone who
                    just wants it done, and writing is offered to those with
                    something to say. It saves to the day's journal entry, so
                    the Journal page and Emergy both see it. */}
                <div className="mt-1 mb-4 text-left">
                  <label className="text-xs font-medium text-muted-foreground">
                    Anything on your mind? <span className="font-normal">(optional — goes to today&apos;s journal)</span>
                  </label>
                  <Textarea
                    value={note}
                    onChange={e => { setNote(e.target.value); setNoteStatus("idle") }}
                    onBlur={() => { if (note.trim() || noteStatus === "saved") saveNote() }}
                    placeholder="How did you sleep? What's on today?"
                    rows={3}
                    className="mt-1.5 text-sm"
                  />
                  <div className="flex items-center justify-between mt-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      {noteStatus === "saving" ? "Saving…"
                        : noteStatus === "saved" ? (
                          <>
                            <span className="original-only">✓ Saved to journal</span>
                            <span className="crafted-only inline-flex items-center gap-1"><Check className="h-3 w-3" /> Saved to journal</span>
                          </>
                        )
                        : noteStatus === "failed" ? <span className="text-destructive">Not saved — try again</span>
                        : ""}
                    </span>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={saveNote} disabled={noteStatus === "saving"}>
                      Save note
                    </Button>
                  </div>
                </div>

                {/* Summary */}
                {(() => {
                  const src = existing ?? { energy, mood, intention: intention.trim() || null, waterGoalMl }
                  return (
                    <div className="mt-1 space-y-1.5 text-sm text-muted-foreground text-left bg-background/60 rounded-xl px-4 py-3">
                      <p>
                        <span className="font-medium text-foreground">Energy:</span>{" "}
                        <span className="original-only">{ENERGY_OPTIONS.find(o => o.value === src.energy)?.emoji}{" "}</span>
                        {ENERGY_OPTIONS.find(o => o.value === src.energy)?.label}
                      </p>
                      <p>
                        <span className="font-medium text-foreground">Mood:</span>{" "}
                        <span className="original-only">{MOOD_OPTIONS.find(o => o.value === src.mood)?.emoji}{" "}</span>
                        {MOOD_OPTIONS.find(o => o.value === src.mood)?.label}
                      </p>
                      {src.intention && (
                        <p>
                          <span className="font-medium text-foreground">Focus:</span>{" "}
                          {src.intention}
                        </p>
                      )}
                      <p>
                        <span className="font-medium text-foreground">Water goal:</span>{" "}
                        {src.waterGoalMl >= 1000 ? `${src.waterGoalMl / 1000}L` : `${src.waterGoalMl}ml`}
                      </p>
                    </div>
                  )
                })()}

                <button
                  onClick={editCheckin}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Pencil className="h-3 w-3" /> Edit today&apos;s check-in
                </button>
              </CardContent>
            </Card>

            {/* Daily tags */}
            <Card>
              <CardContent className="pt-4 pb-4 px-4">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                  <span className="original-only">🏷️ Tag today</span>
                  <span className="crafted-only inline-flex items-center gap-1.5 normal-case tracking-normal font-medium">
                    <Tags className="h-3.5 w-3.5" /> Tag today
                  </span>
                </p>
                <DailyTags />
              </CardContent>
            </Card>

            {/* Quick actions */}
            <div className="grid grid-cols-2 gap-2">
              <Link href="/dashboard/habits" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium hover:bg-secondary/60 transition-colors active:scale-[0.97]">
                <span className="original-only text-lg">✅</span>
                <ListChecks className="crafted-only h-4 w-4 text-muted-foreground" /> Habits
              </Link>
              <Link href="/dashboard/intake" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium hover:bg-secondary/60 transition-colors active:scale-[0.97]">
                <span className="original-only text-lg">💧</span>
                <Droplets className="crafted-only h-4 w-4 text-muted-foreground" /> Intake
              </Link>
              <Link href="/dashboard/journal" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium hover:bg-secondary/60 transition-colors active:scale-[0.97]">
                <span className="original-only text-lg">📝</span>
                <NotebookPen className="crafted-only h-4 w-4 text-muted-foreground" /> Journal
              </Link>
              <Link href="/dashboard" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium hover:bg-secondary/60 transition-colors active:scale-[0.97]">
                <span className="original-only text-lg">🏠</span>
                <House className="crafted-only h-4 w-4 text-muted-foreground" />
                <span className="original-only">Dashboard</span>
                <span className="crafted-only">Today</span>
              </Link>
            </div>
          </div>
        )}
        </>}
        <RelevantPatterns categories={["stress", "places"]} keywords={["mood", "energy"]} limit={2} eyebrow="Mood & energy patterns" className="mt-4" />
      </div>
    </div>
    </div>
  )
}
