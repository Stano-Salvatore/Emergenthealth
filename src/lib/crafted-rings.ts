/** Adaptive 3-ring snapshot: wearable scores when the source provides them,
 *  otherwise Sleep / Steps / Active min so a phone-only account never sees
 *  blank Oura rings. */

export type RingMode = "wearable" | "phone"

export interface RingSource {
  sleepScore: number | null
  sleepDurationMin: number | null
  readinessScore: number | null
  activityScore: number | null
  steps: number | null
  activeMinutes: number | null
  hrv: number | null
  /** From heart-rate zones (lib/health-connect-activity); null without heart-rate data. */
  heartPoints?: number | null
  ouraConnected?: boolean
}

export interface CraftedRing {
  key: string
  label: string
  score: number | null
  primary: string
  baseline: string
  tone: "sleep" | "recovery" | "move"
}

export function ringMode(src: RingSource): RingMode {
  if (src.ouraConnected || src.readinessScore != null || src.activityScore != null) return "wearable"
  return "phone"
}

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)))
}

function hoursLabel(min: number | null): string {
  if (min == null) return "—"
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return m === 0 ? `${h}h` : `${h}h ${m.toString().padStart(2, "0")}m`
}

export function craftedRings(
  src: RingSource,
  goals: { sleepH: number; steps: number; activeMin?: number },
): CraftedRing[] {
  const sleepGoalMin = goals.sleepH * 60
  const sleepScore = src.sleepScore ?? (
    src.sleepDurationMin != null && sleepGoalMin > 0
      ? clampScore((src.sleepDurationMin / sleepGoalMin) * 100)
      : null
  )

  if (ringMode(src) === "wearable") {
    return [
      {
        key: "sleep",
        label: "Sleep",
        score: sleepScore,
        primary: hoursLabel(src.sleepDurationMin),
        baseline: src.sleepScore != null ? `score ${src.sleepScore}` : `goal ${goals.sleepH}h`,
        tone: "sleep",
      },
      {
        key: "readiness",
        label: "Readiness",
        score: src.readinessScore,
        primary: src.hrv != null ? `${Math.round(src.hrv)} ms HRV` : "—",
        baseline: src.readinessScore != null ? `score ${src.readinessScore}` : "wearable",
        tone: "recovery",
      },
      {
        key: "activity",
        label: "Activity",
        score: src.activityScore ?? (
          src.steps != null && goals.steps > 0 ? clampScore((src.steps / goals.steps) * 100) : null
        ),
        primary: src.steps != null ? `${src.steps.toLocaleString()} steps` : "—",
        baseline: `goal ${goals.steps.toLocaleString()}`,
        tone: "move",
      },
    ]
  }

  const activeGoal = goals.activeMin ?? 30
  const stepsScore = src.steps != null && goals.steps > 0
    ? clampScore((src.steps / goals.steps) * 100)
    : null

  const rings: CraftedRing[] = [
    {
      key: "sleep",
      label: "Sleep",
      score: sleepScore,
      primary: hoursLabel(src.sleepDurationMin),
      baseline: `goal ${goals.sleepH}h`,
      tone: "sleep",
    },
    {
      key: "steps",
      label: "Steps",
      score: stepsScore,
      primary: src.steps != null ? `${src.steps.toLocaleString()} steps` : "—",
      baseline: `goal ${goals.steps.toLocaleString()}`,
      tone: "recovery",
    },
  ]
  // The third ring needs a measurement of its own. Without one it is left out.
  if (src.heartPoints != null) {
    rings.push({
      key: "heart",
      label: "Heart points",
      score: clampScore((src.heartPoints / HEART_GOAL) * 100),
      primary: `${src.heartPoints} pts`,
      baseline: `goal ${HEART_GOAL}`,
      tone: "move",
    })
  } else if (src.activeMinutes != null) {
    rings.push({
      key: "active",
      label: "Active min",
      score: activeGoal > 0 ? clampScore((src.activeMinutes / activeGoal) * 100) : null,
      primary: `${src.activeMinutes} min`,
      baseline: `goal ${activeGoal} min`,
      tone: "move",
    })
  }
  return rings
}

/** 150 a week, the usual weekly target, spread over seven days. */
const HEART_GOAL = 22

export const ringColumns = (n: number) => (n === 2 ? "grid-cols-2" : "grid-cols-3")

/** Place a reading on a 0–100 track against its personal baseline. */
export function baselineTickPos(value: number | null, baseline: number, z: number | null): number {
  if (value == null) return 50
  if (z != null) return Math.max(6, Math.min(94, 50 + z * 16))
  if (baseline === 0) return 50
  const ratio = value / baseline
  return Math.max(6, Math.min(94, 50 + (ratio - 1) * 80))
}
