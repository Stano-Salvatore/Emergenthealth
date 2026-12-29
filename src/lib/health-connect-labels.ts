// Human names for the eight Health Connect types the app reads. The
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
] as const
