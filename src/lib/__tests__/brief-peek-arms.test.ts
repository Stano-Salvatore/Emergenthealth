import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

// Emergy peeks over his brief in two aligned copies: the body behind the curved
// card edge, and an arms-only copy in front so his whole hands lie on the card.
describe("the peeking brief", () => {
  const src = readFileSync("src/components/dashboard/DailyBriefing.tsx", "utf8")
  const topOf = (layer: string) => {
    const at = src.indexOf(`layer="${layer}"`)
    expect(at, `no ${layer} copy of the peeking Emergy`).toBeGreaterThan(-1)
    const style = src.lastIndexOf("style={{", at)
    const m = /top: (-?\d+|\w+)/.exec(src.slice(style, at))
    return m?.[1]
  }

  it("keeps his arms aligned with his body", () => {
    expect(topOf("body")).toBe("PEEK_TOP")
    expect(topOf("arms")).toBe(topOf("body"))
  })

  it("shows the full arms without cutting them off at a straight edge", () => {
    const peek = src.slice(src.indexOf("function CraftedPeekBrief"))
    expect(peek).not.toMatch(/overflow-(?:hidden|clip)|clipPath|clip-path/)
    expect(peek).toContain('className={"pointer-events-none absolute left-1/2 top-0 z-[2] -translate-x-1/2"')
  })

  it("keeps his arms behind the card while he first rises", () => {
    expect(src).toMatch(/@keyframes eh-peek-arms\s*\{\s*0%, 14% \{ z-index: 0; \}/)
    expect(src).toContain('intro ? " eh-peek-arms" : ""')
  })

  it("plays the pop-out once per app launch and skips it for reduced motion", () => {
    expect(src).toContain("sessionStorage.getItem(PEEK_INTRO_KEY)")
    expect(src).toContain("prefers-reduced-motion: reduce")
  })
})
