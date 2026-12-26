// The single manifest of the app's destinations. The sidebar renders the
// eight primary rows plus the Apps folder; the ⌘K command palette searches
// every destination, including pages that now live as sub-views of a parent.
//
// Lives outside both components because they import each other's UI helpers;
// a shared constants module keeps the dependency graph acyclic.

export type NavSection = "Core" | "Life" | "Apps" | "More"
export type NavItem = { href: string; label: string; emoji: string; section: NavSection }

export type SectionLink = {
  href: string
  label: string
  emoji: string
  /** Hide unless /api/preferences/sidebar says this opt-in is on. */
  optIn?: "cycle"
  /** Hide unless the matching feature flag is on. */
  feature?: "fasting" | "labs" | "strava"
}

// The eight rows the sidebar actually draws: Crafted's Core tabs except
// Emergy (the bottom bar and the desktop mascot already open chat) plus
// the four Life destinations. Settings sits in the footer.
export const SIDEBAR_ITEMS: NavItem[] = [
  { href: "/dashboard",          label: "Overview", emoji: "🏠", section: "Core" },
  { href: "/dashboard/health",   label: "Health",   emoji: "❤️", section: "Core" },
  { href: "/dashboard/intake",   label: "Log",      emoji: "🥤", section: "Core" },
  { href: "/dashboard/insights", label: "Insights", emoji: "🔍", section: "Core" },

  { href: "/dashboard/habits",   label: "Habits",   emoji: "✅", section: "Life" },
  { href: "/dashboard/calendar", label: "Calendar", emoji: "🗓️", section: "Life" },
  { href: "/dashboard/journal",  label: "Journal",  emoji: "📝", section: "Life" },
  { href: "/dashboard/focus",    label: "Focus",    emoji: "🎯", section: "Life" },
]

// Third-party and auxiliary apps. The sidebar folder only lists the ones
// /api/preferences/sidebar reports as connected or enabled.
export const APP_ITEMS: NavItem[] = [
  { href: "/dashboard/lastfm",     label: "Last.fm",    emoji: "🎵", section: "Apps" },
  { href: "/dashboard/rescuetime", label: "RescueTime", emoji: "⏱️", section: "Apps" },
  { href: "/dashboard/toggl",      label: "Toggl",      emoji: "⏲️", section: "Apps" },
  { href: "/dashboard/gmail",      label: "Gmail",      emoji: "📬", section: "Apps" },
  { href: "/dashboard/home",       label: "Home",       emoji: "🏡", section: "Apps" },
  { href: "/dashboard/reading",    label: "Reading",    emoji: "📚", section: "Apps" },
  { href: "/dashboard/location",   label: "Location",   emoji: "📍", section: "Apps" },
]

export const FOOTER_ITEMS: NavItem[] = [
  { href: "/dashboard/settings", label: "Settings", emoji: "⚙️", section: "Life" },
]

// Pages folded into a parent. They earn no sidebar row, but search, bookmarks
// and the parent page's own sub-nav still land on them.
const FOLDED_ITEMS: NavItem[] = [
  { href: "/dashboard/chat",        label: "Emergy",          emoji: "🌱", section: "Core" },
  { href: "/dashboard/brief",       label: "Brief",           emoji: "🗞️", section: "Core" },
  { href: "/dashboard/checkin",     label: "Check-in",        emoji: "🌅", section: "Core" },
  { href: "/dashboard/symptoms",    label: "Symptoms",        emoji: "🩹", section: "Core" },
  { href: "/dashboard/cycle",       label: "Cycle",           emoji: "🌸", section: "Core" },
  { href: "/dashboard/report",      label: "Health report",   emoji: "📄", section: "Core" },
  { href: "/dashboard/strava",      label: "Training",        emoji: "🏃", section: "Core" },
  { href: "/dashboard/fasting",     label: "Fasting",         emoji: "⏳", section: "Core" },
  { href: "/dashboard/reminders",   label: "Reminders",       emoji: "🔔", section: "Life" },
  { href: "/dashboard/garden",      label: "Garden",          emoji: "🌻", section: "Life" },
  { href: "/dashboard/experiments", label: "Experiments",     emoji: "🔬", section: "More" },
  { href: "/dashboard/custom",      label: "Custom metrics",  emoji: "🧮", section: "More" },
  { href: "/dashboard/week",        label: "This Week",       emoji: "📅", section: "More" },
  { href: "/dashboard/timeline",    label: "Timeline",        emoji: "🕐", section: "More" },
  { href: "/dashboard/stats",       label: "Trends",          emoji: "💡", section: "More" },
  { href: "/dashboard/streaks",     label: "Streaks",         emoji: "🔥", section: "More" },
]

// Full destination list for search and for tests that still ask "is this
// page in the nav map?". The sidebar itself renders SIDEBAR_ITEMS + APP_ITEMS.
export const NAV_ITEMS: NavItem[] = [
  ...SIDEBAR_ITEMS,
  ...FOLDED_ITEMS,
  ...APP_ITEMS,
  ...FOOTER_ITEMS,
]

// Pages a person switches on for themselves. The sidebar leaves them out
// until /api/preferences/sidebar says the switch is on (or suggested); search
// still finds them, and the page itself has the switch.
export const OPT_IN_ROUTES: Record<string, "cycle"> = {
  "/dashboard/cycle": "cycle",
}

// Destinations that live as tabs inside a page. They earn no sidebar row —
// that's five rows the sidebar just lost — but search should still land a
// query like "weight" or "meds" directly on the right tab.
export const TAB_ITEMS: NavItem[] = [
  { href: "/dashboard/intake?tab=meds",   label: "Medications",      emoji: "💊", section: "Core" },
  { href: "/dashboard/intake?tab=body",   label: "In my body",       emoji: "☕", section: "Core" },
  { href: "/dashboard/intake?tab=food",   label: "Food",             emoji: "🍽️", section: "Core" },
  { href: "/dashboard/intake?tab=intake", label: "Water",            emoji: "💧", section: "Core" },
  { href: "/dashboard/health?tab=weight", label: "Weight",           emoji: "⚖️", section: "Core" },
  { href: "/dashboard/health?tab=body",   label: "Body composition", emoji: "📐", section: "Core" },
  { href: "/dashboard/health?tab=labs",   label: "Blood work",       emoji: "🧪", section: "Core" },
]

export type SectionGroup =
  | "overview"
  | "health"
  | "emergy"
  | "log"
  | "insights"
  | "habits"
  | "calendar"
  | "journal"

// Sub-links drawn on a parent page and on every page folded into it, so a
// destination that lost its sidebar row is still one tap away.
export const SECTION_NAV: Record<SectionGroup, SectionLink[]> = {
  overview: [
    { href: "/dashboard",         label: "Overview", emoji: "🏠" },
    { href: "/dashboard/brief",   label: "Brief",    emoji: "🗞️" },
    { href: "/dashboard/checkin", label: "Check-in", emoji: "🌅" },
  ],
  health: [
    { href: "/dashboard/health",            label: "Metrics",       emoji: "❤️" },
    { href: "/dashboard/health?tab=weight", label: "Weight",        emoji: "⚖️" },
    { href: "/dashboard/health?tab=body",   label: "Body",          emoji: "📏" },
    { href: "/dashboard/health?tab=labs",   label: "Blood work",    emoji: "🧪", feature: "labs" },
    { href: "/dashboard/symptoms",          label: "Symptoms",      emoji: "🩹" },
    { href: "/dashboard/strava",            label: "Training",      emoji: "🏃", feature: "strava" },
    { href: "/dashboard/report",            label: "Health report", emoji: "📄" },
    { href: "/dashboard/cycle",             label: "Cycle",         emoji: "🌸", optIn: "cycle" },
  ],
  emergy: [
    { href: "/dashboard/chat",  label: "Chat",       emoji: "🌱" },
    { href: "/dashboard/brief", label: "Full Brief", emoji: "🗞️" },
  ],
  log: [
    { href: "/dashboard/intake",            label: "Today",      emoji: "📊" },
    { href: "/dashboard/intake?tab=body",   label: "In my body", emoji: "🫀" },
    { href: "/dashboard/intake?tab=meds",   label: "Meds",       emoji: "💊" },
    { href: "/dashboard/intake?tab=intake", label: "Intake",     emoji: "🥤" },
    { href: "/dashboard/intake?tab=food",   label: "Food",       emoji: "🍽️" },
    { href: "/dashboard/fasting",           label: "Fasting",    emoji: "⏳", feature: "fasting" },
  ],
  insights: [
    { href: "/dashboard/insights",    label: "Patterns",       emoji: "🔍" },
    { href: "/dashboard/stats",       label: "Trends",         emoji: "💡" },
    { href: "/dashboard/week",        label: "This Week",      emoji: "📅" },
    { href: "/dashboard/timeline",    label: "Timeline",       emoji: "🕐" },
    { href: "/dashboard/experiments", label: "Experiments",    emoji: "🔬" },
    { href: "/dashboard/custom",      label: "Custom metrics", emoji: "🧮" },
  ],
  habits: [
    { href: "/dashboard/habits",  label: "Habits",  emoji: "✅" },
    { href: "/dashboard/streaks", label: "Streaks", emoji: "🔥" },
    { href: "/dashboard/garden",  label: "Garden",  emoji: "🌻" },
  ],
  calendar: [
    { href: "/dashboard/calendar",  label: "Calendar",  emoji: "🗓️" },
    { href: "/dashboard/reminders", label: "Reminders", emoji: "🔔" },
  ],
  journal: [
    { href: "/dashboard/journal", label: "Journal",  emoji: "📝" },
    { href: "/dashboard/checkin", label: "Check-in", emoji: "🌅" },
  ],
}

const PATH_GROUP: Record<string, SectionGroup> = {
  "/dashboard":             "overview",
  "/dashboard/brief":       "overview",
  "/dashboard/checkin":     "overview",
  "/dashboard/health":      "health",
  "/dashboard/symptoms":    "health",
  "/dashboard/strava":      "health",
  "/dashboard/report":      "health",
  "/dashboard/cycle":       "health",
  "/dashboard/chat":        "emergy",
  "/dashboard/intake":      "log",
  "/dashboard/fasting":     "log",
  "/dashboard/insights":    "insights",
  "/dashboard/stats":       "insights",
  "/dashboard/week":        "insights",
  "/dashboard/timeline":    "insights",
  "/dashboard/experiments": "insights",
  "/dashboard/custom":      "insights",
  "/dashboard/habits":      "habits",
  "/dashboard/streaks":     "habits",
  "/dashboard/garden":      "habits",
  "/dashboard/calendar":    "calendar",
  "/dashboard/reminders":   "calendar",
  "/dashboard/journal":     "journal",
}

export function sectionGroupFor(pathname: string): SectionGroup | null {
  if (PATH_GROUP[pathname]) return PATH_GROUP[pathname]
  // Brief is reachable from Overview and from Emergy; Overview owns the
  // check-in pairing, Emergy owns Full Brief. Prefer the more specific
  // parent when the path itself is the brief.
  return null
}

const GROUP_SIDEBAR_HREF: Record<SectionGroup, string> = {
  overview: "/dashboard",
  health:   "/dashboard/health",
  emergy:   "/dashboard/chat",
  log:      "/dashboard/intake",
  insights: "/dashboard/insights",
  habits:   "/dashboard/habits",
  calendar: "/dashboard/calendar",
  journal:  "/dashboard/journal",
}

function isSidebarRow(href: string): boolean {
  return SIDEBAR_ITEMS.some(i => i.href === href)
    || APP_ITEMS.some(i => i.href === href)
    || FOOTER_ITEMS.some(i => i.href === href)
}

/** Sidebar row that should light for this path, including folded children. */
export function sidebarHrefFor(pathname: string): string | null {
  if (isSidebarRow(pathname)) return pathname
  const group = sectionGroupFor(pathname)
  if (!group) return null
  const parent = GROUP_SIDEBAR_HREF[group]
  // Emergy's chat page has no sidebar row; lighting a missing href would
  // highlight nothing and still claim a parent that is not drawn.
  return isSidebarRow(parent) ? parent : null
}

/** App href → connection key returned by /api/preferences/sidebar. */
export const APP_CONNECTION_KEY: Record<string, string> = {
  "/dashboard/lastfm":     "lastfm",
  "/dashboard/rescuetime": "rescuetime",
  "/dashboard/toggl":      "toggl",
  "/dashboard/gmail":      "gmail",
  "/dashboard/home":       "home",
  "/dashboard/reading":    "reading",
  "/dashboard/location":   "location",
}
