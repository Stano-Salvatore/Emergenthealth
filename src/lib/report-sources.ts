// Names where a health report's vitals came from. Pure.

import { EARLIER, METRICS, attribute, familyOf, isHcOrigin, sourceLabel, toValues, type DaySources } from "@/lib/data-sources"

const NAMES: Record<string, string> = {
  oura: "a consumer wearable (Oura ring)",
  hc: "Health Connect",
  apple: "Apple Health",
  manual: "manual entry",
  import: "an imported file",
}
const REPORT_METRICS = METRICS.filter(m => ["sleep", "steps", "restingHR", "hrv", "spo2", "breathingRate", "readinessScore"].includes(m.id))

/** The sources behind the values shown, most used first, as one phrase. Null when none is known. */
export function describeReportSources(days: { row: object; sources: DaySources }[]): string | null {
  const count = new Map<string, number>()
  for (const { row, sources } of days) {
    const values = toValues(row)
    for (const m of REPORT_METRICS) {
      let s = attribute(m, values, sources)
      if (s === EARLIER) s = Object.keys(sources).find(k => isHcOrigin(k) && sources[k].values[m.primary] === values[m.primary]) ?? s
      if (!s || s === EARLIER) continue
      let name = NAMES[familyOf(s)]
      if (!name) continue
      if (familyOf(s) === "hc") {
        // Name the app behind Health Connect when it is a known one.
        const app = Object.keys(sources).find(k => isHcOrigin(k) && sources[k].values[m.primary] === values[m.primary])
        const label = app ? sourceLabel(app).replace(/ via Health Connect$/, "") : ""
        if (app && label !== app.slice(3) && !["Health Connect", "Android", "This phone"].includes(label)) name = `${label} via Health Connect`
      }
      count.set(name, (count.get(name) ?? 0) + 1)
    }
  }
  const names = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n)
  if (!names.length) return null
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export const reportSourceText = (s: string | null | undefined) => s || "the patient's connected devices and apps"
