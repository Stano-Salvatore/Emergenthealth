"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { isFeatureEnabled, isRouteEnabled } from "@/lib/features"
import { SECTION_NAV, sectionGroupFor, type SectionLink } from "@/lib/nav-items"
import { NavIcon } from "@/components/layout/NavIcon"

function linkActive(link: SectionLink, pathname: string, tab: string | null): boolean {
  const [path, query] = link.href.split("?")
  const linkTab = query ? new URLSearchParams(query).get("tab") : null
  if (pathname !== path) return false
  if (linkTab) return tab === linkTab
  // Parent default: /dashboard/health with no tab is Metrics; /dashboard/intake
  // with no tab is Today. A sibling tab must not light the default.
  if (path === "/dashboard/health") return !tab || tab === "metrics"
  if (path === "/dashboard/intake") return !tab || tab === "overview"
  return true
}

function visible(link: SectionLink, optIn: Set<string>): boolean {
  if (!isRouteEnabled(link.href.split("?")[0])) return false
  if (link.feature === "labs" && !isFeatureEnabled("labs")) return false
  if (link.feature === "strava" && !isFeatureEnabled("strava")) return false
  if (link.feature === "fasting" && !isFeatureEnabled("fasting")) return false
  if (link.optIn && !optIn.has(link.optIn)) return false
  return true
}

export function SectionNav({ group }: { group: NonNullable<ReturnType<typeof sectionGroupFor>> }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const tab = searchParams.get("tab")
  const [optIn, setOptIn] = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch("/api/preferences/sidebar")
      .then(r => r.json())
      .then(d => { if (Array.isArray(d.optIn)) setOptIn(new Set(d.optIn)) })
      .catch(() => {})
  }, [])

  const links = SECTION_NAV[group].filter(l => visible(l, optIn))
  const activeRef = useRef<HTMLAnchorElement | null>(null)
  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: "center", block: "nearest" })
  }, [pathname, tab, group])
  if (links.length <= 1) return null

  return (
    <nav
      aria-label="Section"
      className="flex gap-0.5 border-b border-border overflow-x-auto scrollbar-none min-w-0 max-w-full w-full"
    >
      {links.map(link => {
        const active = linkActive(link, pathname, tab)
        return (
          <Link
            key={link.href}
            href={link.href}
            ref={active ? activeRef : undefined}
            className={cn(
              "px-3 py-2 text-sm transition-colors rounded-t-md whitespace-nowrap shrink-0",
              active
                ? "text-foreground border-b-2 border-primary font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <NavIcon href={link.href} className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" emergy={link.href === "/dashboard/chat"} />
            {link.label}
          </Link>
        )
      })}
    </nav>
  )
}

export function DashboardSectionNav() {
  const pathname = usePathname()
  const group = sectionGroupFor(pathname)
  if (!group) return null
  return (
    <div className="mb-4 min-w-0 max-w-full">
      <SectionNav group={group} />
    </div>
  )
}
