import type { CSSProperties } from "react"
import type { CalendarEvent } from "@/lib/calendar-event-model"

// Original keeps the Google-style vivid palette. Crafted hashes into calm
// semantic tones unless the phone calendar already assigned a colour.

export const ORIGINAL_PALETTE = [
  { solid: "bg-blue-600",    light: "bg-blue-500/15 border-l-2 border-blue-500",    dot: "bg-blue-500",    chip: "bg-blue-500/20 text-blue-300 border-l-2 border-blue-500" },
  { solid: "bg-violet-600",  light: "bg-violet-500/15 border-l-2 border-violet-500",  dot: "bg-violet-500",  chip: "bg-violet-500/20 text-violet-300 border-l-2 border-violet-500" },
  { solid: "bg-emerald-600", light: "bg-emerald-500/15 border-l-2 border-emerald-500", dot: "bg-emerald-500", chip: "bg-emerald-500/20 text-emerald-300 border-l-2 border-emerald-500" },
  { solid: "bg-orange-500",  light: "bg-orange-500/15 border-l-2 border-orange-500",  dot: "bg-orange-500",  chip: "bg-orange-500/20 text-orange-300 border-l-2 border-orange-500" },
  { solid: "bg-rose-600",    light: "bg-rose-500/15 border-l-2 border-rose-500",    dot: "bg-rose-500",    chip: "bg-rose-500/20 text-rose-300 border-l-2 border-rose-500" },
  { solid: "bg-cyan-600",    light: "bg-cyan-500/15 border-l-2 border-cyan-500",    dot: "bg-cyan-500",    chip: "bg-cyan-500/20 text-cyan-300 border-l-2 border-cyan-500" },
]

/** Warm terracotta, sage, slate, amber, plum, stone — readable on cream and matte dark. */
export const CRAFTED_PALETTE = [
  "#C96A4A",
  "#5E8A6A",
  "#5E7194",
  "#B8863A",
  "#8A6F86",
  "#7A6E62",
] as const

function hashTitle(title: string): number {
  let h = 0
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0
  return h
}

export function originalColorFor(title: string) {
  return ORIGINAL_PALETTE[hashTitle(title) % ORIGINAL_PALETTE.length]
}

export function craftedColorFor(title: string): string {
  return CRAFTED_PALETTE[hashTitle(title) % CRAFTED_PALETTE.length]
}

export function normHex(color?: string | null): string | null {
  if (!color) return null
  const s = color.trim()
  return /^#?[0-9a-fA-F]{6}$/.test(s) ? (s.startsWith("#") ? s : `#${s}`) : null
}

export function eventAccentHex(event: CalendarEvent, crafted: boolean): string {
  return normHex(event.color) ?? (crafted ? craftedColorFor(event.title) : "")
}

/** Ink that stays readable on a solid calendar colour (yellow stays dark, navy stays light). */
export function contrastInk(hex: string): string {
  const raw = hex.replace("#", "")
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return "var(--foreground)"
  const n = parseInt(raw, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const y = (r * 299 + g * 587 + b * 114) / 1000
  return y > 170 ? "#1E1A17" : "#FAF3EA"
}

export function eventVisual(
  event: CalendarEvent,
  variant: "chip" | "block" | "accent" | "dot" | "pill" | "bar",
  crafted: boolean,
): { className?: string; style?: CSSProperties } {
  if (variant === "pill" || variant === "bar") {
    const tone = eventAccentHex(event, true) || craftedColorFor(event.title)
    if (variant === "pill") {
      return {
        style: {
          backgroundColor: `color-mix(in srgb, ${tone} 26%, var(--card))`,
          color: "var(--foreground)",
        },
      }
    }
    return { style: { backgroundColor: tone, color: contrastInk(tone) } }
  }

  const hex = normHex(event.color)
  if (!crafted) {
    if (!hex) {
      const c = originalColorFor(event.title)
      if (variant === "chip") return { className: c.chip }
      if (variant === "dot") return { className: c.dot }
      if (variant === "accent") return { className: c.solid }
      return { className: c.solid }
    }
    if (variant === "accent" || variant === "dot") return { style: { backgroundColor: hex } }
    return { style: { backgroundColor: `${hex}33`, borderLeft: `3px solid ${hex}` } }
  }

  const tone = hex ?? craftedColorFor(event.title)
  if (variant === "accent" || variant === "dot") return { style: { backgroundColor: tone } }
  return {
    style: {
      backgroundColor: `${tone}29`,
      borderLeft: `3px solid ${tone}`,
      color: "var(--foreground)",
    },
  }
}
