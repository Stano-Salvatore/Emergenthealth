"use client"

import type { LucideIcon } from "lucide-react"

/** Original keeps the emoji; Crafted draws the matching Lucide stroke. */
export function CraftedGlyph({
  icon: Icon,
  emoji,
  className = "h-4 w-4",
  emojiClassName = "",
}: {
  icon: LucideIcon
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  return (
    <>
      <span className={`original-only leading-none ${emojiClassName}`} aria-hidden>{emoji}</span>
      <Icon className={`crafted-only inline text-muted-foreground ${className}`} aria-hidden />
    </>
  )
}
