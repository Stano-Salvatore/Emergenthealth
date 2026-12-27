// Last night's vitals against your own baselines — outliers or not.
//
// The anomaly scanner has computed these deviations since 3.2 and spoke only
// when something spiked. Samsung's Vitals screen showed why that is half a
// feature: "all five inside your usual band" is a finding, and on the days
// something DID move the user should not have to wait for the brief to
// mention it. Server component, one scan, no client fetch.
//
// The bands are the user's own 45-day median with a robust spread — never
// clinical ranges, and the footer says so. A signal the ring did not report
// last night shows a dash, not a zero. A stale ring gets one honest line
// instead of stale rows dressed as tonight's. Above the rows, the night
// graded as a whole (body-strain.ts): seven signals, including time to fall
// asleep and sleep efficiency.

import { cache } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { scanUserAnomalies } from "@/lib/anomaly-scan"

const scanOnce = cache(scanUserAnomalies)
import { userToday } from "@/lib/user-timezone"
import { vitalText } from "@/lib/vital-format"
import { loadCycle } from "@/lib/cycle-load"
import { lutealNote } from "@/lib/cycle-text"
import { CraftedVitalsTable } from "@/components/crafted/CraftedVitalsTable"
import { overnightBandStatus } from "@/lib/overnight-status"
import { InfoNote } from "@/components/ui/info-note"

const STRAIN_TONE = {
  none: "border-emerald-500/30 bg-emerald-500/5",
  minor: "border-amber-500/40 bg-amber-500/5",
  major: "border-rose-500/50 bg-rose-500/10",
} as const

export async function VitalsCard({ userId }: { userId: string }) {
  let scan
  try {
    scan = await scanOnce(userId)
  } catch {
    return null
  }

  if (scan.stale || scan.vitalsStale) {
    const note = `The ring has been quiet since ${(scan.vitalsStale ? scan.vitalsDate : scan.latestDate) ?? "a while ago"} — nothing recent enough to call "last night".`
    return (
      <>
        <div className="original-only">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Last night&apos;s vitals</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted-foreground">{note}</p>
            </CardContent>
          </Card>
        </div>
        <CraftedVitalsTable title="Last night's vitals" vitals={[]} staleNote={note} />
      </>
    )
  }
  if (scan.vitals.length === 0) return null

  // Oura files a night under the day you woke, so only a night dated today is
  // "last night"; anything older is named by its date rather than passed off
  // as this morning's.
  const today = await userToday(userId).catch(() => null)
  const isLastNight = scan.vitalsDate != null && scan.vitalsDate === today
  const title = isLastNight || !scan.vitalsDate
    ? "Last night's vitals"
    : `Vitals · night to ${new Date(scan.vitalsDate + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`

  // A dash is not a reading, and a header that counts it as "in your usual
  // band" is reassurance about something nobody measured.
  const measured = scan.vitals.filter(v => v.value != null)
  if (measured.length === 0) {
    return (
      <>
        <div className="original-only">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted-foreground">No overnight readings yet.</p>
            </CardContent>
          </Card>
        </div>
        <CraftedVitalsTable title={title} vitals={[]} staleNote="No overnight readings yet." />
      </>
    )
  }
  const flaggedCount = measured.filter(v => v.flagged).length

  // The luteal phase moves temperature, heart rate and HRV every cycle; say
  // so beside a strain built from those, for someone who tracks the cycle.
  let cycleLine: string | null = null
  if (scan.strain && scan.strain.signs.length > 0) {
    const cycle = await loadCycle(userId).catch(() => null)
    if (cycle?.settings.enabled) cycleLine = lutealNote(cycle.today, scan.strain.signs.map(s => s.metric))
  }
  // Rows at two sigma can all sit in band while a three-day resting-HR drift
  // or the strain grade built from those is off. The header follows the
  // stricter of the two, so Overview cannot say "all in your usual band"
  // under a night Insights has already graded.
  const band = overnightBandStatus({
    flaggedCount,
    measuredCount: measured.length,
    totalCount: scan.vitals.length,
    strainLevel: scan.strain?.level ?? null,
    strainHeadline: scan.strain?.headline ?? null,
  })
  const status = band.text

  return (
    <>
      <div className="original-only">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-baseline justify-between">
              <span>{title}</span>
              <span className="text-xs font-normal text-muted-foreground">{status}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {scan.strain && (
              <div className={`mb-2 rounded-md border px-2.5 py-2 ${STRAIN_TONE[scan.strain.level]}`}>
                <p className="text-xs font-semibold">{scan.strain.headline}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{scan.strain.summary}</p>
                {cycleLine && <p className="text-xs mt-1 leading-snug">🌸 {cycleLine}</p>}
              </div>
            )}
            <ul className="divide-y divide-border/60">
              {scan.vitals.map(v => (
                <li key={v.key} className="flex items-center justify-between py-1.5 text-sm">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${v.value == null ? "bg-muted-foreground/40" : v.flagged ? "bg-amber-400" : "bg-emerald-400"}`} />
                    {v.label}
                  </span>
                  <span className="tabular-nums">
                    {v.value != null ? (
                      <>
                        <span className="font-semibold">{vitalText(v.key, v.value, v.unit)}</span>
                        <span className="text-muted-foreground text-xs"> · usual {vitalText(v.key, v.baseline, v.unit)}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2">
              <InfoNote label="How these bands are judged">
                <p>Bands are your own 45-day median, not clinical ranges — a flag is something to notice, never a diagnosis. This panel watches overnight vitals, including time to fall asleep and sleep efficiency, at two sigma; Insights also watches multi-day drifts.</p>
              </InfoNote>
            </div>
          </CardContent>
        </Card>
      </div>
      <CraftedVitalsTable title={title} status={status} statusTone={band.tone} vitals={scan.vitals} />
    </>
  )
}
