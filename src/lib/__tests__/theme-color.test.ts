import { describe, it, expect } from "vitest"
import { cssColorToHex } from "@/lib/theme-color"

describe("cssColorToHex", () => {
  it("keeps a six-digit hex", () => {
    expect(cssColorToHex("#FAF3EA")).toBe("#FAF3EA")
  })

  it("expands a short hex", () => {
    expect(cssColorToHex("#abc")).toBe("#aabbcc")
  })

  it("reads rgb() from getComputedStyle", () => {
    expect(cssColorToHex("rgb(250, 243, 234)")).toBe("#faf3ea")
  })

  it("returns null for a value the status bar cannot use", () => {
    expect(cssColorToHex("")).toBeNull()
    expect(cssColorToHex("var(--background)")).toBeNull()
  })
})
