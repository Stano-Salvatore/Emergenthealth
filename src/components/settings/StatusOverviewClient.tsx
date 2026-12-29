"use client"

import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { DeviceStatusChips } from "@/components/settings/DeviceStatusChips"
import { jumpToSettings } from "@/lib/settings-jump"
import { settingsAnchorFor, statusNeedsLook, type StatusRow, type StatusTone } from "@/lib/status-rows"

const DOT: Record<StatusTone, string> = {
  ok: "bg-status-on",
  warn: "bg-status-watch",
  bad: "bg-status-off",
  off: "bg-muted-foreground/40",
}
const TEXT: Record<StatusTone, string> = {
  ok: "text-foreground",
  warn: "text-status-watch",
  bad: "text-status-off",
  off: "text-muted-foreground",
}

export function StatusLine({ row }: { row: StatusRow }) {
  const href = statusNeedsLook(row) ? settingsAnchorFor(row.id) : null
  const body = (
    <>
      <div className="flex items-center gap-2 min-w-0">
        <span className={`h-2 w-2 rounded-full shrink-0 ${DOT[row.tone]}`} aria-hidden />
        <span className="text-sm leading-snug truncate">{row.label}</span>
      </div>
      <div className="flex items-start gap-1 shrink-0 max-w-[55%]">
        <div className="text-right min-w-0">
          <p className={`text-xs leading-snug ${TEXT[row.tone]}`}>{row.value}</p>
          {row.detail && <p className="text-[10px] text-muted-foreground leading-snug truncate">{row.detail}</p>}
        </div>
        {href && <ChevronRight className="h-3.5 w-3.5 mt-0.5 text-muted-foreground shrink-0" aria-hidden />}
      </div>
    </>
  )
  const cls = "flex items-start justify-between gap-3 py-1.5 border-b border-border/40 last:border-0"
  if (href) {
    return (
      <a
        href={href}
        onClick={e => {
          e.preventDefault()
          jumpToSettings(href)
        }}
        className={`${cls} -mx-1 px-1 rounded-md hover:bg-secondary/40 transition-colors min-h-11`}
      >
        {body}
      </a>
    )
  }
  return <div className={cls}>{body}</div>
}

export function StatusOverviewClient({ rows }: { rows: StatusRow[] }) {
  const [showAll, setShowAll] = useState(false)
  const groups: StatusRow["group"][] = ["Data", "Notifications", "Emergy"]
  const visible = (row: StatusRow) => showAll || statusNeedsLook(row)
  const hiddenCount = rows.filter(r => !statusNeedsLook(r)).length

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
        {groups.map(g => {
          const groupRows = rows.filter(r => r.group === g && visible(r))
          if (groupRows.length === 0) return null
          return (
            <div key={g} className="pt-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 pt-1">{g}</p>
              {groupRows.map(r => <StatusLine key={r.id} row={r} />)}
            </div>
          )
        })}
        <DeviceStatusChips showAll={showAll} />
      </div>
      {(hiddenCount > 0 || !showAll) && (
        <button
          type="button"
          onClick={() => setShowAll(v => !v)}
          className="inline-flex items-center min-h-11 px-3 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
        >
          {showAll ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  )
}
