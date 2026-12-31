"use client"

import { useEffect, useRef, useState } from "react"
import { Calendar } from "lucide-react"
import { cn } from "@/lib/utils"

/** Format YYYY-MM-DD as European DD/MM/YYYY (en-GB). */
export function formatEuroDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!m) return iso
  return `${m[3]}/${m[2]}/${m[1]}`
}

/** Parse DD/MM/YYYY (or YYYY-MM-DD) into YYYY-MM-DD, or null if invalid. */
export function parseEuroDate(text: string): string | null {
  const trimmed = text.trim()
  const eu = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed)
  if (eu) {
    const day = Number(eu[1])
    const month = Number(eu[2])
    const year = Number(eu[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    const d = new Date(Date.UTC(year, month - 1, day))
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (iso) return trimmed
  return null
}

export function EuroDateInput({
  value,
  onChange,
  min,
  max,
  className,
  ariaLabel = "Date (DD/MM/YYYY)",
}: {
  value: string
  onChange: (iso: string) => void
  min?: string
  max?: string
  className?: string
  ariaLabel?: string
}) {
  const [draft, setDraft] = useState(() => formatEuroDate(value))
  const pickerRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft(formatEuroDate(value))
  }, [value])

  function handleTextChange(next: string) {
    setDraft(next)
    const parsed = parseEuroDate(next)
    if (parsed) onChange(parsed)
  }

  function handleBlur() {
    const parsed = parseEuroDate(draft)
    if (parsed) {
      onChange(parsed)
      setDraft(formatEuroDate(parsed))
    } else {
      setDraft(formatEuroDate(value))
    }
  }

  function openPicker() {
    const el = pickerRef.current
    if (!el) return
    if (typeof el.showPicker === "function") {
      try { el.showPicker(); return } catch { /* fallback */ }
    }
    el.focus()
    el.click()
  }

  return (
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        placeholder="DD/MM/YYYY"
        value={draft}
        onChange={e => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 pr-8 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring tabular-nums",
          className,
        )}
      />
      <button
        type="button"
        onClick={openPicker}
        aria-label="Choose date"
        className="absolute right-2 text-muted-foreground hover:text-foreground transition-colors"
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        max={max}
        onChange={e => { if (e.target.value) onChange(e.target.value) }}
        className="sr-only"
      />
    </div>
  )
}
