"use client"

import Link from "next/link"
import { useIsCrafted } from "@/lib/ui-style"
import { jumpToSettings } from "@/lib/settings-jump"

export function CraftedSettingsLinks() {
  const crafted = useIsCrafted()

  if (!crafted) return null

  return (
    <div className="space-y-1">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground pb-1">
        Privacy & account
      </p>
      <Link href="/privacy" className="flex items-center justify-between border-b border-border py-2.5 text-sm min-h-11">
        Privacy policy <span className="text-muted-foreground">›</span>
      </Link>
      <Link href="/terms" className="flex items-center justify-between border-b border-border py-2.5 text-sm min-h-11">
        Terms <span className="text-muted-foreground">›</span>
      </Link>
      <a
        href="#delete-account"
        onClick={e => {
          e.preventDefault()
          jumpToSettings("#delete-account")
        }}
        className="flex items-center justify-between border-b border-border py-2.5 text-sm text-destructive min-h-11"
      >
        Delete account & data <span className="text-muted-foreground">›</span>
      </a>
    </div>
  )
}
