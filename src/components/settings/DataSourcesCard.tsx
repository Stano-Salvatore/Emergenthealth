"use client"

import { useEffect, useState } from "react"
import {
  Activity, Check, ChevronDown, CircleDot, Droplets, Flame, Footprints, Gauge, HeartPulse, Info,
  Loader2, Moon, Scale, Thermometer, Timer, Wind, Zap, type LucideIcon,
} from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { agoLabel } from "@/lib/sync-status"
import { sourceLabel, type DataSourcesView, type MetricRow, type SourceOption } from "@/lib/data-sources"

const ICONS: Record<string, LucideIcon> = {
  sleep: Moon, steps: Footprints, activeMinutes: Timer, caloriesBurned: Flame, totalCalories: Flame,
  restingHR: HeartPulse, hrv: Activity, spo2: Droplets, skinTemp: Thermometer, breathingRate: Wind,
  readinessScore: Gauge, activityScore: Zap, weight: Scale,
}

const DOT = { ok: "bg-status-on", stale: "bg-status-watch", failed: "bg-status-off", never: "bg-muted-foreground/40" }

function dayLabel(iso: string | null): string {
  if (!iso) return ""
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
}

function InfoToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={label}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground">
      <Info className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="space-y-1.5 border-l-2 border-border pl-2 text-[11px] leading-relaxed text-muted-foreground">{children}</div>
}

function Reading({ o }: { o: SourceOption | null }) {
  if (!o?.value) return <span className="shrink-0 text-xs text-muted-foreground">No data yet</span>
  return (
    <span className="shrink-0 text-right">
      <span className="block font-mono text-xs tabular-nums text-foreground">{o.value}</span>
      <span className="block font-mono text-[10.5px] tabular-nums text-muted-foreground">{dayLabel(o.date)}</span>
    </span>
  )
}

function Row({ m, open, busy, onToggle, onPick }: {
  m: MetricRow; open: boolean; busy: boolean; onToggle: () => void; onPick: (source: string) => void
}) {
  const Icon = ICONS[m.id] ?? CircleDot
  const now = m.current?.label
  const sub = m.choice === "auto" ? (now ? `Automatic · ${now}` : "Automatic") : sourceLabel(m.choice)
  const choices: SourceOption[] = [{ source: "auto", label: "Automatic", value: null, date: null }, ...m.options]
  return (
    <li className="border-t border-border/50">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 py-2.5 text-left">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-foreground">{m.label}</span>
          <span className="block truncate text-xs text-muted-foreground">{sub}</span>
        </span>
        <Reading o={m.current} />
        {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          : <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />}
      </button>
      {open && (
        <div role="radiogroup" aria-label={`Source for ${m.label}`} className="mb-3 ml-7 overflow-hidden rounded-lg border border-border">
          {choices.map((o, i) => {
            const on = o.source === m.choice
            return (
              <button key={o.source} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => !on && onPick(o.source)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left ${i ? "border-t border-border/50" : ""} ${on ? "bg-muted/50" : "hover:bg-muted/30"}`}>
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">{on && <Check className="h-4 w-4 text-primary" aria-hidden />}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[13px] text-foreground ${on ? "font-medium" : ""}`}>{o.label}</span>
                  {o.source === "auto" && <span className="block text-[11px] text-muted-foreground">The app picks for you</span>}
                </span>
                {o.source !== "auto" && <Reading o={o} />}
              </button>
            )
          })}
        </div>
      )}
    </li>
  )
}

export function DataSourcesCard() {
  const [view, setView] = useState<DataSourcesView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [info, setInfo] = useState(false)
  const [aiInfo, setAiInfo] = useState(false)

  useEffect(() => {
    let live = true
    fetch("/api/data-sources", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error(); return r.json() as Promise<DataSourcesView> })
      .then(v => { if (live) setView(v) })
      .catch(() => { if (live) setError("Couldn't load your data sources.") })
    return () => { live = false }
  }, [])

  async function save(id: string, body: object) {
    setBusy(id); setError(null); setSaved(null)
    try {
      const r = await fetch("/api/data-sources", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error()
      const v = await r.json() as DataSourcesView & { changed: number }
      setView(v)
      setSaved(v.changed ? `Saved. ${v.changed} ${v.changed === 1 ? "day" : "days"} updated.` : "Saved.")
    } catch {
      setError("That didn't save. Try again.")
    } finally { setBusy(null) }
  }

  const ai = view?.excludeOuraFromAi ?? false
  return (
    <Card>
      <CardContent className="space-y-3 pb-4 pt-4">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium">Data sources</p>
          <InfoToggle open={info} onToggle={() => setInfo(v => !v)} label="How data sources work" />
        </div>
        {info && (
          <Note>
            <p>When two devices measure the same thing, only one value is used for each day. Values are never added together.</p>
            <p>Automatic prefers Oura when it has a reading and fills the gaps from your other sources.</p>
            <p>A source you pick is used on every day it has a reading, past days included. On other days the automatic value stays.</p>
            <p>Sleep moves as a whole night, with its stages and times. The phone estimate has no stages and is rougher than a wearable.</p>
          </Note>
        )}

        {!view && !error && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Loading</p>}
        {error && <p role="alert" className="text-xs text-status-off">{error}</p>}

        {view && view.freshness.length > 0 && (
          <ul className="space-y-1.5">
            {view.freshness.map(f => (
              <li key={f.id} className="text-xs">
                <div className="flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[f.state]}`} aria-hidden />
                  <span className="flex-1 text-foreground">{f.label}</span>
                  <span className={f.state === "ok" || f.state === "never" ? "text-muted-foreground" : "text-status-watch"}>
                    {f.state === "never" ? "Not synced yet" : f.state === "failed" ? `Sync failed ${agoLabel(f.at ?? undefined)}` : `Last synced ${agoLabel(f.at ?? undefined)}`}
                  </span>
                </div>
                {(f.note || f.state === "stale") && <p className="ml-3.5 mt-0.5 text-[11px] text-muted-foreground">{f.note ?? "This is older than usual, so recent days may be missing"}</p>}
              </li>
            ))}
          </ul>
        )}

        {view && view.metrics.length === 0 && <p className="text-xs text-muted-foreground">Connect a wearable or log a day, and your sources will show up here.</p>}
        {view && view.metrics.length > 0 && (
          <ul className="border-b border-border/50">
            {view.metrics.map(m => (
              <Row key={m.id} m={m} open={open === m.id} busy={busy === m.id}
                onToggle={() => setOpen(o => (o === m.id ? null : m.id))}
                onPick={source => save(m.id, { metric: m.id, source })} />
            ))}
          </ul>
        )}
        <p aria-live="polite" className={saved ? "text-xs text-muted-foreground" : "sr-only"}>{saved}</p>

        {view?.hasOura && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <p className="min-w-0 text-sm">Don&apos;t send Oura data to Emergy AI</p>
              <InfoToggle open={aiInfo} onToggle={() => setAiInfo(v => !v)} label="What this switch does" />
              <span className="flex-1" />
              <button type="button" role="switch" aria-checked={ai} aria-label="Don't send Oura data to Emergy AI" disabled={busy != null}
                onClick={() => save("ai", { excludeOuraFromAi: !ai })}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${ai ? "bg-primary" : "border border-border bg-secondary"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${ai ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </div>
            {aiInfo && (
              <Note>
                <p>Emergy&apos;s chat, daily brief, weekly review and health report will use only your other sources, such as Health Connect. Your screens keep showing Oura.</p>
                <p>Earlier chat replies and saved patterns are left out too. Facts Emergy already remembers and outside assistants you connected yourself are not affected.</p>
              </Note>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
