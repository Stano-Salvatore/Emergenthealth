import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { NAV_ITEMS, SIDEBAR_ITEMS, FOOTER_ITEMS, SECTION_NAV } from "@/lib/nav-items"

// The four tabs beside Emergy, and the one rule that makes them dangerous to
// edit.
//
// Below `lg` the bottom nav is the whole of navigation and the sidebar is a
// drawer. The drawer used to hide anything pinned in the bottom nav as a
// duplicate — so the two files had to agree, and they agreed only by hand.
// The 8-item drawer is short enough to list Core, including the tabs that
// still have a sidebar row, so a page cannot vanish by being hidden in
// favour of a tab that moved. Emergy stays on the phone tab bar and, at
// lg+, on the floating mascot — it is not a sidebar row.

const bottomNav = readFileSync("src/components/layout/BottomNav.tsx", "utf8")
const sidebar = readFileSync("src/components/layout/Sidebar.tsx", "utf8")

/** Every destination the bottom nav links to, Emergy in the middle included. */
const navHrefs = [
  ...[...bottomNav.matchAll(/\bhref: "([^"]+)"/g)].map(m => m[1]),
  ...[...bottomNav.matchAll(/\bhref="([^"]+)"/g)].map(m => m[1]),
]
const path = (href: string) => href.split("?")[0]
const sidebarOrFooter = new Set([
  ...SIDEBAR_ITEMS.map(i => i.href),
  ...FOOTER_ITEMS.map(i => i.href),
])

describe("the five things a phone can reach without opening the drawer", () => {
  it("keeps the Original tabs", () => {
    const original = ["/dashboard", "/dashboard/intake", "/dashboard/chat", "/dashboard/habits", "/dashboard/settings"]
    for (const href of original) expect(navHrefs.map(path)).toContain(href)
  })

  it("Crafted swaps in Today / Health / Emergy / Log / Insights", () => {
    expect(bottomNav).toContain('label: "Today"')
    expect(bottomNav).toContain('href: "/dashboard/health"')
    expect(bottomNav).toContain('href: "/dashboard/insights"')
  })

  it("the drawer no longer hides a tab as a duplicate", () => {
    // Crafted's Core tabs except Emergy still sit in the drawer. Hiding
    // them as duplicates would empty the drawer on a phone.
    expect(sidebar).not.toMatch(/IN_BOTTOM_NAV/)
    expect(sidebar).not.toMatch(/hidden lg:flex/)
  })

  it("every tab except Emergy has a sidebar or footer row above lg", () => {
    // lg and up there is no bottom nav. Emergy is reached from the floating
    // mascot; every other tab still needs a sidebar or footer row.
    for (const href of new Set(navHrefs.map(path))) {
      if (href === "/dashboard/chat") {
        expect(sidebarOrFooter, "Emergy should not also occupy a sidebar row")
          .not.toContain(href)
        continue
      }
      expect(sidebarOrFooter, `${href} is a tab with no sidebar or footer row above lg`)
        .toContain(href)
    }
  })
})

describe("Log opens where the logging is", () => {
  it("lands on the chips rather than the summary", () => {
    // /dashboard/intake greets you with four read-only progress bars, and the
    // tab holding the one-tap chips is fourth of five — off-screen at 390px.
    // Landing on the default tab would keep the taps and only move them.
    expect(bottomNav, "Log must open the Intake tab, not the page's default")
      .toContain('href: "/dashboard/intake?tab=intake"')
  })

  it("lights up on the page it just opened", () => {
    // usePathname() drops the query, so matching the raw href would leave the
    // tab unlit on its own destination — the one place it must be lit.
    expect(bottomNav).toContain('const path = href.split("?")[0]')
    expect(bottomNav, "an href with a query can never equal a pathname")
      .not.toMatch(/pathname === href/)
  })
})

describe("Check-in kept a way in", () => {
  it("still has a search row", () => {
    expect(NAV_ITEMS.map(i => i.href)).toContain("/dashboard/checkin")
  })

  it("is linked from Overview and Journal", () => {
    expect(SECTION_NAV.overview.map(i => i.href)).toContain("/dashboard/checkin")
    expect(SECTION_NAV.journal.map(i => i.href)).toContain("/dashboard/checkin")
  })
})
