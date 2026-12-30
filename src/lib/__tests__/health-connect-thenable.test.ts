import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest"
import { readFileSync } from "node:fs"

// Capacitor plugin proxies answer every property with a bridge call, `then`
// included. Returning one from an async function makes the runtime invoke
// HealthConnect.then(), which Android never answers, so every Health Connect
// call hung. A plain object mock cannot show that; this one behaves like the
// real proxy and the public functions are actually called.

const calls = vi.hoisted(() => ({ then: 0, asked: 0, granted: true }))

vi.mock("@/lib/native/shell", () => ({ isNativeShell: () => true }))
vi.mock("@kiwi-health/capacitor-health-connect", () => {
  const impl: Record<string, () => Promise<unknown>> = {
    checkAvailability: async () => ({ availability: "Available" }),
    checkHealthPermissions: async () => ({ hasAllPermissions: calls.granted }),
    requestHealthPermissions: async () => { calls.asked++; return { hasAllPermissions: true } },
    readRecords: async () => ({ records: [] }),
  }
  return {
    HealthConnect: new Proxy({}, {
      get(_t, prop) {
        if (prop === "$$typeof" || typeof prop === "symbol") return undefined
        if (prop === "then") return () => { calls.then++; return new Promise(() => {}) }
        return impl[prop] ?? (() => Promise.reject(new Error(`"HealthConnect.${prop}()" is not implemented on android`)))
      },
    }),
  }
})

import { checkAvailability, permissionsByType, readLast30Days, requestPermissions, syncToServer } from "@/lib/health-connect-service"

beforeAll(() => { vi.stubGlobal("window", {}) })
afterAll(() => { vi.unstubAllGlobals() })
beforeEach(() => { calls.then = 0; calls.asked = 0; calls.granted = true })

const settles = <T>(p: Promise<T>) => Promise.race([
  p, new Promise<never>((_, no) => setTimeout(() => no(new Error("hung: the plugin proxy was awaited")), 1000)),
])

describe("Health Connect calls settle with a thenable plugin proxy", () => {
  it("every entry point answers without touching then()", async () => {
    expect(await settles(checkAvailability())).toBe("Available")
    expect(await settles(requestPermissions())).toBe(true)
    expect((await settles(permissionsByType()))?.granted).toHaveLength(8) // an older APK: no extras
    expect((await settles(readLast30Days())).failedTypes).toEqual([])
    // An empty read is posted now, so days deleted in Health Connect get cleared.
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ synced: 0 }) }))
    vi.stubGlobal("fetch", fetchMock)
    expect((await settles(syncToServer())).synced).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body.coverage.from <= body.coverage.to).toBe(true)
    expect(calls.then).toBe(0)
  })

  it("asks for permissions only when some are missing", async () => {
    await requestPermissions()
    expect(calls.asked).toBe(0)
    calls.granted = false
    expect(await requestPermissions()).toBe(true)
    expect(calls.asked).toBe(1)
  })

  it("hands the plugin back inside a holder object", () => {
    const src = readFileSync("src/lib/health-connect-service.ts", "utf8")
    expect(src).toContain("Promise<{ plugin: Plugin } | null>")
    expect(src).not.toMatch(/Promise<Plugin/)
  })
})
