"use client"

import { Plus } from "lucide-react"

export function CalendarFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Add event"
      className="crafted-only fixed right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 lg:bottom-8"
      style={{ bottom: "calc(5.75rem + env(safe-area-inset-bottom))" }}
    >
      <Plus className="h-6 w-6" />
    </button>
  )
}
