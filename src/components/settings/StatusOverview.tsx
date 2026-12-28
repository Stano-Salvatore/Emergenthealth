import { Card, CardContent } from "@/components/ui/card"
import { loadStatusOverview } from "@/lib/status-overview"
import { dayLabel, settingsAnchorFor, statusNeedsLook, type StatusRow, type StatusTone } from "@/lib/status-rows"
import { DeviceStatusChips } from "@/components/settings/DeviceStatusChips"
import { SyncNowButton } from "@/components/settings/SyncNowButton"
import { ChevronRight } from "lucide-react"

const DOT: Record<StatusTone, string> = {
  ok: "bg-emerald-400",
  warn: "bg-amber-400",
  bad: "bg-red-400",
  off: "bg-muted-foreground/40",
}
const TEXT: Record<StatusTone, string> = {
  ok: "text-foreground",
  warn: "text-amber-400",
  bad: "text-red-400",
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
      <a href={href} className={`${cls} -mx-1 px-1 rounded-md hover:bg-secondary/40 transition-colors`}>
        {body}
      </a>
    )
  }
  return <div className={cls}>{body}</div>
}

/**
 * Everything the app is connected to, and when it last worked — one glance,
 * before the twenty-five cards below. Server-known things come from the
 * database; the things only the phone knows (permissions, whether the chat
 * head is up, background location) are added by the device chips, which
 * render nothing on the web.
 *
 * This is also where sync status lives now. There used to be a second card
 * further down repeating the same sources with the same times, which meant two
 * places to look and two chances for them to disagree. Everything that card
 * offered on its own — the button, what a run actually brought back, and the
 * freshest day held — is here instead.
 */
export async function StatusOverview({ userId }: { userId: string }) {
  const { rows, today, cadenceMinutes, overdueHours, newestHealthDate, serverSources } = await loadStatusOverview(userId)
  const groups: StatusRow["group"][] = ["Data", "Notifications", "Emergy"]
  const attention = rows.filter(r => r.tone === "bad" || r.tone === "warn").length
  // A new account has every row "off", which counts as nothing to worry
  // about — and read "Everything connected is working" over a list where
  // nothing was connected. Reassurance needs at least one thing to reassure about.
  const working = rows.filter(r => r.tone === "ok").length
  const glance = attention > 0
    ? `${attention} thing${attention === 1 ? "" : "s"} worth a look.`
    : working > 0 ? "Everything connected is working." : "Nothing connected yet."

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">At a glance</p>
          <div className="flex items-center gap-1.5">
            <p className="text-[11px] text-muted-foreground">
              {glance}
            </p>
            {serverSources.length > 0 && <SyncNowButton sources={serverSources} />}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
          {groups.map(g => (
            <div key={g} className="pt-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 pt-1">{g}</p>
              {rows.filter(r => r.group === g).map(r => <StatusLine key={r.id} row={r} />)}
            </div>
          ))}
          <DeviceStatusChips />
        </div>
        {/* The times above are when a run last FINISHED, not when it was due —
            GitHub schedules the server ones and can delay them. Phone sources
            sync when you open the app and only record their successes.

            This line used to read "Server syncs run every 30 minutes", which is
            what the workflow asks for and not what happens: the live run
            history has these landing two to five hours apart. Someone reading
            "30 minutes" beside "synced 4h ago" has been handed a fault that
            isn't there, and the screen's job is the opposite of that. It now
            says what is asked for, what arrives, and the gap at which the amber
            dots above actually appear. */}
        <p className="ops-internal text-[11px] text-muted-foreground/70 pt-1 leading-snug">
          Server syncs are queued every {cadenceMinutes} minutes and GitHub runs them when it can,
          often hours later. One goes amber here after {overdueHours} quiet hours.
          Phone syncs run when you open the app.
          {newestHealthDate && (
            <> Freshest health day held: <span className="text-foreground/80">{dayLabel(newestHealthDate, today)}</span>
            {" — a second opinion, in case a sync reports success and brings back nothing."}</>
          )}
        </p>
      </CardContent>
    </Card>
  )
}
