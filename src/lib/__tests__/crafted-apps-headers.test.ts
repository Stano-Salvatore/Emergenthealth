import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const strip = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")

describe("Crafted headers on Apps pages", () => {
  it("gives Last.fm, Reading, and Location the Crafted header and Lucide titles", () => {
    const lastfm = strip("src/app/dashboard/lastfm/page.tsx")
    const reading = strip("src/app/dashboard/reading/page.tsx")
    const location = strip("src/app/dashboard/location/page.tsx")
    expect(lastfm).toMatch(/<CraftedHeader\s*\/>/)
    expect(reading).toMatch(/<CraftedHeader\s*\/>/)
    expect(location).toMatch(/<CraftedHeader\s*\/>/)
    expect(lastfm).toMatch(/crafted-only flex items-center gap-2 text-\[21px\] font-semibold tracking-\[-0.025em\]/)
    expect(reading).toMatch(/crafted-only flex items-center gap-2 text-\[21px\] font-semibold tracking-\[-0.025em\]/)
    expect(location).toMatch(/crafted-only flex items-center gap-2 text-\[21px\] font-semibold tracking-\[-0.025em\]/)
    expect(lastfm).toMatch(/original-only text-2xl font-bold/)
    expect(reading).toMatch(/original-only text-2xl font-bold/)
    expect(location).toMatch(/original-only text-2xl font-bold/)
    expect(lastfm).toMatch(/log-ink/)
    expect(reading).toMatch(/log-ink/)
    expect(location).toMatch(/log-ink/)
  })

  it("hides the Emergy desktop shortcut hint below the small breakpoint", () => {
    const chat = strip("src/app/dashboard/chat/page.tsx")
    expect(chat).toMatch(/hidden sm:block/)
    expect(chat).toMatch(/Enter to send/)
    expect(chat).toMatch(/Listening… speak now/)
  })

  it("puts a Log weigh-in shortcut on the Body Weight card", () => {
    const body = strip("src/app/dashboard/body/page.tsx")
    expect(body).toMatch(/Log weigh-in/)
    expect(body).toMatch(/weightInputRef/)
    expect(body).toMatch(/scrollIntoView/)
    expect(body).toMatch(/id="weight-kg"/)
  })
})
