"use client"

import { useState, type ReactNode } from "react"
import { Info } from "lucide-react"
import { cn } from "@/lib/utils"

/** A long methodology or caveat, tucked behind a tap so the card stays scannable. */
export function InfoNote({
  children,
  label = "How this is measured",
  className,
}: {
  children: ReactNode
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn("space-y-1.5", className)}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-label={label}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground"
      >
        <Info className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && (
        <div className="text-[11px] text-muted-foreground/90 leading-relaxed border-l-2 border-border pl-2 space-y-1.5">
          {children}
        </div>
      )}
    </div>
  )
}
