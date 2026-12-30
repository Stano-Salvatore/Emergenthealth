// Human names for the Health Connect types the app reads. The
// onboarding disclosure has to list every one of them before the OS prompt.
// Kept off health-connect-service so a server page can name them without
// pulling the Capacitor plugin.

export const HEALTH_CONNECT_DISCLOSURE = [
  "Steps",
  "Sleep",
  "Resting heart rate",
  "Heart rate variability",
  "Blood oxygen",
  "Weight",
  "Active calories",
  "Total calories",
  "Exercise",
  "Heart rate",
  "Distance",
  "Floors climbed",
  "Respiratory rate",
  "Body temperature",
  "Body fat",
  "Blood pressure",
  "Blood glucose",
  "Hydration",
  "Nutrition",
  "VO2 max",
] as const

const TYPE_LABELS: Record<string, string> = {
  SleepSession: "Sleep",
  RestingHeartRate: "Resting heart rate",
  HeartRateVariabilityRmssd: "Heart rate variability",
  OxygenSaturation: "Blood oxygen",
  ActiveCaloriesBurned: "Active calories",
  TotalCaloriesBurned: "Total calories",
  ExerciseSession: "Exercise",
  HeartRateSeries: "Heart rate",
}

/** Record type names as a person would read them. */
export const hcTypeNames = (types: string[]) => types.map(t => TYPE_LABELS[t] ?? t).join(", ")
