"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { openCommandPalette } from "./CommandPalette"
import { signOutAndForget } from "@/lib/sign-out"
import { X, Settings2, GripVertical, Eye, EyeOff, Search, ChevronDown, LogOut } from "lucide-react"
import { cn } from "@/lib/utils"
import { useState, useEffect, useCallback } from "react"
import {
  DndContext, closestCenter,
  PointerSensor, TouchSensor, KeyboardSensor,
  useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext, sortableKeyboardCoordinates,
  useSortable, verticalListSortingStrategy, arrayMove,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { isRouteEnabled } from "@/lib/features"
import { EmergyAvatar } from "@/components/emergy/EmergyAvatar"
import { useEmergyState } from "@/lib/emergy-store"
import { NavIcon } from "@/components/layout/NavIcon"
import {
  SIDEBAR_ITEMS, APP_ITEMS, APP_CONNECTION_KEY, OPT_IN_ROUTES, sidebarHrefFor, type NavItem,
} from "@/lib/nav-items"

// Nine primary rows in two named groups, plus a collapsed Apps folder.
// Folded destinations stay reachable from the parent page's sub-nav and
// from ⌘K — they no longer each occupy a sidebar row.
//
// The list itself lives in lib/nav-items so the ⌘K palette searches the
// same map of the app instead of a drifted copy.

const ALL_SIDEBAR = SIDEBAR_ITEMS.filter(i => isRouteEnabled(i.href))
const ALL_APPS = APP_ITEMS.filter(i => isRouteEnabled(i.href))

const DEFAULT_ORDER = ALL_SIDEBAR.map(i => i.href)
const NON_HIDEABLE = new Set(["/dashboard", "/dashboard/chat", "/dashboard/health", "/dashboard/intake", "/dashboard/insights"])
const LS_HIDDEN     = "sidebar-hidden-v3"
const LS_ORDER      = "sidebar-order-v3"
const LS_APPS_OPEN  = "sidebar-apps-open"

function closeIfDrawer(onClose?: () => void) {
  if (onClose && window.innerWidth < 1024) onClose()
}

function pathActive(pathname: string, href: string) {
  if (sidebarHrefFor(pathname) === href) return true
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"))
}

function SortableItem({
  item, active, isHidden, editing, onToggleHidden, onClose,
}: {
  item: NavItem
  active: boolean
  isHidden: boolean
  editing: boolean
  onToggleHidden: () => void
  onClose?: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.href, disabled: !editing })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center rounded-lg",
        isDragging && "opacity-40 z-50 bg-secondary/60",
      )}
    >
      {editing && (
        <div
          {...attributes}
          {...listeners}
          className="flex items-center justify-center w-6 h-8 shrink-0 cursor-grab active:cursor-grabbing text-muted-foreground/25 hover:text-muted-foreground/50 touch-none select-none"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </div>
      )}

      <Link
        href={item.href}
        onClick={() => closeIfDrawer(onClose)}
        className={cn(
          "flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-all duration-150 flex-1 min-w-0",
          active
            ? "bg-gradient-to-r from-primary/20 to-primary/5 text-primary font-medium border border-primary/25 shadow-sm"
            : "text-muted-foreground hover:text-foreground hover:bg-secondary/60",
          isHidden && "opacity-35",
        )}
      >
        <NavIcon href={item.href} className="h-4 w-4 shrink-0" emergy={item.href === "/dashboard/chat"} />
        <span className={cn("text-sm truncate", isHidden && "line-through")}>{item.label}</span>
      </Link>

      {editing && !NON_HIDEABLE.has(item.href) && (
        <button
          onClick={onToggleHidden}
          className="p-1.5 shrink-0 text-muted-foreground/25 hover:text-muted-foreground/70 transition-colors"
          aria-label={isHidden ? "Show" : "Hide"}
        >
          {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  )
}

function NavLink({
  item, active, onClose, compact,
}: {
  item: NavItem
  active: boolean
  onClose?: () => void
  compact?: boolean
}) {
  if (compact) {
    return (
      <Link
        href={item.href}
        title={item.label}
        onClick={() => closeIfDrawer(onClose)}
        className={cn(
          "flex items-center justify-center w-9 h-9 rounded-lg text-base transition-all",
          active
            ? "bg-primary/20 border border-primary/25"
            : "text-muted-foreground hover:bg-secondary/60",
        )}
      >
        <NavIcon href={item.href} className="h-4 w-4" emergy={item.href === "/dashboard/chat"} />
      </Link>
    )
  }
  return (
    <Link
      href={item.href}
      onClick={() => closeIfDrawer(onClose)}
      className={cn(
        "flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-all duration-150",
        active
            ? "bg-gradient-to-r from-primary/20 to-primary/5 text-primary font-medium border border-primary/25 shadow-sm"
          : "text-muted-foreground hover:text-foreground hover:bg-secondary/60",
      )}
    >
      <NavIcon href={item.href} className="h-4 w-4 shrink-0" emergy={item.href === "/dashboard/chat"} />
      <span className="text-sm truncate">{item.label}</span>
    </Link>
  )
}

export function Sidebar({
  onClose, compact, reserveBottomNav,
}: {
  onClose?: () => void
  compact?: boolean
  reserveBottomNav?: boolean
}) {
  const pathname = usePathname()
  const [order,   setOrder]   = useState<string[]>(DEFAULT_ORDER)
  const [hidden,  setHidden]  = useState<Set<string>>(new Set())
  const [optIn,   setOptIn]   = useState<Set<string>>(new Set())
  const [appsOn,  setAppsOn]  = useState<Set<string>>(new Set(["reading", "location"]))
  const [appsOpen, setAppsOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [bottomHovered, setBottomHovered] = useState(false)
  const emergyState = useEmergyState()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const lsH = localStorage.getItem(LS_HIDDEN)
    const lsO = localStorage.getItem(LS_ORDER)
    if (lsO) try { setOrder(JSON.parse(lsO)) } catch {}
    if (lsH) {
      try { setHidden(new Set(JSON.parse(lsH))) } catch {}
    }
    if (localStorage.getItem(LS_APPS_OPEN) === "1") setAppsOpen(true)
    /* eslint-enable react-hooks/set-state-in-effect */

    fetch("/api/preferences/sidebar")
      .then(r => r.json())
      .then(d => {
        const serverHidden: string[] | null = Array.isArray(d.hidden) && d.hidden.length > 0 ? d.hidden : null
        const serverOrder: string[] | null = Array.isArray(d.order) && d.order.length > 0 ? d.order : null
        // Prefs saved against the old 32-item list would hide or reshuffle
        // the new nine rows. Honour a saved list only when every href is
        // still a sidebar row.
        const known = new Set(DEFAULT_ORDER)
        const usable = (hrefs: string[]) => hrefs.length > 0 && hrefs.every(h => known.has(h))
        if (serverHidden && serverHidden.every(h => known.has(h))) {
          setHidden(new Set(serverHidden))
          localStorage.setItem(LS_HIDDEN, JSON.stringify(serverHidden))
        }
        if (Array.isArray(d.optIn)) setOptIn(new Set(d.optIn))
        if (Array.isArray(d.apps)) setAppsOn(new Set(d.apps))
        if (serverOrder && usable(serverOrder)) {
          setOrder(serverOrder)
          localStorage.setItem(LS_ORDER, JSON.stringify(serverOrder))
        }
      })
      .catch(() => {})
  }, [])

  const persist = useCallback((nextOrder: string[], nextHidden: Set<string>) => {
    const h = [...nextHidden]
    localStorage.setItem(LS_HIDDEN, JSON.stringify(h))
    localStorage.setItem(LS_ORDER,  JSON.stringify(nextOrder))
    fetch("/api/preferences/sidebar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: nextOrder, hidden: h }),
    }).catch(() => {})
  }, [])

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = order.indexOf(active.id as string)
    const to   = order.indexOf(over.id as string)
    const next = arrayMove(order, from, to)
    setOrder(next)
    persist(next, hidden)
  }

  function toggleHidden(href: string) {
    if (NON_HIDEABLE.has(href)) return
    const next = new Set(hidden)
    if (next.has(href)) next.delete(href)
    else next.add(href)
    setHidden(next)
    persist(order, next)
  }

  function reset() {
    setOrder(DEFAULT_ORDER)
    setHidden(new Set())
    persist(DEFAULT_ORDER, new Set())
  }

  function toggleApps() {
    setAppsOpen(v => {
      const next = !v
      try { localStorage.setItem(LS_APPS_OPEN, next ? "1" : "0") } catch { /* */ }
      return next
    })
  }

  const knownOrder = order.filter(href => ALL_SIDEBAR.some(i => i.href === href))
  const showSections = !editing &&
    knownOrder.length === DEFAULT_ORDER.length &&
    knownOrder.every((href, i) => href === DEFAULT_ORDER[i])

  const orderedItems = [
    ...order.map(href => ALL_SIDEBAR.find(i => i.href === href)).filter(Boolean) as NavItem[],
    ...ALL_SIDEBAR.filter(i => !order.includes(i.href)),
  ]
  const switchedOn = orderedItems.filter(i => !OPT_IN_ROUTES[i.href] || optIn.has(OPT_IN_ROUTES[i.href]))
  const displayItems = editing ? switchedOn : switchedOn.filter(i => !hidden.has(i.href))

  const visibleApps = ALL_APPS.filter(i => {
    const key = APP_CONNECTION_KEY[i.href]
    return !key || appsOn.has(key)
  })
  const appActive = visibleApps.some(i => pathActive(pathname, i.href))
  const showApps = visibleApps.length > 0
  const appsExpanded = appsOpen || appActive || editing

  // Keep the pinned footer above the mobile tab bar. The drawer is full
  // viewport height and sits under the bar (z-30 vs z-40), so without this
  // padding Settings and Sign out land behind Home / Log / Emergy.
  const footerPadClass = reserveBottomNav
    ? "pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-[env(safe-area-inset-bottom)]"
    : "pb-[env(safe-area-inset-bottom)]"

  if (compact) {
    return (
      <aside
        className={cn("w-14 shrink-0 h-full flex flex-col border-r border-border", footerPadClass)}
        style={{
          background: "linear-gradient(180deg, var(--sidebar-from) 0%, var(--sidebar-to) 100%)",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        <div className="flex items-center justify-center h-14 border-b border-border/60">
          <div className="relative shrink-0 w-7 h-7 rounded-lg bg-card border border-border flex items-center justify-center">
            <EmergyAvatar mood={emergyState} fit="icon" size={24} />
          </div>
        </div>

        <button
          onClick={() => { openCommandPalette(); onClose?.() }}
          aria-label="Search"
          className="mx-auto mt-2 mb-1 h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
        >
          <Search className="h-4 w-4" />
        </button>

        <nav className="flex-1 py-2 overflow-y-auto scrollbar-none flex flex-col items-center gap-0.5">
          {displayItems.map(item => (
            <NavLink
              key={item.href}
              item={item}
              compact
              active={pathActive(pathname, item.href)}
              onClose={onClose}
            />
          ))}
          {visibleApps.map(item => (
            <NavLink
              key={item.href}
              item={item}
              compact
              active={pathActive(pathname, item.href)}
              onClose={onClose}
            />
          ))}
        </nav>

        <div className="p-2 border-t border-border/60 flex flex-col items-center gap-1">
          <NavLink
            item={{ href: "/dashboard/settings", label: "Settings", emoji: "⚙️", section: "Life" }}
            compact
            active={pathActive(pathname, "/dashboard/settings")}
            onClose={onClose}
          />
          <button
            onClick={() => signOutAndForget("/signin")}
            title="Sign out"
            className="flex items-center justify-center w-9 h-9 rounded-lg text-muted-foreground hover:bg-secondary/60 transition-all"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>
    )
  }

  return (
    <aside
      className={cn(
        "w-56 shrink-0 h-full flex flex-col border-r border-border",
        footerPadClass,
      )}
      style={{
        background: "linear-gradient(180deg, var(--sidebar-from) 0%, var(--sidebar-to) 100%)",
        paddingTop: "env(safe-area-inset-top)",
      }}
    >
      <div className="flex items-center gap-3 px-4 h-14 border-b border-border/60">
        <div className="relative shrink-0 w-7 h-7 rounded-lg bg-card border-border border flex items-center justify-center">
          <EmergyAvatar mood={emergyState} fit="icon" size={24} />
        </div>
        <span className="font-semibold text-sm text-gradient flex-1">Emergenthealth</span>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close sidebar"
            className="h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <button
        onClick={() => { openCommandPalette(); closeIfDrawer(onClose) }}
        className="mx-2 mt-2 mb-1 flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-2 text-left text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        <span className="flex-1">Search…</span>
        <kbd className="hidden lg:inline text-[10px] text-muted-foreground/60 border border-border/60 rounded px-1">⌘K</kbd>
      </button>

      <nav className="flex-1 p-2 pt-1 overflow-y-auto scrollbar-thin">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={displayItems.map(i => i.href)} strategy={verticalListSortingStrategy}>
            <div className="space-y-0.5">
              {displayItems.map((item, i) => (
                <div key={item.href}>
                  {showSections && item.section !== displayItems[i - 1]?.section && (
                    <p className="px-3 pt-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/50">
                      {item.section}
                    </p>
                  )}
                  <SortableItem
                    item={item}
                    active={pathActive(pathname, item.href)}
                    isHidden={hidden.has(item.href)}
                    editing={editing}
                    onToggleHidden={() => toggleHidden(item.href)}
                    onClose={onClose}
                  />
                </div>
              ))}
            </div>
          </SortableContext>
        </DndContext>

        {showApps && (
          <div className="mt-2">
            {showSections && (
              <button
                type="button"
                onClick={toggleApps}
                className="w-full flex items-center gap-1 px-3 pt-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/50 hover:text-muted-foreground"
                aria-expanded={appsExpanded}
              >
                <span className="flex-1 text-left">Apps</span>
                <ChevronDown className={cn("h-3 w-3 transition-transform", appsExpanded && "rotate-180")} />
              </button>
            )}
            {appsExpanded && (
              <div className="space-y-0.5">
                {visibleApps.map(item => (
                  <NavLink
                    key={item.href}
                    item={item}
                    active={pathActive(pathname, item.href)}
                    onClose={onClose}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {editing && (
          <p className="text-[10px] text-muted-foreground/40 text-center mt-3 px-2">
            Drag to reorder · Eye to hide
          </p>
        )}
      </nav>

      <div
        className="p-3 border-t border-border/60 space-y-1"
        onMouseEnter={() => setBottomHovered(true)}
        onMouseLeave={() => setBottomHovered(false)}
      >
        {editing ? (
          <div className="flex items-center gap-2 px-3 py-2">
            <button onClick={() => setEditing(false)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">Done</button>
            <span className="text-muted-foreground/40 text-xs">·</span>
            <button onClick={reset} className="text-xs text-muted-foreground hover:text-foreground transition-colors">Reset</button>
          </div>
        ) : (
          <div className={cn(
            "transition-opacity duration-150 opacity-100 [@media(hover:hover)]:opacity-0",
            bottomHovered && "[@media(hover:hover)]:opacity-100",
          )}>
            <button
              onClick={() => setEditing(true)}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm w-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-all"
            >
              <Settings2 className="h-4 w-4 shrink-0" />
              Customize
            </button>
          </div>
        )}
        <Link
          href="/dashboard/settings"
          onClick={() => closeIfDrawer(onClose)}
          className={cn(
            "flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm w-full transition-all",
            pathActive(pathname, "/dashboard/settings")
              ? "bg-gradient-to-r from-primary/20 to-primary/5 text-primary font-medium border border-primary/25"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary/60",
          )}
        >
          <NavIcon href="/dashboard/settings" className="h-4 w-4 shrink-0" />
          Settings
        </Link>
        <button
          onClick={() => signOutAndForget("/signin")}
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm w-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-all"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          Sign out
        </button>
      </div>
    </aside>
  )
}
