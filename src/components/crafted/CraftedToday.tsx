"use client"

import { useState } from "react"
import Link from "next/link"
import { WeatherWidget } from "@/components/dashboard/WeatherWidget"
import { DailyBriefing } from "@/components/dashboard/DailyBriefing"
import { CraftedRingArc, ringToneColor } from "@/components/crafted/CraftedRingArc"
import { toggleSidebar } from "@/lib/ui-style"
import { craftedRings, type RingSource } from "@/lib/crafted-rings"
import { Menu, Settings } from "lucide-react"

export function CraftedToday({
  greeting,
  dateLabel,
  source,
  goals,
  sourceLabel,
  vitals,
}: {
  greeting: string
  dateLabel: string
  source: RingSource
  goals: { sleepH: number; steps: number }
  sourceLabel: string
  vitals: React.ReactNode
}) {
  const rings = craftedRings(source, goals)
  const [selected, setSelected] = useState(rings[0]?.key ?? "sleep")
  const empty = rings.every(r => r.score == null && r.primary === "—")

  return (
    <div className="crafted-only space-y-4 pb-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="Open menu"
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card lg:hidden"
          >
            <Menu className="h-4 w-4 text-muted-foreground" />
          </button>
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted-foreground tabular-nums uppercase tracking-wide">
              {dateLabel}
              <span className="mx-1.5 text-border">·</span>
              <span className="inline-flex align-middle normal-case tracking-normal">
                <WeatherWidget compact />
              </span>
            </p>
            <h1 className="mt-0.5 text-[21px] font-semibold tracking-[-0.025em]">{greeting}</h1>
          </div>
        </div>
        <Link
          href="/dashboard/settings"
          aria-label="Settings"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card"
        >
          <Settings className="h-4 w-4 text-muted-foreground" />
        </Link>
      </div>

      {empty ? (
        <div className="rounded-2xl border border-border bg-card px-3 py-4">
          <div className="grid grid-cols-3 gap-1">
            {rings.map(r => (
              <div key={r.key} className="text-center">
                <CraftedRingArc score={null} color={ringToneColor(r.tone)} />
                <p className="mt-1.5 text-xs text-muted-foreground">{r.label}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card px-2.5 pt-3 pb-2.5">
          <div className="mb-2 flex items-center justify-between px-1.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Today</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">{sourceLabel}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {rings.map(ring => {
              const active = ring.key === selected
              return (
                <button
                  key={ring.key}
                  type="button"
                  onClick={() => setSelected(ring.key)}
                  className={`rounded-xl px-1 py-1.5 text-center ${active ? "bg-secondary" : ""}`}
                >
                  <CraftedRingArc score={ring.score} color={ringToneColor(ring.tone)} active={active} />
                  <p className={`mt-1 text-xs ${active ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}>
                    {ring.label}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">{ring.primary}</p>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {empty ? (
        <div className="border-l-2 border-primary pl-3.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-primary">Emergy</p>
          <p className="mt-1.5 text-[13.5px] leading-[1.55]">
            No sleep or vitals logged yet. Connect Health Connect or a wearable, or log your first day —
            your personal baseline appears after a few nights.
          </p>
          <div className="mt-3 flex gap-2">
            <Link href="/dashboard/settings#data-connections" className="rounded-lg bg-foreground px-3 py-2 text-xs font-semibold text-background">
              Connect source
            </Link>
            <Link href="/dashboard/health" className="rounded-lg border border-border px-3 py-2 text-xs">
              Log manually
            </Link>
          </div>
        </div>
      ) : (
        <DailyBriefing layout="crafted" />
      )}

      {vitals}
    </div>
  )
}
