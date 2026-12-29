import { describe, it, expect } from "vitest"
import { describeDeviation } from "@/lib/anomalies"
import { rewordEmergyMessage } from "@/lib/emergy-reword"

describe("describeDeviation", () => {
  it("leads with the measured sleep and names the gap as a gap", () => {
    expect(describeDeviation({ metric: "sleepDuration", label: "Sleep duration", unit: "h", value: 3, baseline: 6.9, direction: "below" }))
      .toBe("You slept 3h, about 3.9h less than your usual 6.9h")
  })
  it("handles a long night", () => {
    expect(describeDeviation({ metric: "sleepDuration", label: "Sleep duration", unit: "h", value: 9.1, baseline: 6.9, direction: "above" }))
      .toBe("You slept 9.1h, about 2.2h more than your usual 6.9h")
  })
  it("handles other metrics in both directions", () => {
    expect(describeDeviation({ metric: "restingHR", label: "Resting heart rate", unit: "bpm", value: 62, baseline: 54, direction: "above" }))
      .toBe("Resting heart rate was 62bpm, about 8bpm higher than your usual 54bpm")
    expect(describeDeviation({ metric: "steps", label: "Steps", unit: "", value: 2100, baseline: 5250, direction: "below" }))
      .toBe("Steps were 2100, about 3150 fewer than your usual 5250")
  })
  it("describes a drift with the latest value labelled", () => {
    expect(describeDeviation({ metric: "hrv", label: "HRV", unit: "ms", value: 40, baseline: 60, direction: "below", runDays: 3 }))
      .toBe("HRV has stayed below your usual 60ms for 3 days, most recently at 40ms")
  })
})

describe("rewordEmergyMessage", () => {
  it("calms the old water shouts and keeps the Log link", () => {
    expect(rewordEmergyMessage("assistant", "WATER. NOW. 0ml IS NOT ENOUGH AND YOUR PLANT IS DYING 🌵 [Log](/dashboard/intake)"))
      .toBe("No water logged yet today. A glass now would help. [Log](/dashboard/intake)")
    expect(rewordEmergyMessage("assistant", "250ml TODAY. IT IS 15:00. I AM BEGGING YOU 💧💧💧"))
      .toBe("Only 250ml logged so far today. A glass now would help.")
  })
  it("rewrites the old sleep deviation sentence", () => {
    expect(rewordEmergyMessage("assistant", "Sleep duration is 3.9h below your usual 6.9h (3h) (night to Tue 29 Dec). Did something happen yesterday — late night, a drink, stress, feeling off?"))
      .toBe("You slept 3h, about 3.9h less than your usual 6.9h (night to Tue 29 Dec). Did something happen yesterday — late night, a drink, stress, feeling off?")
  })
  it("leaves other messages and user messages alone", () => {
    const ai = "Short night (3.8h) and readiness at 30 today — an earlier night would repay some of that."
    expect(rewordEmergyMessage("assistant", ai)).toBe(ai)
    const user = "WATER. NOW. 0ml IS NOT ENOUGH AND YOUR PLANT IS DYING 🌵"
    expect(rewordEmergyMessage("user", user)).toBe(user)
  })
})
