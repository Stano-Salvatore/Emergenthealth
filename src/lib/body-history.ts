// Body history, with weight filled from the merged series.
//
// The Body page used to read BodyMeasurement alone, and the Weight tab read
// HealthLog plus BodyMeasurement. A weigh-in typed on Body (47.0 kg) therefore
// showed on Body and left Weight saying "No weight data yet" whenever the
// Weight route's window or HealthLog column missed it — and a scale sync that
// only wrote HealthLog did the opposite. One history, both tables.

export interface BodyHistoryRow {
  id: string
  date: string
  weightKg: number | null
  waistCm: number | null
  hipsCm: number | null
  chestCm: number | null
  neckCm: number | null
  bodyFatPct: number | null
  musclePct: number | null
  bmi: number | null
  notes: string | null
  source: string | null
}

export function calcBmi(weightKg: number, heightCm: number): number {
  const h = heightCm / 100
  return Math.round((weightKg / (h * h)) * 10) / 10
}

/** True for a history row that exists only because a weigh-in landed in HealthLog. */
export function isWeightOnlyRow(id: string): boolean {
  return id.startsWith("weight:")
}

/**
 * Attach the merged weight series to BodyMeasurement rows.
 * Measurement fields stay; a missing weightKg takes the series value for that
 * day; a series day with no measurement becomes a weight-only row.
 */
export function mergeBodyHistory(
  measurements: BodyHistoryRow[],
  series: { date: string; kg: number }[],
  heightCm: number | null,
): BodyHistoryRow[] {
  const byDate = new Map<string, BodyHistoryRow>()
  for (const m of measurements) byDate.set(m.date, { ...m })

  for (const p of series) {
    if (!p || typeof p.kg !== "number" || !Number.isFinite(p.kg)) continue
    const row = byDate.get(p.date)
    if (row) {
      if (row.weightKg == null) row.weightKg = p.kg
    } else {
      byDate.set(p.date, {
        id: `weight:${p.date}`,
        date: p.date,
        weightKg: p.kg,
        waistCm: null,
        hipsCm: null,
        chestCm: null,
        neckCm: null,
        bodyFatPct: null,
        musclePct: null,
        bmi: null,
        notes: null,
        source: "weight",
      })
    }
  }

  const rows = [...byDate.values()]
  if (heightCm) {
    for (const row of rows) {
      if (row.weightKg != null && row.bmi == null) row.bmi = calcBmi(row.weightKg, heightCm)
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date))
}
