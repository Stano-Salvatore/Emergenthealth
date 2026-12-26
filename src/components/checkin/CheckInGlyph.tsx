"use client"

import type { LucideIcon } from "lucide-react"

/** Original keeps the emoji face; Crafted draws the matching Lucide stroke. */
export function CheckInGlyph({
  icon: Icon,
  emoji,
  className = "h-7 w-7",
}: {
  icon: LucideIcon
  emoji: string
  className?: string
}) {
  return (
    <>
      <span className="original-only text-2xl leading-none">{emoji}</span>
      <Icon className={`crafted-only text-foreground ${className}`} aria-hidden />
    </>
  )
}
