import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

// Capacitor plugin proxies answer every property with a bridge call, `then`
// included. Returning one from an async function makes the runtime invoke
// HealthConnect.then(), which Android logs as unimplemented — 66 times in
// the developer crash log. device-calendar already hands the plugin back
// inside a holder; Health Connect has to do the same.

describe("Health Connect never returns its plugin bare from an async function", () => {
  const src = readFileSync("src/lib/health-connect-service.ts", "utf8")

  it("hands the plugin back inside a holder object", () => {
    expect(src).toContain("Promise<{ plugin: Plugin } | null>")
    expect(src).toMatch(/\{ plugin \}/)
  })

  it("never returns the plugin proxy itself", () => {
    expect(src).not.toMatch(/return \(mod as any\)\.HealthConnect/)
    expect(src).not.toMatch(/const hc = await getPlugin\(\)/)
  })
})
