"use client"

import {
  Activity, Bell, BookOpen, Calculator, Calendar, CalendarDays, Clock,
  FileText, Flame, Flower2, Footprints, Heart, HeartPulse, Home,
  LayoutGrid, Leaf, Lightbulb, LineChart, Mail, MapPin, Music, Newspaper,
  NotebookPen, Pill, Scale, Search, Settings, Sprout, Sunrise, Target,
  Timer, Utensils, Watch, type LucideIcon,
} from "lucide-react"
import { EmergyAvatar } from "@/components/emergy/EmergyAvatar"
import { useEmergyState } from "@/lib/emergy-store"

const ICONS: Record<string, LucideIcon> = {
  "/dashboard": Home,
  "/dashboard/health": Heart,
  "/dashboard/chat": Sprout,
  "/dashboard/intake": LayoutGrid,
  "/dashboard/insights": LineChart,
  "/dashboard/habits": Activity,
  "/dashboard/calendar": Calendar,
  "/dashboard/journal": NotebookPen,
  "/dashboard/focus": Target,
  "/dashboard/settings": Settings,
  "/dashboard/lastfm": Music,
  "/dashboard/rescuetime": Timer,
  "/dashboard/toggl": Clock,
  "/dashboard/gmail": Mail,
  "/dashboard/home": Home,
  "/dashboard/reading": BookOpen,
  "/dashboard/location": MapPin,
  "/dashboard/brief": Newspaper,
  "/dashboard/checkin": Sunrise,
  "/dashboard/symptoms": HeartPulse,
  "/dashboard/cycle": Flower2,
  "/dashboard/report": FileText,
  "/dashboard/strava": Footprints,
  "/dashboard/fasting": Timer,
  "/dashboard/reminders": Bell,
  "/dashboard/garden": Leaf,
  "/dashboard/experiments": Search,
  "/dashboard/custom": Calculator,
  "/dashboard/week": CalendarDays,
  "/dashboard/timeline": Clock,
  "/dashboard/stats": Lightbulb,
  "/dashboard/streaks": Flame,
  "/dashboard/intake?tab=meds": Pill,
  "/dashboard/intake?tab=body": HeartPulse,
  "/dashboard/intake?tab=food": Utensils,
  "/dashboard/intake?tab=intake": LayoutGrid,
  "/dashboard/health?tab=weight": Scale,
  "/dashboard/health?tab=body": Watch,
  "/dashboard/health?tab=labs": Activity,
}

export function NavIcon({
  href,
  className,
  emergy,
}: {
  href: string
  className?: string
  emergy?: boolean
}) {
  const mood = useEmergyState()
  const path = href.split("?")[0]
  if (emergy || path === "/dashboard/chat") {
    return (
      <span className={className} aria-hidden>
        <EmergyAvatar mood={mood} fit="icon" size={18} />
      </span>
    )
  }
  const Icon = ICONS[href] ?? ICONS[path] ?? LayoutGrid
  return <Icon className={className} aria-hidden />
}
