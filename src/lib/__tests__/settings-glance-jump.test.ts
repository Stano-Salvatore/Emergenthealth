import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { settingsAnchorFor, settingsSectionForHash, statusNeedsLook } from "@/lib/status-rows"

describe("At a glance jumps to the failing service", () => {
  it("sends Last.fm and Screen time to their Settings cards", () => {
    expect(settingsAnchorFor("lastfm")).toBe("#lastfm")
    expect(settingsAnchorFor("screentime")).toBe("#screentime")
    expect(settingsSectionForHash("lastfm")).toBe("connected")
    expect(settingsSectionForHash("screentime")).toBe("emergy-phone")
    expect(settingsAnchorFor("location")).toBe("#background-location")
    expect(settingsAnchorFor("meds")).toBe("/dashboard/medications")
    expect(settingsAnchorFor("fcm")).toBe("#phone-notifications")
  })

  it("treats amber, red, and a source that went quiet as worth a look", () => {
    expect(statusNeedsLook({ tone: "bad", value: "failed 2 h ago" })).toBe(true)
    expect(statusNeedsLook({ tone: "warn", value: "data 4 days ago" })).toBe(true)
    expect(statusNeedsLook({ tone: "off", value: "went quiet 16 days ago" })).toBe(true)
    expect(statusNeedsLook({ tone: "ok", value: "synced 1 h ago" })).toBe(false)
    expect(statusNeedsLook({ tone: "off", value: "not connected" })).toBe(false)
  })

  it("makes attention rows links on the overview card", () => {
    const card = readFileSync("src/components/settings/StatusOverviewClient.tsx", "utf8")
    expect(card).toMatch(/settingsAnchorFor/)
    expect(card).toMatch(/ChevronRight/)
    expect(card).toMatch(/href=\{href\}/)
    expect(card).toMatch(/Show all/)
    expect(card).toMatch(/jumpToSettings/)
  })
})
