"use client"

import { useState } from "react"
import Link from "next/link"
import { Check, ChevronRight, ClipboardCheck, HeartPulse, ListChecks, RotateCcw, X } from "lucide-react"
import { useLocalSetting } from "@/lib/use-client-value"

const DISMISS_KEY = "quickstart_dismissed_v1"
const SHOW_DAYS = 14

function notDismissed(): boolean {
  try {
    return !localStorage.getItem(DISMISS_KEY)
  } catch {
    return true
  }
}

export function CraftedGettingStarted({
  hasCheckin,
  hasHabits,
  hasSource,
  skippedOnboarding,
  accountAgeDays,
}: {
  hasCheckin: boolean
  hasHabits: boolean
  hasSource: boolean
  skippedOnboarding: boolean
  accountAgeDays: number | null
}) {
  const [notHidden, setNotHidden] = useLocalSetting(notDismissed, false)
  const [gone, setGone] = useState(false)
  const visible = !gone && notHidden && accountAgeDays != null && accountAgeDays < SHOW_DAYS

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, "1") } catch { /* private mode */ }
    setNotHidden(false)
    setGone(true)
  }

  const links = [
    { href: "/dashboard/checkin", label: "First check-in", hint: "Energy, mood, and an intention", icon: ClipboardCheck, done: hasCheckin },
    { href: "/dashboard/settings#health", label: "Connect a data source", hint: "Health Connect, Oura, or another wearable", icon: HeartPulse, done: hasSource },
    { href: "/dashboard/habits", label: "Add a habit", hint: "Something small you can keep", icon: ListChecks, done: hasHabits },
    ...(skippedOnboarding
      ? [{ href: "/onboarding", label: "Reopen setup", hint: "The first-run questions, if you skipped them", icon: RotateCcw, done: false }]
      : []),
  ]
  if (!visible || links.every(l => l.done)) return null

  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Getting started</p>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss getting started"
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="mt-1">
        {links.map(item => (
          <li key={item.href}>
            <Link href={item.href} className="flex items-center gap-3 py-2.5">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.done ? "bg-status-on/15 text-status-on" : "bg-secondary/70 text-muted-foreground"}`}>
                {item.done ? <Check className="h-4 w-4" /> : <item.icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-medium ${item.done ? "text-muted-foreground line-through" : "text-foreground"}`}>{item.label}</span>
                <span className="block text-xs text-muted-foreground">{item.hint}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
