// The onboarding wizard's steps, decided by what is known about the person.
// Consent comes before anything personal is collected. How patterns work
// comes before the profile questions: every question after it is in service
// of those patterns, and reads as a request without it.
// The cycle question is asked of everyone except someone who said male —
// people who menstruate are not only those who picked "female".

export type OnboardingStep = "welcome" | "consent" | "patterns" | "about" | "cycle" | "connect" | "notify" | "done"

export function onboardingSteps(known: { sex: "male" | "female" | null }): OnboardingStep[] {
  return ["welcome", "consent", "patterns", "about", ...(known.sex === "male" ? [] : ["cycle" as const]), "connect", "notify", "done"]
}

/** What the connect step shows as already done. */
export interface OnboardingConnections {
  oura: boolean
  strava: boolean
  /** Whether "Connect Strava" can work for this account yet (lib/strava-access). */
  stravaOffered: boolean
  /** An iPhone Shortcut has delivered Apple Health data at least once. */
  appleHealth: boolean
  /** True only for an account holding a Google grant that includes the calendar. */
  calendar: boolean
}
