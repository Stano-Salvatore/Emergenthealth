"use client"

import {
  MapPin, Bell, Check, Calendar, Pill, Dumbbell, Timer, Sparkles, Moon, Clock,
  type LucideIcon,
} from "lucide-react"
import { eventGlyphName } from "@/lib/calendar-event-label"
import type { CalendarEvent } from "@/lib/calendar-event-model"

const EVENT_GLYPH: Record<ReturnType<typeof eventGlyphName>, LucideIcon> = {
  MapPin, Bell, Pill, Check, Dumbbell, Timer, Sparkles, Moon, Calendar, Clock,
}

export function EventGlyph({ event, className }: { event: CalendarEvent; className?: string }) {
  const Icon = EVENT_GLYPH[eventGlyphName(event.kind, event.title, event.description)]
  return <Icon className={className ?? "h-3 w-3 shrink-0 opacity-90"} aria-hidden />
}
