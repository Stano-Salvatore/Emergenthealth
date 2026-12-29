import { Card, CardContent } from "@/components/ui/card"
import { loadStatusOverview } from "@/lib/status-overview"
import { dayLabel } from "@/lib/status-rows"
import { StatusOverviewClient } from "@/components/settings/StatusOverviewClient"
import { SyncNowButton } from "@/components/settings/SyncNowButton"

/**
 * Everything the app is connected to, and when it last worked — one glance,
 * before the sections below. Server-known things come from the
 * database; the things only the phone knows (permissions, whether the chat
 * head is up, background location) are added by the device chips, which
 * render nothing on the web.
 */
export async function StatusOverview({ userId, isOwner = false }: { userId: string; isOwner?: boolean }) {
  const { rows, today, cadenceMinutes, overdueHours, newestHealthDate, serverSources } = await loadStatusOverview(userId, { isOwner })
  const attention = rows.filter(r => r.tone === "bad" || r.tone === "warn").length
  const working = rows.filter(r => r.tone === "ok").length
  const glance = attention > 0
    ? `${attention} thing${attention === 1 ? "" : "s"} worth a look.`
    : working > 0 ? "Everything connected is working." : "Nothing connected yet."

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium">At a glance</p>
          <div className="flex items-center gap-1.5">
            <p className="text-[11px] text-muted-foreground">
              {glance}
            </p>
            {serverSources.length > 0 && <SyncNowButton sources={serverSources} />}
          </div>
        </div>
        <StatusOverviewClient rows={rows} />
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
