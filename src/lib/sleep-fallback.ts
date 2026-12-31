// When the ring's night stops early, the phone's night stands in for it.
//
// The ring wins where it speaks (lib/health-precedence), which is right while
// the ring is worn all night. On 31 Dec 2026 the ring ran out of battery at
// 05:41 and logged 2h 23m of sleep, while Samsung Health, through Health
// Connect, had the whole night: 02:40 to 07:30. The ring still "spoke", so
// the phone's night was refused and the app showed 2.4h.
//
// The rule, kept simple:
//   - The ring's night is PARTIAL when another device's night (Samsung
//     Health, the phone, Apple Health, or the phone's own sleep estimate)
//     covers it, carries on at least an hour after the ring's night ended,
//     and is itself at least an hour longer than the ring's night.
//   - A partial ring night is replaced by that device's night, whole. Nothing
//     is added together, so no minute is counted twice.
//   - Health Connect's copy of the ring's own night never counts as "another
//     device".
//   - A sleep source the user picked in Settings is left alone.
//
// Pure, so it can be tested without a database.

import { NIGHT_CORE, NIGHT_EXTRA, type DaySources, type SourceValues } from "@/lib/data-sources"

/** How much longer the other night must run past the ring's end. */
export const PARTIAL_NIGHT_GAP_MIN = 60

const NIGHT_COLUMNS = [...NIGHT_CORE, ...NIGHT_EXTRA]
const OURA_IN_HC = "hc:com.ouraring.oura"

type Night = { start: number; end: number; values: SourceValues; source: string }

function readNight(source: string, values: SourceValues | undefined): Night | null {
  if (!values || values.sleepDuration == null) return null
  const start = typeof values.sleepStart === "string" ? Date.parse(values.sleepStart) : NaN
  const end = typeof values.sleepEnd === "string" ? Date.parse(values.sleepEnd) : NaN
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
  return { start, end, values, source }
}

/** The nights other devices recorded for the day, not counting the ring's own copies. */
function otherNights(sources: DaySources): Night[] {
  const ringCopy = sources[OURA_IN_HC]?.values
  const out: Night[] = []
  for (const [source, sample] of Object.entries(sources)) {
    const isOtherApp = source.startsWith("hc:") && source !== OURA_IN_HC
    const isCombinedHc = source === "hc"
    if (!isOtherApp && !isCombinedHc && source !== "apple" && source !== "phone") continue
    const night = readNight(source, sample.values)
    if (!night) continue
    // The combined Health Connect night is the ring's own when it is the same session.
    if (isCombinedHc && ringCopy && ringCopy.sleepStart === night.values.sleepStart && ringCopy.sleepEnd === night.values.sleepEnd) continue
    out.push(night)
  }
  return out
}

/**
 * The other device's night to use instead of a partial ring night, or null
 * when the ring's night is not partial.
 */
export function phoneNightForPartialRing(sources: DaySources): { source: string; values: SourceValues } | null {
  const ring = readNight("oura", sources.oura?.values)
  if (!ring) return null
  const gap = PARTIAL_NIGHT_GAP_MIN * 60_000
  const longer = otherNights(sources)
    .filter(n => n.start < ring.end && n.end >= ring.end + gap && (n.end - n.start) >= (ring.end - ring.start) + gap)
    .sort((a, b) => b.end - a.end || b.start - a.start)
  return longer[0] ? { source: longer[0].source, values: longer[0].values } : null
}

/**
 * The columns a writer should store for the day: written unchanged, or with
 * the night replaced by the other device's night when the ring's is partial.
 */
export function withPhoneNightIfRingPartial<T extends object>(
  written: T, sources: DaySources, sleepChoice?: string,
): T {
  if (sleepChoice && sleepChoice !== "auto") return written
  const phone = phoneNightForPartialRing(sources)
  if (!phone) return written
  const night: Record<string, unknown> = {}
  for (const c of NIGHT_COLUMNS) {
    const v = phone.values[c] ?? null
    night[c] = v !== null && (c === "sleepStart" || c === "sleepEnd") ? new Date(v as string) : v
  }
  return { ...written, ...night }
}
