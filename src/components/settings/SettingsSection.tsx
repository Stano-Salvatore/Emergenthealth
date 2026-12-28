"use client"

import { useEffect, useState } from "react"
import {
  Bell, ChevronDown, Download, FlaskConical, Link2, MapPin, Palette,
  Smartphone, Target, TriangleAlert, User, type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { settingsSectionForHash } from "@/lib/status-rows"

const ICONS = {
  user: User,
  palette: Palette,
  bell: Bell,
  phone: Smartphone,
  link: Link2,
  pin: MapPin,
  target: Target,
  download: Download,
  flask: FlaskConical,
  alert: TriangleAlert,
} as const satisfies Record<string, LucideIcon>

export type SettingsSectionIcon = keyof typeof ICONS

// Collapsible group heading for the settings page, so the ~25 setting cards
// aren't one endless flat scroll on a phone. Sections start closed: open, the
// page ran to several screens of scrolling and the headings — the actual way
// you find anything — were buried. Server-rendered cards are passed through as
// children; only the open/closed toggle is client-side.
export function SettingsSection({
  id,
  title,
  icon,
  defaultOpen = false,
  children,
}: {
  /** Anchor: `/dashboard/settings#<id>` opens this section and scrolls to it. */
  id?: string
  title: string
  icon: SettingsSectionIcon
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const Icon = ICONS[icon]
  // Sections start closed, so a link that says "Settings → Data connections"
  // used to land on a page where that heading was folded shut and nothing
  // named "Data connections" was visible. The hash makes the link true.
  // Opened in a frame callback rather than in the effect body: the server
  // renders every section closed, and flipping one open before hydration
  // settles is a mismatch, not a state change.
  useEffect(() => {
    if (!id || typeof window === "undefined") return
    const apply = () => {
      const hash = window.location.hash.slice(1)
      if (!hash) return
      const section = document.getElementById(id)
      // Nested cards are not in the tree while the section is closed, so the
      // hash is mapped to its section rather than looked up in the DOM.
      if (settingsSectionForHash(hash) !== id && hash !== id) return
      setOpen(true)
      // Children mount only after the section opens, so the hashed card is
      // not in the tree on the first frame.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = document.getElementById(hash) ?? section
          el?.scrollIntoView({ behavior: "smooth", block: "start" })
        })
      })
    }
    apply()
    window.addEventListener("hashchange", apply)
    return () => window.removeEventListener("hashchange", apply)
  }, [id])
  return (
    <section id={id} className="space-y-4 scroll-mt-4">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex items-center justify-between w-full pt-1 group"
      >
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/80 flex items-center gap-2 group-hover:text-foreground transition-colors">
          <Icon className="h-3.5 w-3.5" aria-hidden /> {title}
        </h2>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground/50 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="space-y-4">{children}</div>}
    </section>
  )
}
