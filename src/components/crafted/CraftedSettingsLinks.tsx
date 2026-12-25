"use client"

import Link from "next/link"
import { useIsCrafted } from "@/lib/ui-style"
import { readLocalString, useLocalSetting } from "@/lib/use-client-value"

const DEV_KEY = "crafted_developer"

export function CraftedSettingsLinks() {
  const crafted = useIsCrafted()
  const [devFlag, setDevFlag] = useLocalSetting(() => readLocalString(DEV_KEY, "0"), "0")
  const dev = devFlag === "1"

  if (!crafted) return null

  function toggleDev() {
    const next = !dev
    setDevFlag(next ? "1" : "0")
    try { localStorage.setItem(DEV_KEY, next ? "1" : "0") } catch { /* */ }
    if (next) document.documentElement.setAttribute("data-crafted-dev", "1")
    else document.documentElement.removeAttribute("data-crafted-dev")
  }

  return (
    <div className="space-y-1">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground pb-1">
        Privacy & account
      </p>
      <Link href="/privacy" className="flex items-center justify-between border-b border-border py-2.5 text-sm">
        Privacy policy <span className="text-muted-foreground">›</span>
      </Link>
      <Link href="/terms" className="flex items-center justify-between border-b border-border py-2.5 text-sm">
        Terms <span className="text-muted-foreground">›</span>
      </Link>
      <a href="#danger-zone" className="flex items-center justify-between border-b border-border py-2.5 text-sm text-destructive">
        Delete account & data <span className="text-muted-foreground">›</span>
      </a>
      <button
        type="button"
        onClick={toggleDev}
        className="flex w-full items-center justify-between py-2.5 text-xs text-muted-foreground"
      >
        Developer tools <span>{dev ? "On" : "Off"}</span>
      </button>
    </div>
  )
}
