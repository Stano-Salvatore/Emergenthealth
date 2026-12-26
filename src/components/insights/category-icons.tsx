"use client"

import type { LucideIcon } from "lucide-react"
import {
  Moon, Heart, HeartPulse, CalendarDays, MapPin, Briefcase, Activity, Utensils,
  Pill, Combine, Bandage, Dumbbell, Hourglass, CheckSquare, Ruler, Target, Coffee,
  Smartphone, Music, Wallet, Calendar, Tag, SlidersHorizontal, Repeat, CircleDashed, Scale,
} from "lucide-react"
import { CraftedGlyph } from "@/components/crafted/CraftedGlyph"

export const CATEGORY_ICON: Record<string, LucideIcon> = {
  sleep: Moon,
  recovery: Heart,
  heart: HeartPulse,
  week: CalendarDays,
  places: MapPin,
  work: Briefcase,
  stress: Activity,
  food: Utensils,
  supplements: Pill,
  interactions: Combine,
  symptoms: Bandage,
  fitness: Dumbbell,
  fasting: Hourglass,
  habits: CheckSquare,
  custom: Ruler,
  focus: Target,
  caffeine: Coffee,
  screen: Smartphone,
  music: Music,
  money: Wallet,
  calendar: Calendar,
  tags: Tag,
  consistency: SlidersHorizontal,
  streaks: Repeat,
  absence: CircleDashed,
  body: Scale,
}

export function CategoryGlyph({
  category, emoji, className = "h-4 w-4", emojiClassName = "text-lg leading-none",
}: {
  category: string
  emoji: string
  className?: string
  emojiClassName?: string
}) {
  const icon = CATEGORY_ICON[category] ?? Activity
  return <CraftedGlyph icon={icon} emoji={emoji} className={className} emojiClassName={emojiClassName} />
}
