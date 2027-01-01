// When the ring's step count is clearly partial, the phone's count stands in.
//
// The ring wins where it speaks, which is right while it is worn all day.
// On 9 Dec 2026 the ring logged 2 steps and the phone logged 3,739; on
// 17 Dec, 440 against 6,968; on 15 Dec, 1,493 against 3,764. The ring still
// "spoke", so the phone count was refused.
//
// The rule, kept simple:
//   - The ring's day is PARTIAL when another device (Samsung Health, the
//     phone, or Health Connect's combined count) has at least 1,000 more
//     steps and at least 1.5 times as many.
//   - A partial ring day is replaced by that device's count, whole. Sources
//     are never added together.
//   - Health Connect's copy of the ring's own count never counts as another device.
//   - A steps source the user picked in Settings is left alone.
//   - A day that is not over yet is left alone, because the ring may simply
//     not have synced yet.

import type { DaySources } from "@/lib/data-sources"

export const PARTIAL_STEPS_RATIO = 1.5
export const PARTIAL_STEPS_GAP = 1000

const OURA_IN_HC = "hc:com.ouraring.oura"

function stepsOf(values: { steps?: unknown } | undefined): number | null {
  const v = values?.steps
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

/** The other device's step count to use instead of a partial ring day, or null. */
export function phoneStepsForPartialRing(sources: DaySources): number | null {
  const ring = stepsOf(sources.oura?.values) ?? stepsOf(sources[OURA_IN_HC]?.values)
  if (ring == null) return null
  const ringCopy = stepsOf(sources[OURA_IN_HC]?.values)
  let best: number | null = null
  for (const [source, sample] of Object.entries(sources)) {
    const isOtherApp = source.startsWith("hc:") && source !== OURA_IN_HC
    const isCombinedHc = source === "hc"
    if (!isOtherApp && !isCombinedHc && source !== "apple" && source !== "phone") continue
    const steps = stepsOf(sample.values)
    if (steps == null) continue
    if (isCombinedHc && ringCopy != null && ringCopy === steps && steps === ring) continue
    if (steps - ring < PARTIAL_STEPS_GAP) continue
    if (steps < ring * PARTIAL_STEPS_RATIO) continue
    if (best == null || steps > best) best = steps
  }
  return best
}

export function withPhoneStepsIfRingPartial<T extends object>(
  written: T, sources: DaySources, stepsChoice?: string, dayOver = true,
): T {
  if (!dayOver) return written
  if (stepsChoice && stepsChoice !== "auto") return written
  const phone = phoneStepsForRingPartialSafe(sources)
  if (phone == null) return written
  return { ...written, steps: phone }
}

function phoneStepsForRingPartialSafe(sources: DaySources): number | null {
  return phoneStepsForPartialRing(sources)
}
