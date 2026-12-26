import { describe, it, expect } from "vitest"
import { readdirSync } from "node:fs"
import {
  NAV_ITEMS, TAB_ITEMS, SIDEBAR_ITEMS, APP_ITEMS, FOOTER_ITEMS, SECTION_NAV, sidebarHrefFor,
} from "@/lib/nav-items"
import { isRouteEnabled } from "@/lib/features"

const SEARCH = [...NAV_ITEMS, ...TAB_ITEMS]
const SEARCH_PATHS = new Set(SEARCH.map(i => i.href.split("?")[0]))

// Routes the proxy folds into a tab. Their page files still exist because the
// parent imports them as components.
const MERGED = new Set([
  "/dashboard/medications",
  "/dashboard/caffeine",
  "/dashboard/weight",
  "/dashboard/body",
  "/dashboard/labs",
])

describe("the sidebar is eight rows plus Apps and a footer", () => {
  it("lists Core then Life, in that order", () => {
    expect(SIDEBAR_ITEMS.map(i => i.href)).toEqual([
      "/dashboard",
      "/dashboard/health",
      "/dashboard/intake",
      "/dashboard/insights",
      "/dashboard/habits",
      "/dashboard/calendar",
      "/dashboard/journal",
      "/dashboard/focus",
    ])
    expect(SIDEBAR_ITEMS.filter(i => i.section === "Core")).toHaveLength(4)
    expect(SIDEBAR_ITEMS.filter(i => i.section === "Life")).toHaveLength(4)
  })

  it("leaves Emergy off the sidebar while keeping the chat page in search", () => {
    expect(SIDEBAR_ITEMS.map(i => i.href)).not.toContain("/dashboard/chat")
    expect(NAV_ITEMS.map(i => i.href)).toContain("/dashboard/chat")
    expect(NAV_ITEMS.find(i => i.href === "/dashboard/chat")?.label).toBe("Emergy")
  })

  it("keeps Settings in the footer, not the scrolling list", () => {
    expect(FOOTER_ITEMS.map(i => i.href)).toEqual(["/dashboard/settings"])
    expect(SIDEBAR_ITEMS.map(i => i.href)).not.toContain("/dashboard/settings")
  })

  it("parks third-party and auxiliary apps in the Apps folder", () => {
    expect(APP_ITEMS.map(i => i.href)).toEqual([
      "/dashboard/lastfm",
      "/dashboard/rescuetime",
      "/dashboard/toggl",
      "/dashboard/gmail",
      "/dashboard/home",
      "/dashboard/reading",
      "/dashboard/location",
    ])
  })
})

describe("folding a sidebar row does not orphan the page", () => {
  it("every dashboard page is still in search", () => {
    const pages = readdirSync("src/app/dashboard", { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => `/dashboard/${d.name}`)
    for (const href of ["/dashboard", ...pages]) {
      if (MERGED.has(href)) continue
      if (!isRouteEnabled(href)) continue
      expect(SEARCH_PATHS, `${href} dropped out of ⌘K`).toContain(href)
    }
  })

  it("every folded destination is linked from its parent section", () => {
    const linked = new Set(
      Object.values(SECTION_NAV).flatMap(links => links.map(l => l.href.split("?")[0])),
    )
    const folded = [
      "/dashboard/chat",
      "/dashboard/brief",
      "/dashboard/checkin",
      "/dashboard/symptoms",
      "/dashboard/cycle",
      "/dashboard/report",
      "/dashboard/strava",
      "/dashboard/fasting",
      "/dashboard/reminders",
      "/dashboard/garden",
      "/dashboard/streaks",
      "/dashboard/stats",
      "/dashboard/week",
      "/dashboard/timeline",
      "/dashboard/experiments",
      "/dashboard/custom",
    ]
    for (const href of folded) {
      expect(linked, `${href} has no sub-nav on its parent`).toContain(href)
    }
  })

  it("keeps In my body off the Log tab bar now that Today holds it", () => {
    expect(SECTION_NAV.log.map(l => l.label)).toEqual(["Today", "Meds", "Intake", "Food", "Fasting"])
    expect(SECTION_NAV.log.map(l => l.href)).not.toContain("/dashboard/intake?tab=body")
  })

  it("keeps Weight off the Health tab bar now that Body holds it", () => {
    expect(SECTION_NAV.health.map(l => l.href)).not.toContain("/dashboard/health?tab=weight")
    expect(SECTION_NAV.health.map(l => l.label)).not.toContain("Weight")
    expect(SECTION_NAV.health.map(l => l.href)).toContain("/dashboard/health?tab=body")
  })

  it("lights the parent sidebar row on a folded page", () => {
    expect(sidebarHrefFor("/dashboard/symptoms")).toBe("/dashboard/health")
    expect(sidebarHrefFor("/dashboard/stats")).toBe("/dashboard/insights")
    expect(sidebarHrefFor("/dashboard/garden")).toBe("/dashboard/habits")
    expect(sidebarHrefFor("/dashboard/fasting")).toBe("/dashboard/intake")
    expect(sidebarHrefFor("/dashboard/reminders")).toBe("/dashboard/calendar")
    expect(sidebarHrefFor("/dashboard/checkin")).toBe("/dashboard")
    expect(sidebarHrefFor("/dashboard/chat")).toBeNull()
  })
})
