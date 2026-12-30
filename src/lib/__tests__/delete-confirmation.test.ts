import { describe, it, expect } from "vitest"
import { isAffirmative } from "@/lib/delete-confirmation"

describe("isAffirmative", () => {
  it("accepts a clear yes in English or Slovak", () => {
    for (const s of ["yes", "Yes, delete it", "ok go ahead", "áno", "áno, vymaž to", "sure"]) expect(isAffirmative(s), s).toBe(true)
  })
  it("rejects refusals and unrelated replies", () => {
    for (const s of ["no", "don't delete it", "nie", "not sure", "what did I eat yesterday?", "how did I sleep?"]) expect(isAffirmative(s), s).toBe(false)
  })
})
