"use client"

import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { DailyBriefing } from "@/components/dashboard/DailyBriefing"
import { WeatherGlyph } from "@/components/dashboard/WeatherGlyph"
import { weatherLabel, plainOutfit } from "@/lib/weather-codes"
import { isUpcoming } from "@/lib/day-events"
import {
  CalendarDays, ChevronRight, Droplets, Moon, Shirt, Sunrise, Target,
} from "lucide-react"

type Period = "morning" | "afternoon" | "evening"

export interface BriefDayOutlook { date: string; max: number; min: number; code: number; rainPct: number }
export interface BriefTargets {
  steps: { value: number | null; goal: number }
  hydrationMl: { value: number; goal: number }
  habits: { done: number; due: number }
  lastSyncedAt: string | null
}
export interface BriefTodayData {
  calendar: { id: string; title: string; start: string; end: string }[]
  tomorrow?: { id: string; title: string; start: string; end: string; isAllDay: boolean }[]
  sleep: { hours: number | null; sleepScore: number | null; readiness: number | null; adequate: boolean | null; debtH?: number | null }
  weather: { current: { temp: number; code: number }; hourly: { hour: string; temp: number; code: number; rainPct: number }[] } | null
  daily?: { today: BriefDayOutlook; tomorrow: BriefDayOutlook } | null
  outfit: string
  targets?: BriefTargets | null
  bedtime?: { target: string; basis: "ring" | "phone"; sample: number; debtH: number | null } | null
}
export interface BriefCheckIn { energy: number; mood: number; intention: string | null; waterGoalMl: number }

const MOODS = ["", "Low", "Meh", "Neutral", "Good", "Great"]
const ENERGY = ["", "Exhausted", "Tired", "OK", "Good", "Amazing"]

function eventTime(iso: string): string {
  if (!iso.includes("T")) return "All day"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function syncedLabel(iso: string | null): string {
  if (!iso) return "Not synced yet today"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const sameDay = d.toDateString() === new Date().toDateString()
  return `Last synced ${sameDay ? "" : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " "}${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
}

function debtLabel(h: number | null | undefined): string {
  if (h == null) return "—"
  return `${Math.max(0, h).toFixed(1)}h`
}

function Ring({ value, goal, hue, label, display }: { value: number | null; goal: number; hue: string; label: string; display: string }) {
  const r = 22
  const c = 2 * Math.PI * r
  const frac = value == null || goal <= 0 ? 0 : Math.min(1, value / goal)
  return (
    <div className="flex items-center gap-3 min-w-0">
      <svg width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={`${label}: ${display}`} className="shrink-0">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--crafted-track, var(--border))" strokeWidth="6" />
        <circle
          cx="28" cy="28" r={r} fill="none" stroke={hue} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c * (1 - frac)}`} transform="rotate(-90 28 28)"
        />
      </svg>
      <div className="min-w-0">
        <p className="text-lg font-semibold tabular-nums font-mono leading-tight text-foreground">{display}</p>
        <p className="text-[11px] text-muted-foreground">{label}</p>
      </div>
    </div>
  )
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
      {value === "—" || value === "No data" ? (
        <p className="text-sm text-muted-foreground tabular-nums font-mono">{value === "—" ? "—" : "No data"}</p>
      ) : (
        <p className="text-2xl font-semibold tabular-nums font-mono text-foreground leading-tight">
          {value}{unit && <span className="text-sm font-normal text-muted-foreground ml-1">{unit}</span>}
        </p>
      )}
    </div>
  )
}

export function CraftedBrief({
  period,
  today,
  checkin,
  loading,
  renderedAt,
}: {
  period: Period
  today: BriefTodayData | null
  checkin: BriefCheckIn | null
  loading: boolean
  renderedAt: number
}) {
  const isEvening = period === "evening"
  const daily = today?.daily ?? null
  const tomorrowEvents = today?.tomorrow ?? []
  const targets = today?.targets ?? null
  const nextEvent = today?.calendar?.find(e => isUpcoming(e, renderedAt)) ?? null
  const showLastNight = today?.sleep.hours != null || today?.sleep.readiness != null || today?.sleep.debtH != null

  return (
    <div className="crafted-only space-y-4 max-w-2xl">
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map(i => <div key={i} className="h-24 rounded-2xl bg-secondary/40 animate-pulse" />)}
        </div>
      ) : (
        <>
          <DailyBriefing layout="crafted" />

          {showLastNight && (
            <Card>
              <CardContent className="pt-4 pb-4">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-3">
                  Last night
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <Metric
                    label="Sleep"
                    value={today?.sleep.hours != null ? today.sleep.hours.toFixed(1) : "No data"}
                    unit={today?.sleep.hours != null ? "hrs" : undefined}
                  />
                  <Metric
                    label="Readiness"
                    value={today?.sleep.readiness != null ? String(today.sleep.readiness) : "No data"}
                    unit={today?.sleep.readiness != null ? "/100" : undefined}
                  />
                  <Metric
                    label="Sleep debt"
                    value={debtLabel(today?.sleep.debtH)}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {!isEvening && (
            <>
              {today?.weather && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-2 flex items-center gap-1.5">
                      <WeatherGlyph code={today.weather.current.code} className="h-3.5 w-3.5" />
                      Weather · <span className="tabular-nums font-mono normal-case tracking-normal">{today.weather.current.temp}°C</span>
                    </p>
                    <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
                      {today.weather.hourly.slice(0, 8).map(h => (
                        <div key={h.hour} className="flex flex-col items-center gap-0.5 shrink-0">
                          <span className="text-[11px] text-muted-foreground tabular-nums">{h.hour}</span>
                          <WeatherGlyph code={h.code} className="h-4 w-4 text-muted-foreground" />
                          <span className="text-xs font-medium tabular-nums font-mono">{h.temp}°</span>
                          {h.rainPct > 30 && (
                            <span className="text-[10px] text-muted-foreground tabular-nums font-mono inline-flex items-center gap-0.5">
                              <Droplets className="h-2.5 w-2.5" /> {h.rainPct}%
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                    {today.outfit && (
                      <p className="text-xs text-muted-foreground mt-2 flex items-start gap-1.5">
                        <Shirt className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        {plainOutfit(today.outfit)}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              {checkin?.intention && (
                <Card>
                  <CardContent className="pt-4 pb-4 flex items-start gap-2.5">
                    <Target className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <div>
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-0.5">Your focus today</p>
                      <p className="text-sm">{checkin.intention}</p>
                    </div>
                  </CardContent>
                </Card>
              )}

              {!checkin && (
                <Link href="/dashboard/checkin" className="block">
                  <Card className="hover:bg-secondary/60 transition-colors">
                    <CardContent className="pt-4 pb-4 flex items-center justify-between gap-3">
                      <Sunrise className="h-5 w-5 text-primary shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">Start your day with a check-in</p>
                        <p className="text-xs text-muted-foreground mt-0.5">Log energy, mood and focus</p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </CardContent>
                  </Card>
                </Link>
              )}
            </>
          )}

          {isEvening && (
            <>
              {today?.weather && daily && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <WeatherGlyph code={today.weather.current.code} className="h-8 w-8 text-muted-foreground" />
                        <div>
                          <p className="text-2xl font-semibold tabular-nums font-mono leading-tight">{today.weather.current.temp}°</p>
                          <p className="text-xs text-muted-foreground">{weatherLabel(today.weather.current.code)} now</p>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground text-right tabular-nums font-mono">
                        H {daily.today.max}° · L {daily.today.min}°
                      </p>
                    </div>
                    <div className="border-t border-border/50 mt-3 pt-2 space-y-1.5">
                      {([["Today", daily.today], ["Tomorrow", daily.tomorrow]] as const).map(([label, d]) => (
                        <div key={label} className="flex items-center justify-between gap-3 text-sm">
                          <span className="font-medium w-20">{label}</span>
                          <span className="text-xs text-muted-foreground tabular-nums font-mono w-14 inline-flex items-center gap-1">
                            <Droplets className="h-3 w-3" /> {d.rainPct}%
                          </span>
                          <WeatherGlyph code={d.code} className="h-4 w-4 text-muted-foreground" />
                          <span className="tabular-nums font-mono w-16 text-right">
                            <span className="font-medium">{d.max}°</span>{" "}
                            <span className="text-muted-foreground">{d.min}°</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {tomorrowEvents.length > 0 && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-sm mb-2">
                      You have <span className="font-medium tabular-nums">{tomorrowEvents.length} {tomorrowEvents.length === 1 ? "event" : "events"}</span> tomorrow.
                    </p>
                    <div className="space-y-1.5">
                      {tomorrowEvents.slice(0, 4).map(e => (
                        <div key={e.id} className="flex items-center gap-2 text-sm rounded-lg bg-secondary/40 px-3 py-2">
                          <span className="h-4 w-1 rounded-full bg-primary shrink-0" aria-hidden />
                          <span className="text-muted-foreground tabular-nums shrink-0">{e.isAllDay ? "All day" : eventTime(e.start)}</span>
                          <span className="truncate">{e.title}</span>
                        </div>
                      ))}
                      {tomorrowEvents.length > 4 && (
                        <p className="text-[11px] text-muted-foreground">and {tomorrowEvents.length - 4} more</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {targets && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-sm mb-3">
                      {(() => {
                        const met = [
                          targets.steps.value != null && targets.steps.value >= targets.steps.goal,
                          targets.hydrationMl.value >= targets.hydrationMl.goal,
                          targets.habits.due > 0 && targets.habits.done >= targets.habits.due,
                        ].filter(Boolean).length
                        const total = targets.habits.due > 0 ? 3 : 2
                        return met === total
                          ? `All ${total} of today's targets reached.`
                          : `${met} of ${total} daily targets reached. ${total - met === 1 ? "One" : "The rest"} can wait for tomorrow.`
                      })()}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Ring
                        value={targets.steps.value} goal={targets.steps.goal} hue="var(--domain-move)" label={`of ${targets.steps.goal.toLocaleString()} steps`}
                        display={targets.steps.value != null ? targets.steps.value.toLocaleString() : "—"}
                      />
                      <Ring
                        value={targets.hydrationMl.value} goal={targets.hydrationMl.goal} hue="var(--domain-fuel)" label={`of ${(targets.hydrationMl.goal / 1000).toFixed(1)} L`}
                        display={`${(targets.hydrationMl.value / 1000).toFixed(1)} L`}
                      />
                      {targets.habits.due > 0 && (
                        <Ring
                          value={targets.habits.done} goal={targets.habits.due} hue="var(--primary)" label={`of ${targets.habits.due} habits`}
                          display={`${targets.habits.done}`}
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground text-right mt-3 tabular-nums">{syncedLabel(targets.lastSyncedAt)}</p>
                    {today?.bedtime && (
                      <p className="text-sm mt-3 pt-3 border-t border-border/60">
                        Tonight aim for ~<span className="font-medium tabular-nums font-mono">{today.bedtime.target}</span> — {
                          today.bedtime.basis === "ring"
                            ? "your best nights started around then"
                            : "when your phone usually goes down for the night"
                        }{today.bedtime.debtH != null ? `. You're about ${today.bedtime.debtH}h short of your sleep goal this week, so a little earlier pays it back` : ""}.
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              {checkin && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-3">Today&apos;s check-in</p>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground mb-0.5">Energy</p>
                        <p>{ENERGY[checkin.energy] ?? "—"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground mb-0.5">Mood</p>
                        <p>{MOODS[checkin.mood] ?? "—"}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {nextEvent && (
                <Card>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1 flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5" /> Still on your calendar
                    </p>
                    <p className="text-sm">
                      <span className="text-muted-foreground tabular-nums font-mono mr-2">{eventTime(nextEvent.start)}</span>
                      {nextEvent.title}
                    </p>
                  </CardContent>
                </Card>
              )}

              <Link href="/dashboard/journal" className="block">
                <Card className="hover:bg-secondary/60 transition-colors">
                  <CardContent className="pt-4 pb-4 flex items-center justify-between gap-3">
                    <Moon className="h-5 w-5 text-primary shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">Wind down with a reflection</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Jot a line in your journal before bed</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </CardContent>
                </Card>
              </Link>
            </>
          )}
        </>
      )}
    </div>
  )
}
