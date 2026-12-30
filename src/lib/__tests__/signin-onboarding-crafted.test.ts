import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { HEALTH_CONNECT_DISCLOSURE } from "@/lib/health-connect-labels"
import { READ_TYPES } from "@/lib/health-connect-service"
import { notificationPromptHeld } from "@/lib/onboarding-prefs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted sign-in", () => {
  const page = strip("src/app/signin/page.tsx")
  const creds = strip("src/app/signin/CredentialsSignInForm.tsx")
  const mobile = strip("src/app/signin/MobileSignInButton.tsx")

  it("puts Continue with Google first, with a note that it also creates an account", () => {
    const googleAt = page.indexOf("<MobileSignInButton")
    const othersAt = page.lastIndexOf("<SignInOthers")
    expect(googleAt).toBeGreaterThan(-1)
    expect(othersAt).toBeGreaterThan(googleAt)
    expect(page.indexOf("signIn(\"google\"")).toBeLessThan(othersAt)
    expect(page).toMatch(/also creates a new account/)
    expect(strip("src/app/signin/SignInOthers.tsx")).toMatch(/Other ways to sign in/)
  })

  it("labels the username and password fields", () => {
    expect(creds).toMatch(/htmlFor="signin-username"/)
    expect(creds).toMatch(/htmlFor="signin-password"/)
    expect(creds).toMatch(/id="signin-username"/)
    expect(creds).toMatch(/id="signin-password"/)
  })

  it("uses Crafted cards and status tokens, not neon glass or hardcoded greens", () => {
    expect(page).not.toMatch(/blur-\[/)
    expect(page).not.toMatch(/backdropFilter/)
    expect(page).not.toMatch(/linear-gradient/)
    expect(page).toMatch(/EmergyPortrait/)
    expect(page).toMatch(/Syncs with Health Connect, Oura, and more/)
    expect(page).not.toMatch(/Health data synced via Oura/)
    expect(mobile).not.toMatch(/#22c55e|#f59e0b/)
    expect(mobile).toMatch(/text-status-on/)
    expect(creds).not.toMatch(/text-red-400/)
  })
})

describe("Health Connect disclosure names every type the app reads", () => {
  it("lists every read-only type, including blood oxygen, weight and calories", () => {
    expect(READ_TYPES).toHaveLength(20)
    expect(HEALTH_CONNECT_DISCLOSURE).toHaveLength(20)
    expect(HEALTH_CONNECT_DISCLOSURE.join(" ")).toMatch(/Blood oxygen/)
    expect(HEALTH_CONNECT_DISCLOSURE.join(" ")).toMatch(/Weight/)
    expect(HEALTH_CONNECT_DISCLOSURE.join(" ")).toMatch(/calories/i)
  })
})

describe("a declined notification prompt stays declined", () => {
  it("holds NativeBridge back after Not now or a skipped wizard", () => {
    expect(notificationPromptHeld("declined")).toBe(true)
    expect(notificationPromptHeld("skipped")).toBe(true)
    expect(notificationPromptHeld("granted")).toBe(false)
    expect(notificationPromptHeld(null)).toBe(false)
  })
})

describe("Day-1 dashboard stays calm", () => {
  it("does not pop the morning brief over a brand-new account's first day", () => {
    expect(strip("src/app/dashboard/layout.tsx")).toMatch(/accountCreatedAt=/)
    expect(strip("src/components/dashboard/MorningBriefPopup.tsx")).toMatch(/accountCreatedAt/)
    expect(strip("src/components/dashboard/MorningBriefPopup.tsx")).toMatch(/86_400_000/)
  })
})

describe("onboarding no longer uses the old Apple Health path or UI emoji", () => {
  it("points Apple Health at Settings → Health & Wearables", () => {
    const wizard = strip("src/app/onboarding/OnboardingWizard.tsx")
    expect(wizard).toMatch(/Settings → Health & Wearables/)
    expect(wizard).not.toMatch(/Settings → Data connections/)
    expect(wizard).not.toMatch(/emoji=/)
    expect(wizard).toMatch(/EmergyPortrait/)
    expect(wizard).not.toMatch(/text-green-400|text-red-400|amber-200|green-200/)
  })
})
