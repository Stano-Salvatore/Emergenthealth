import { describe, it, expect } from "vitest"
import { phoneNightForPartialRing, withPhoneNightIfRingPartial } from "@/lib/sleep-fallback"
import type { DaySources } from "@/lib/data-sources"

// Stanislav's night into 31 Dec 2026: the ring died at 05:41, Samsung Health saw 02:40-07:30.
const ringPartial: DaySources = {
  oura: { values: { sleepDuration: 143, deepSleep: 34, remSleep: 28, lightSleep: 81, sleepStart: "2026-12-31T01:49:31.000Z", sleepEnd: "2026-12-31T04:41:01.000Z", sleepEfficiency: 83, timeInBed: 172 }, at: 2 },
  hc: { values: { sleepDuration: 290, sleepStart: "2026-12-31T01:40:00.000Z", sleepEnd: "2026-12-31T06:30:00.000Z" }, at: 3 },
  "hc:com.sec.android.app.shealth": { values: { sleepDuration: 290, sleepStart: "2026-12-31T01:40:00.000Z", sleepEnd: "2026-12-31T06:30:00.000Z" }, at: 3 },
}

describe("phone night for a partial ring night", () => {
  it("uses Samsung Health's whole night when the ring stopped early", () => {
    expect(phoneNightForPartialRing(ringPartial)?.values.sleepDuration).toBe(290)
    const written = withPhoneNightIfRingPartial({
      sleepDuration: 143, deepSleep: 34, remSleep: 28, lightSleep: 81,
      sleepStart: new Date("2026-12-31T01:49:31.000Z"), sleepEnd: new Date("2026-12-31T04:41:01.000Z"),
      sleepEfficiency: 83, timeInBed: 172, steps: 727,
    }, ringPartial)
    expect(written.sleepDuration).toBe(290)
    expect(written.sleepEnd).toEqual(new Date("2026-12-31T06:30:00.000Z"))
    // The ring's stages and details described only its part of the night.
    expect(written.deepSleep).toBeNull()
    expect(written.sleepEfficiency).toBeNull()
    expect(written.timeInBed).toBeNull()
    expect(written.steps).toBe(727)
  })

  it("keeps a full ring night, even when Health Connect holds the ring's own copy", () => {
    const full: DaySources = {
      oura: { values: { sleepDuration: 366, sleepStart: "2026-12-30T01:50:01.000Z", sleepEnd: "2026-12-30T11:14:01.000Z" }, at: 1 },
      hc: { values: { sleepDuration: 564, sleepStart: "2026-12-30T01:50:01.000Z", sleepEnd: "2026-12-30T11:14:01.000Z" }, at: 1 },
      "hc:com.ouraring.oura": { values: { sleepDuration: 564, sleepStart: "2026-12-30T01:50:01.000Z", sleepEnd: "2026-12-30T11:14:01.000Z" }, at: 1 },
    }
    expect(phoneNightForPartialRing(full)).toBeNull()
    expect(withPhoneNightIfRingPartial({ sleepDuration: 366 }, full).sleepDuration).toBe(366)
  })

  it("keeps the ring when the phone's night ends less than an hour later", () => {
    const close: DaySources = {
      oura: { values: { sleepDuration: 400, sleepStart: "2026-12-20T01:00:00.000Z", sleepEnd: "2026-12-20T08:00:00.000Z" }, at: 1 },
      "hc:com.sec.android.app.shealth": { values: { sleepDuration: 450, sleepStart: "2026-12-20T00:50:00.000Z", sleepEnd: "2026-12-20T08:40:00.000Z" }, at: 1 },
    }
    expect(phoneNightForPartialRing(close)).toBeNull()
  })

  it("ignores another night that does not overlap the ring's", () => {
    const apart: DaySources = {
      oura: { values: { sleepDuration: 60, sleepStart: "2026-12-20T12:00:00.000Z", sleepEnd: "2026-12-20T13:00:00.000Z" }, at: 1 },
      "hc:com.sec.android.app.shealth": { values: { sleepDuration: 420, sleepStart: "2026-12-20T22:00:00.000Z", sleepEnd: "2026-12-21T05:00:00.000Z" }, at: 1 },
    }
    expect(phoneNightForPartialRing(apart)).toBeNull()
  })

  it("keeps the ring when the phone stayed quiet long after a full night (28 Dec)", () => {
    const quiet: DaySources = {
      oura: { values: { sleepDuration: 412, sleepStart: "2026-12-27T19:54:21.000Z", sleepEnd: "2026-12-28T06:22:21.000Z", timeInBed: 628 }, at: 1 },
      phone: { values: { sleepDuration: 384, sleepStart: "2026-12-28T01:53:41.223Z", sleepEnd: "2026-12-28T08:17:41.223Z" }, at: 1 },
    }
    expect(phoneNightForPartialRing(quiet)).toBeNull()
  })

  it("falls back to the phone's own sleep estimate when no sleep app wrote the night", () => {
    const estimate: DaySources = {
      oura: ringPartial.oura,
      phone: { values: { sleepDuration: 258, sleepStart: "2026-12-31T02:05:41.223Z", sleepEnd: "2026-12-31T06:23:41.223Z" }, at: 1 },
    }
    expect(phoneNightForPartialRing(estimate)?.source).toBe("phone")
  })

  it("leaves a sleep source the user picked in Settings alone", () => {
    expect(withPhoneNightIfRingPartial({ sleepDuration: 143 }, ringPartial, "oura").sleepDuration).toBe(143)
  })
})
