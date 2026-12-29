"use client"

import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

/** Raw keys and manual setup steps, hidden until someone asks for them. */
export function AdvancedSetup({
  children,
  label = "Advanced setup",
}: {
  children: React.ReactNode
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border border-border">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 min-h-11 text-left"
      >
        <span className="text-sm font-medium">{label}</span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground/50 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="space-y-3 px-3 pb-3">{children}</div>}
    </div>
  )
}
