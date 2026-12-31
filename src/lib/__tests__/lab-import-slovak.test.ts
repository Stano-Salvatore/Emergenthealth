import { describe, it, expect } from "vitest"
import { canonicalMarker } from "@/lib/lab-markers"
import { convertLabValue, formatLabUnit, normalizeUnit } from "@/lib/lab-units"
import { normalizeReport, type ParsedLabReport } from "@/lib/lab-analyze"

describe("Central European / Slovak lab markers", () => {
  it("strips leading accreditation asterisks and maps CBC indices and differentials", () => {
    expect(canonicalMarker("*WBC")).toBe("White blood cells")
    expect(canonicalMarker("*RBC")).toBe("Red blood cells")
    expect(canonicalMarker("*HGB")).toBe("Hemoglobin")
    expect(canonicalMarker("*HCT")).toBe("Hematocrit")
    expect(canonicalMarker("*MCV")).toBe("MCV")
    expect(canonicalMarker("*MCH")).toBe("MCH")
    expect(canonicalMarker("*MCHC")).toBe("MCHC")
    expect(canonicalMarker("*PLT")).toBe("Platelets")
    expect(canonicalMarker("*RDW")).toBe("RDW")
    expect(canonicalMarker("*MPV")).toBe("MPV")

    // Absolute differential counts stay distinct from percentage differentials
    expect(canonicalMarker("*NEUabs")).toBe("Neutrophils (abs)")
    expect(canonicalMarker("*LYMabs")).toBe("Lymphocytes (abs)")
    expect(canonicalMarker("*MONOabs")).toBe("Monocytes (abs)")
    expect(canonicalMarker("*EOZabs")).toBe("Eosinophils (abs)")
    expect(canonicalMarker("*BASOabs")).toBe("Basophils (abs)")

    expect(canonicalMarker("*NEU")).toBe("Neutrophils (%)")
    expect(canonicalMarker("*LYM")).toBe("Lymphocytes (%)")
    expect(canonicalMarker("*MONO")).toBe("Monocytes (%)")
    expect(canonicalMarker("*EOZ")).toBe("Eosinophils (%)")
    expect(canonicalMarker("*BASO")).toBe("Basophils (%)")
  })

  it("maps Slovak serum biochemistry and urine chemistry/sediment codes", () => {
    expect(canonicalMarker("*S-GLU")).toBe("Glucose")
    expect(canonicalMarker("*S-KREA")).toBe("Creatinine")
    expect(canonicalMarker("eGF-CKD-EPI")).toBe("eGFR")
    expect(canonicalMarker("*S-GMT")).toBe("GGT")
    expect(canonicalMarker("*S-TAG")).toBe("Triglycerides")
    expect(canonicalMarker("*S-Fe")).toBe("Iron")
    expect(canonicalMarker("*S-fT4")).toBe("Free T4")
    expect(canonicalMarker("S-B12")).toBe("Vitamin B12")

    expect(canonicalMarker("U-pH")).toBe("pH (urine)")
    expect(canonicalMarker("U-Hustota")).toBe("Specific gravity (urine)")
    expect(canonicalMarker("US-Ery")).toBe("Red blood cells (urine)")
    expect(canonicalMarker("US-Leu")).toBe("White blood cells (urine)")
    expect(canonicalMarker("Valce hyal.")).toBe("Hyaline casts (urine)")
    expect(canonicalMarker("U-Biel")).toBe("Protein (urine)")
    expect(canonicalMarker("U-Ubg")).toBe("Urobilinogen (urine)")
    expect(canonicalMarker("Hlien.vlákna")).toBe("Mucus threads (urine)")
  })

  it("stays idempotent on all newly added canonical names", () => {
    const names = [
      "MCV", "MCH", "MCHC", "RDW", "MPV",
      "Neutrophils (abs)", "Lymphocytes (abs)", "Monocytes (abs)", "Eosinophils (abs)", "Basophils (abs)",
      "Neutrophils (%)", "Lymphocytes (%)", "Monocytes (%)", "Eosinophils (%)", "Basophils (%)",
      "pH (urine)", "Specific gravity (urine)", "Red blood cells (urine)", "White blood cells (urine)",
      "Hyaline casts (urine)", "Mucus threads (urine)",
    ]
    for (const n of names) {
      expect(canonicalMarker(n)).toBe(n)
    }
  })
})

describe("Slovak lab unit normalization and display formatting", () => {
  it("normalizes 10x9/l, 10x12/l, počet/ul, and L/L", () => {
    expect(normalizeUnit("10x9/l")).toBe("10^9/l")
    expect(normalizeUnit("10x12/l")).toBe("10^12/l")
    expect(normalizeUnit("počet/ul")).toBe("/ul")
    expect(convertLabValue(0.45, "L/L", "%", "Hematocrit")).toBeCloseTo(45)
    expect(convertLabValue(45, "%", "L/L", "Hematocrit")).toBeCloseTo(0.45)
  })

  it("formats raw OCR/lab units cleanly for display without breaking normalization", () => {
    const pairs: [string, string][] = [
      ["10x9/l", "×10⁹/L"],
      ["10x12/l", "×10¹²/L"],
      ["umol/l", "µmol/L"],
      ["ukat/l", "µkat/L"],
      ["mmol/l", "mmol/L"],
      ["g/l", "g/L"],
      ["fl", "fL"],
      ["ml/s", "mL/s"],
      ["kg/m3", "kg/m³"],
      ["počet/ul", "/µL"],
      ["l/l", "L/L"],
    ]
    for (const [raw, pretty] of pairs) {
      expect(formatLabUnit(raw)).toBe(pretty)
      expect(normalizeUnit(pretty)).toBe(normalizeUnit(raw))
    }
  })
})

describe("normalizeReport — Hematocrit ratio unit and qualitative urine rows", () => {
  const base = (over: Partial<ParsedLabReport>): ParsedLabReport => ({
    isLabReport: true,
    date: "2025-01-15",
    lab: "Synthetic Lab",
    results: [],
    qualitative: [],
    unreadable: [],
    note: null,
    ...over,
  })

  it("fills L/L when Hematocrit ratio has a blank unit, and strips leading asterisks", () => {
    const r = normalizeReport(base({
      results: [
        { marker: "*HCT", rawMarker: "", value: 0.46, unit: "", referenceMin: 0.4, referenceMax: 0.5, flag: null, qualifier: null, checks: [] },
        { marker: "*WBC", rawMarker: "", value: 6.2, unit: "10x9/l", referenceMin: 3.8, referenceMax: 10, flag: null, qualifier: null, checks: [] },
      ],
    }))
    expect(r.results[0].marker).toBe("Hematocrit")
    expect(r.results[0].rawMarker).toBe("HCT")
    expect(r.results[0].unit).toBe("L/L")
    expect(r.results[1].marker).toBe("White blood cells")
    expect(r.results[1].rawMarker).toBe("WBC")
  })

  it("normalizes qualitative urine rows into readable English labels while preserving raw values", () => {
    const r = normalizeReport(base({
      qualitative: [
        { marker: "U-Biel", rawMarker: "", value: "negat", rawValue: "" },
        { marker: "U-Ubg", rawMarker: "", value: "stopy", rawValue: "" },
        { marker: "Hlien.vlákna", rawMarker: "", value: "ojedinele", rawValue: "" },
      ],
    }))
    expect(r.qualitative).toEqual([
      { marker: "Protein (urine)", rawMarker: "U-Biel", value: "Negative", rawValue: "negat" },
      { marker: "Urobilinogen (urine)", rawMarker: "U-Ubg", value: "Traces", rawValue: "stopy" },
      { marker: "Mucus threads (urine)", rawMarker: "Hlien.vlákna", value: "Occasional", rawValue: "ojedinele" },
    ])
  })
})
