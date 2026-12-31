import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

// Emergy peeks over his brief in two copies: the body behind the card, and an
// arms-only copy in front so the arms lie on the card. The arms copy has to sit
// 14px lower than the body; level with it, his arms hang beside his cheeks
// instead of resting over the curved top edge (the approved E5 mockup).
describe("the peeking brief", () => {
  const src = readFileSync("src/components/dashboard/DailyBriefing.tsx", "utf8")
  const topOf = (layer: string) => {
    const at = src.indexOf(`layer="${layer}"`)
    expect(at, `no ${layer} copy of the peeking Emergy`).toBeGreaterThan(-1)
    const style = src.lastIndexOf("style={{", at)
    const m = /top: (-?\d+)/.exec(src.slice(style, at))
    return Number(m?.[1])
  }

  it("rests his arms on the card edge, 14px below the body copy", () => {
    expect(topOf("body")).toBe(-14)
    expect(topOf("arms")).toBe(0)
  })

  it("plays the pop-out once per app launch and skips it for reduced motion", () => {
    expect(src).toContain("sessionStorage.getItem(PEEK_INTRO_KEY)")
    expect(src).toContain("prefers-reduced-motion: reduce")
  })
})
