"use client"

import Link from "next/link"
import { Smartphone, ChevronRight } from "lucide-react"
import { useClientValue } from "@/lib/use-client-value"
import { isIosSafari, isStandaloneDisplay } from "@/lib/ios-safari"
import { cn } from "@/lib/utils"

/**
 * "Install on iPhone" entry, shown only in Safari on an iPhone or iPad that
 * isn't already running from the Home Screen. Everywhere else installing
 * works differently (or the app is already installed), so the row stays out.
 */
export function IosInstallLink({ variant = "card" }: { variant?: "card" | "plain" }) {
  const show = useClientValue(() => isIosSafari() && !isStandaloneDisplay(), false)
  if (!show) return null

  if (variant === "plain") {
    return (
      <Link
        href="/install"
        className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <Smartphone className="h-3.5 w-3.5" aria-hidden />
        Install on iPhone
      </Link>
    )
  }

  return (
    <Link
      href="/install"
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3",
        "hover:bg-secondary/40 transition-colors",
      )}
    >
      <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">Install on iPhone</span>
        <span className="block text-xs text-muted-foreground mt-0.5">Add Emergenthealth to your Home Screen from Safari</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </Link>
  )
}
