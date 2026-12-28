"use client"

import { useEffect, useRef, useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import {
  overlayFilterActive, type OverlayFilter,
} from "@/lib/calendar-overlay-filter"

const ROWS: { key: keyof OverlayFilter; label: string }[] = [
  { key: "checkins", label: "Location check-ins" },
  { key: "reminders", label: "Reminders" },
  { key: "summaries", label: "Daily summaries" },
]

export function OverlayFilterButton({
  filter,
  onChange,
}: {
  filter: OverlayFilter
  onChange: (next: OverlayFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const active = overlayFilterActive(filter)

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label="Filter calendar overlays"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="relative flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
      >
        <SlidersHorizontal className="h-4 w-4" />
        {active && (
          <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 z-40 w-52 rounded-2xl border border-border bg-background shadow-xl shadow-black/30 p-2">
          <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Show on calendar</p>
          {ROWS.map(row => (
            <label key={row.key} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-secondary/50 cursor-pointer">
              <span>{row.label}</span>
              <input
                type="checkbox"
                checked={filter[row.key]}
                onChange={() => onChange({ ...filter, [row.key]: !filter[row.key] })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
