// Preference keys the first-run wizard writes, and the dashboard later reads.
// Kept in one place so the wizard, the API, NativeBridge and Getting started
// cannot drift onto different strings.

/** ISO timestamp of the Play-required health/wellness + Emergy consent. */
export const CONSENT_PREF = "health_wellness_consent_at"

/**
 * What the Notifications step recorded: "granted", "declined" (Not now), or
 * "skipped" (the whole wizard was skipped). NativeBridge must not raise the
 * Android prompt on the first dashboard load after a decline or a skip.
 */
export const NOTIF_CHOICE_PREF = "onboarding_notifications"

/** Same choice, on the phone, so NativeBridge can honour it without a round trip. */
export const NOTIF_CHOICE_LS = "eh_onboarding_notifications"

/** Until when the "Notifications are off" banner stays quiet. */
export const NOTIF_BANNER_SNOOZE_LS = "notif_banner_snoozed_until"
/** How long an explicit "Not now" in onboarding keeps that banner away. */
export const NOTIF_DECLINE_QUIET_MS = 14 * 24 * 60 * 60 * 1000

export type NotifChoice = "granted" | "declined" | "skipped"

export function isNotifChoice(v: unknown): v is NotifChoice {
  return v === "granted" || v === "declined" || v === "skipped"
}

/** True when the first dashboard load must not raise the OS notification prompt. */
export function notificationPromptHeld(choice: string | null | undefined): boolean {
  return choice === "declined" || choice === "skipped"
}
