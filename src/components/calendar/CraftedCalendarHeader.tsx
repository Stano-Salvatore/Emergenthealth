"use client"

import type { RefObject } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Menu, RefreshCw, Settings } from "lucide-react"
import type { CalendarViewMode } from "@/lib/calendar-nav"
import type { OverlayFilter } from "@/lib/calendar-overlay-filter"
import { toggleSidebar } from "@/lib/ui-style"
import { MiniMonthPicker } from "./MiniMonthPicker"
import { OverlayFilterButton } from "./OverlayFilterButton"

const CRAFTED_VIEW_ORDER: CalendarViewMode[] = ["month", "week", "3day", "day", "agenda"]
const CRAFTED_VIEW_LABEL: Record<CalendarViewMode, string> = {
  month: "Month", week: "Week", "3day": "3d", day: "Day", agenda: "Agenda",
}

export function CraftedCalendarHeader({
  periodLabel,
  view,
  pickerOpen,
  pickerInitial,
  pickerSelected,
  loading,
  filter,
  onToday,
  onPrev,
  onNext,
  onTogglePicker,
  onPickDate,
  onChooseView,
  onSync,
  onFilterChange,
  pickerRef,
  flush = false,
}: {
  periodLabel: string
  view: CalendarViewMode
  pickerOpen: boolean
  pickerInitial: Date
  pickerSelected: Date
  loading: boolean
  filter: OverlayFilter
  onToday: () => void
  onPrev: () => void
  onNext: () => void
  onTogglePicker: () => void
  onPickDate: (day: Date) => void
  onChooseView: (v: CalendarViewMode) => void
  onSync: () => void
  onFilterChange: (next: OverlayFilter) => void
  pickerRef: RefObject<HTMLDivElement | null>
  /** Month view pulls the page to the screen edge; keep the controls inset. */
  flush?: boolean
}) {
  return (
    <div className={`crafted-calendar-header mb-1 flex-shrink-0 space-y-1 ${flush ? "px-3 pt-1.5 lg:px-0 lg:pt-0" : ""}`}>
      <div className="flex items-center gap-1 min-w-0">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Open menu"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card"
        >
          <Menu className="h-4 w-4 text-muted-foreground" />
        </button>
        <div className="relative min-w-0 flex-1" ref={pickerRef}>
          <button
            type="button"
            onClick={onTogglePicker}
            className="max-w-full text-[16px] font-semibold leading-tight hover:text-primary transition-colors"
            aria-label="Jump to a date"
          >
            {periodLabel}
          </button>
          {pickerOpen && (
            <MiniMonthPicker initial={pickerInitial} selected={pickerSelected} onPick={onPickDate} />
          )}
        </div>
        <button type="button" onClick={onPrev} aria-label="Previous" className="h-8 w-7 shrink-0 rounded-lg text-muted-foreground hover:bg-secondary/60 flex items-center justify-center">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" onClick={onNext} aria-label="Next" className="h-8 w-7 shrink-0 rounded-lg text-muted-foreground hover:bg-secondary/60 flex items-center justify-center">
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToday}
          className="h-8 shrink-0 rounded-full border border-border bg-card px-2 text-xs font-semibold"
        >
          Today
        </button>
        <Link
          href="/dashboard/settings"
          aria-label="Settings"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card"
        >
          <Settings className="h-4 w-4 text-muted-foreground" />
        </Link>
      </div>
      <div className="flex items-center gap-1">
        <div className="flex min-w-0 flex-1 rounded-full border bg-secondary/40 p-0.5 gap-0.5">
          {CRAFTED_VIEW_ORDER.map(v => (
            <button
              key={v}
              type="button"
              onClick={() => onChooseView(v)}
              className={`flex-1 min-w-0 px-1 py-1 text-[11px] font-semibold rounded-full transition-all
                ${view === v ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {CRAFTED_VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={loading}
          aria-label="Sync"
          className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 flex items-center justify-center disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
        <OverlayFilterButton filter={filter} onChange={onFilterChange} />
      </div>
    </div>
  )
}
