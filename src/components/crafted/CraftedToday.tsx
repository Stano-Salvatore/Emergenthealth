"use client"

import Link from "next/link"
import { WeatherWidget } from "@/components/dashboard/WeatherWidget"
import { DailyBriefing } from "@/components/dashboard/DailyBriefing"
import { CraftedRingArc, ringToneColor } from "@/components/crafted/CraftedRingArc"
import { toggleSidebar } from "@/lib/ui-style"
import { craftedRings, ringColumns, type RingSource } from "@/lib/crafted-rings"
import { Menu, Settings } from "lucide-react"
import { RelevantPatterns } from "@/components/insights/RelevantPatterns"

export function CraftedToday({
  greeting,
  dateLabel,
  ringsHeading = "Today",
  source,
  goals,
  sourceLabel,
  sleepDebtH,
  vitals,
  gettingStarted,
}: {
  greeting: string
  dateLabel: string
  ringsHeading?: string
  source: RingSource
  goals: { sleepH: number; steps: number }
  sourceLabel: string
  sleepDebtH?: number | null
  vitals: React.ReactNode
  gettingStarted?: React.ReactNode
}) {
  const rings = craftedRings(source, goals)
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
            <p className="text-[11.5px] text-muted-foreground tabular-nums">
              {dateLabel}
              {" · "}
              <span className="inline-flex align-middle">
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

      {gettingStarted}

      {empty ? (
        <div className="border-l-2 border-primary pl-3.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-primary">Emergy</p>
          <p className="mt-1.5 text-[13.5px] leading-[1.55]">
            No sleep or vitals logged yet. Connect Health Connect or a wearable, or log your first day.
            Your personal baseline appears after a few nights.
          </p>
          <div className="mt-3 flex gap-2">
            <Link href="/dashboard/settings#health" className="rounded-lg bg-foreground px-3 py-2 text-xs font-semibold text-background">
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

      {empty ? (
        <div className="rounded-2xl border border-border bg-card px-3 py-4">
          <div className={`grid ${ringColumns(rings.length)} gap-1`}>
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
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{ringsHeading}</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">{sourceLabel}</span>
          </div>
          <div className={`grid ${ringColumns(rings.length)} gap-1`}>
            {rings.map(ring => (
              <div key={ring.key} className="px-1 py-1.5 text-center">
                <CraftedRingArc score={ring.score} color={ringToneColor(ring.tone)} />
                <p className="mt-1 text-xs font-medium text-muted-foreground">{ring.label}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums font-mono">{ring.primary}</p>
              </div>
            ))}
          </div>
          {sleepDebtH != null && (
            <div className="mt-1.5 flex items-baseline justify-between border-t border-border px-1.5 pt-2">
              <span className="text-[11px] text-muted-foreground">Sleep debt</span>
              <span className="text-[13px] font-semibold tabular-nums text-foreground">
                {Math.max(0, sleepDebtH).toFixed(1)}h
              </span>
            </div>
          )}
        </div>
      )}

      {vitals}

      {!empty && <RelevantPatterns limit={2} eyebrow="Patterns" />}
    </div>
  )
}
