"use client"

import { useEffect, useState } from "react"
import {
  Bell, ChevronDown, Download, FlaskConical, HeartPulse, Link2, MapPin, Palette,
  Shield, Smartphone, Target, TriangleAlert, User, type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { settingsSectionForHash } from "@/lib/status-rows"
import { SETTINGS_JUMP_EVENT } from "@/lib/settings-jump"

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
  heart: HeartPulse,
  shield: Shield,
} as const satisfies Record<string, LucideIcon>

export type SettingsSectionIcon = keyof typeof ICONS

// Collapsible group heading for the settings page, so the setting cards
// aren't one endless flat scroll on a phone. Sections start closed: open, the
// page ran to several screens of scrolling and the headings — the actual way
// you find anything — were buried. Server-rendered cards are passed through as
// children; only the open/closed toggle is client-side.
export function SettingsSection({
  id,
  title,
  summary,
  icon,
  defaultOpen = false,
  children,
}: {
  /** Anchor: `/dashboard/settings#<id>` opens this section and scrolls to it. */
  id?: string
  title: string
  summary?: string
  icon: SettingsSectionIcon
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const Icon = ICONS[icon]
  // Sections start closed, so a link that says "Settings → Health & Wearables"
  // used to land on a page where that heading was folded shut and nothing
  // named was visible. The hash makes the link true.
  // Opened in a frame callback rather than in the effect body: the server
  // renders every section closed, and flipping one open before hydration
  // settles is a mismatch, not a state change.
  useEffect(() => {
    if (!id || typeof window === "undefined") return
    const apply = (hashOverride?: string) => {
      const hash = hashOverride ?? window.location.hash.slice(1)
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
  }, [id])
  return (
    <section id={id} className="scroll-mt-4 rounded-2xl border border-border bg-card overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex items-center justify-between w-full gap-3 px-4 py-3.5 text-left group min-h-11"
      >
        <span className="flex items-start gap-3 min-w-0">
          <Icon className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" aria-hidden />
          <span className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-snug text-foreground group-hover:text-foreground">
              {title}
            </h2>
            {summary && (
              <span className="block text-xs text-muted-foreground mt-0.5 leading-snug">{summary}</span>
            )}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground/50 transition-transform shrink-0", !open && "-rotate-90")} />
      </button>
      {open && <div className="space-y-4 px-4 pb-4">{children}</div>}
    </section>
  )
}
