import { describe, it, expect } from "vitest"
import { formatEuroDate, parseEuroDate } from "@/components/ui/EuroDateInput"

describe("EuroDateInput formatting", () => {
  it("formats ISO dates in European DD/MM/YYYY format", () => {
    expect(formatEuroDate("2026-12-31")).toBe("31/12/2026")
    expect(formatEuroDate("2026-01-05")).toBe("05/01/2026")
  })

  it("parses European DD/MM/YYYY back to ISO and rejects impossible dates", () => {
    expect(parseEuroDate("31/12/2026")).toBe("2026-12-31")
    expect(parseEuroDate("5.1.2026")).toBe("2026-01-05")
    expect(parseEuroDate("31/02/2026")).toBeNull()
    expect(parseEuroDate("not-a-date")).toBeNull()
  })
})
