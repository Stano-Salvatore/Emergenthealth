import { describe, it, expect } from "vitest"
import { overnightBandStatus } from "@/lib/overnight-status"

describe("overnightBandStatus", () => {
  it("keeps the usual-band line when the five vitals and strain both agree", () => {
    expect(overnightBandStatus({
      flaggedCount: 0, measuredCount: 5, totalCount: 5, strainLevel: "none",
    })).toEqual({ text: "all in your usual band", tone: "good" })
  })

  it("does not call a major-strain night usual just because the five vitals sat in band", () => {
    // Sleep latency and a three-day resting-HR drift can grade major while
    // resting HR, HRV, breathing, temperature and oxygen are each under 2σ.
    expect(overnightBandStatus({
      flaggedCount: 0,
      measuredCount: 5,
      totalCount: 5,
      strainLevel: "major",
      strainHeadline: "Major signs of strain",
    })).toEqual({ text: "Major signs of strain", tone: "off" })
  })

  it("still names vitals that left the band", () => {
    expect(overnightBandStatus({
      flaggedCount: 1, measuredCount: 5, totalCount: 5, strainLevel: "minor",
      strainHeadline: "Minor signs of strain",
    }).text).toBe("1 outside the usual band")
  })
})
