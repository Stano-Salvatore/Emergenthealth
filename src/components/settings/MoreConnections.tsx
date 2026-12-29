"use client"

import { useEffect, useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { SETTINGS_JUMP_EVENT } from "@/lib/settings-jump"

const CHILD_HASHES = new Set(["github", "rescuetime", "lastfm", "more-connections"])

/** Niche API-key integrations, tucked away until someone actually wants them. */
export function MoreConnections({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const apply = (hashOverride?: string) => {
      const hash = hashOverride ?? window.location.hash.slice(1)
      if (CHILD_HASHES.has(hash)) setOpen(true)
    }
    const onHash = () => apply()
    const onJump = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail
      apply(typeof detail === "string" ? detail : undefined)
    }
    apply()
    window.addEventListener("hashchange", onHash)
    window.addEventListener(SETTINGS_JUMP_EVENT, onJump)
    return () => {
      window.removeEventListener("hashchange", onHash)
      window.removeEventListener(SETTINGS_JUMP_EVENT, onJump)
    }
  }, [])

  return (
    <div id="more-connections" className="scroll-mt-4 rounded-xl border border-border">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 min-h-11 text-left"
      >
        <span>
          <span className="block text-sm font-medium">More connections</span>
          <span className="block text-xs text-muted-foreground mt-0.5">API keys and older connection methods</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground/50 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="space-y-4 px-4 pb-4">{children}</div>}
    </div>
  )
}
