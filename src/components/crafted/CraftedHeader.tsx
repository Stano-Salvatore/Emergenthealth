"use client"

import Link from "next/link"
import { Menu, Settings } from "lucide-react"
import { toggleSidebar } from "@/lib/ui-style"

export function CraftedHeader({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string
  title?: string
  action?: React.ReactNode
}) {
  const labelled = Boolean(eyebrow || title)
  return (
    <div className={`crafted-only flex justify-between gap-3 ${labelled ? "items-start" : "items-center"}`}>
      <div className={`flex gap-2 min-w-0 ${labelled ? "items-start" : "items-center"}`}>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Open menu"
          className={`${labelled ? "mt-0.5 " : ""}flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card`}
        >
          <Menu className="h-4 w-4 text-muted-foreground" />
        </button>
        {labelled && (
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground tabular-nums">
                {eyebrow}
              </p>
            )}
            {title && (
              <h1 className="text-[21px] font-semibold tracking-[-0.025em] leading-tight">{title}</h1>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        <Link
          href="/dashboard/settings"
          aria-label="Settings"
          className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-card"
        >
          <Settings className="h-4 w-4 text-muted-foreground" />
        </Link>
      </div>
    </div>
  )
}
