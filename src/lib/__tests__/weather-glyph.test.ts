import { describe, it, expect } from "vitest"
import { weatherGlyph, weatherLabel, plainOutfit } from "@/lib/weather-codes"

describe("weatherGlyph follows the same WMO bands as the label", () => {
  it("maps clear, cloud, rain, snow and storm to distinct stroke icons", () => {
    expect(weatherGlyph(0)).toBe("sun")
    expect(weatherGlyph(2)).toBe("cloud-sun")
    expect(weatherGlyph(3)).toBe("cloud")
    expect(weatherGlyph(45)).toBe("cloud-fog")
    expect(weatherGlyph(53)).toBe("cloud-drizzle")
    expect(weatherGlyph(63)).toBe("cloud-rain")
    expect(weatherGlyph(73)).toBe("cloud-snow")
    expect(weatherGlyph(95)).toBe("cloud-lightning")
    expect(weatherLabel(63)).toBe("Rainy")
  })
})

describe("plainOutfit", () => {
  it("drops the emoji the outfit line still carries for Original", () => {
    expect(plainOutfit("🧥 Light jacket or hoodie · ☂️ Bring an umbrella"))
      .toBe("Light jacket or hoodie · Bring an umbrella")
  })
})
