// The database end of weight: one series from two tables.
//
// Weight arrives two ways — the quick "log weight" box writes healthLog.weight,
// the Body page's measurement form writes BodyMeasurement.weightKg — and for
// a long time each screen read only the one it wrote. The trend and the goal
// read both, with the measurement row winning a day both have, because that
// one was typed with more care.

import { prisma } from "@/lib/prisma"
import { chosenWeightDays } from "@/lib/data-sources-store"
import { mergeWeightSeries, type WeightPoint } from "@/lib/weight-trend"

export async function loadWeightSeries(userId: string, days = 120): Promise<WeightPoint[]> {
  const since = new Date(Date.now() - days * 86_400_000)
  const [logs, measurements, chosen] = await Promise.all([
    prisma.healthLog.findMany({
      where: { userId, date: { gte: since }, weight: { not: null } },
      select: { date: true, weight: true },
    }).catch(() => [] as { date: Date; weight: number | null }[]),
    prisma.bodyMeasurement.findMany({
      where: { userId, date: { gte: since }, weightKg: { not: null } },
      select: { date: true, weightKg: true },
    }).catch(() => [] as { date: Date; weightKg: number | null }[]),
    chosenWeightDays(userId, since),
  ])
  const logged = logs.map(l => ({ date: l.date.toISOString().slice(0, 10), kg: l.weight! }))
  return mergeWeightSeries(
    logged,
    measurements.map(m => ({ date: m.date.toISOString().slice(0, 10), kg: m.weightKg! })),
    // A source the user chose in Data sources outranks both.
    logged.filter(p => chosen.has(p.date)),
  )
}

/** The most recent reading from either table, or null. */
export async function latestWeightKg(userId: string): Promise<number | null> {
  return (await latestWeighIn(userId))?.kg ?? null
}

/** The most recent reading from either table with the day it was taken, or null. */
export async function latestWeighIn(userId: string): Promise<WeightPoint | null> {
  const series = await loadWeightSeries(userId, 365)
  return series.length ? series[series.length - 1] : null
}
