import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

// Play and a Slovak/EU store listing read the public legal pages, not the
// Settings screen. These pages are prose nothing imports, so a stale
// jurisdiction placeholder, a Settings path that no longer exists, or a
// privacy claim the app no longer honours would ship unnoticed. The strings
// below are the ones Wave 3 required to stay true.

const TERMS = "src/app/terms/page.tsx"
const PRIVACY = "src/app/privacy/page.tsx"
const DELETE = "src/app/account-delete/page.tsx"
const SETTINGS = "src/app/dashboard/settings/page.tsx"

const terms = () => readFileSync(TERMS, "utf8")
const privacy = () => readFileSync(PRIVACY, "utf8")
const del = () => readFileSync(DELETE, "utf8")
const settings = () => readFileSync(SETTINGS, "utf8")

describe("legal pages for Play Store and EU/Slovak listing", () => {
  it("dates both policies December 2026 and names Emergenthealth", () => {
    expect(terms()).toContain("Last updated: December 2026")
    expect(privacy()).toContain("Last updated: December 2026")
    expect(terms()).toContain("Emergenthealth")
    expect(privacy()).toContain("Emergenthealth")
    expect(terms()).not.toMatch(/EmergentHealth/)
    expect(privacy()).not.toMatch(/EmergentHealth/)
  })

  it("puts governing law in the Slovak Republic with an EU consumer carve-out", () => {
    expect(terms()).toContain("Slovak Republic")
    expect(terms()).toMatch(/mandatory consumer/i)
    expect(terms()).not.toContain("[Jurisdiction to be specified]")
  })

  it("covers Stripe and Google Play subscriptions, trials, renewal, refunds, and deletion", () => {
    const src = terms()
    expect(src).toMatch(/Stripe/)
    expect(src).toMatch(/Google Play/)
    expect(src).toMatch(/free trial/i)
    expect(src).toMatch(/renew/i)
    expect(src).toMatch(/refund/i)
    expect(src).toMatch(/cancel/i)
    expect(src).toMatch(/account deletion|Deleting your/i)
  })

  it("points deletion at the real Settings section and the public /account-delete page", () => {
    expect(settings()).toContain('title="Privacy & Data"')
    for (const src of [terms(), privacy(), del()]) {
      expect(src).toContain("Settings → Privacy &amp; Data")
      expect(src).not.toContain("Export &amp; Delete")
      expect(src).not.toContain("Export & Delete")
    }
    expect(privacy()).toContain('href="/account-delete"')
    expect(terms()).toContain('href="/account-delete"')
    expect(del()).toContain('href="/privacy"')
    expect(del()).toContain('href="/terms"')
  })

  it("describes the data and processors the Play Data safety form has to match", () => {
    const src = privacy()
    for (const phrase of [
      "cycle tracking",
      "medications and supplements",
      "journal entries",
      "Emergy conversation and memory",
      "ambient light",
      "barometric pressure",
      "background GPS",
      "Google Timeline",
      "weather coordinates",
      "Google Health Connect",
      "Apple Health",
      "Oura Ring",
      "Strava",
      "Telegram",
      "GitHub",
      "RescueTime",
      "Last.fm",
      "Stripe",
      "Google Play",
      "Firebase Cloud Messaging",
      "Web Push",
    ]) {
      expect(src, `privacy policy is missing "${phrase}"`).toContain(phrase)
    }
  })

  it("does not claim notifications are only the ones the user scheduled", () => {
    expect(privacy()).not.toContain("Nothing is sent that you did not schedule.")
    expect(privacy()).toMatch(/turn them off anytime in Settings/i)
  })

  it("describes credential storage without claiming every token is application-encrypted", () => {
    const src = privacy()
    expect(src).toMatch(/encrypted\s+at rest where that protection applies/)
    expect(src).toMatch(/SHA-256/)
    expect(src).toMatch(/Passkeys store a public key/)
    expect(src).not.toContain("API tokens for connected services are stored encrypted in the database.")
  })

  it("states EU GDPR rights, including the Slovak supervisory authority", () => {
    const src = privacy()
    expect(src).toMatch(/GDPR/)
    expect(src).toMatch(/Access/)
    expect(src).toMatch(/Rectification/)
    expect(src).toMatch(/Erasure/)
    expect(src).toMatch(/portability/i)
    expect(src).toMatch(/Withdrawal of consent/)
    expect(src).toContain("Úrad na ochranu osobných údajov SR")
    expect(src).toContain("privacy@emergenthealth.app")
    expect(src).toContain("legal@emergenthealth.app")
    expect(src).toContain("hello@emergenthealth.app")
  })
})
