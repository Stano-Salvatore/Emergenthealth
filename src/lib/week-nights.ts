// A HealthLog row is not a night. Logging a weigh-in writes a row whose only
// filled column is `weight`, and This Week used to count those as "nights
// recorded" — seven weigh-ins over a week the ring barely saw. The weekly
// review, the header, and the daily breakdown all have to mean the same
// thing: a day that actually holds sleep or another wearable reading.

export type WearableNightFields = {
  sleepDuration?: number | null
  steps?: number | null
  restingHR?: number | null
  readinessScore?: number | null
  hrv?: number | null
  spo2?: number | null
  activityScore?: number | null
  activeMinutes?: number | null
}

/** True when the day holds sleep or another wearable reading — not a weigh-in alone. */
export function hasWearableNight(log: WearableNightFields): boolean {
  return (
    log.sleepDuration != null
    || log.steps != null
    || log.restingHR != null
    || log.readinessScore != null
    || log.hrv != null
    || log.spo2 != null
    || log.activityScore != null
    || log.activeMinutes != null
  )
}

export function wearableNights<T extends WearableNightFields>(logs: T[]): T[] {
  return logs.filter(hasWearableNight)
}
