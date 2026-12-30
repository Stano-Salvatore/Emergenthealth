import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { chosenWeightDays, forgetWeight, resolveManualWeight } from "@/lib/data-sources-store"
import { NextResponse } from "next/server"
import { calcBmi, mergeBodyHistory, type BodyHistoryRow } from "@/lib/body-history"
import { loadWeightSeries } from "@/lib/weight-series"

async function getHeightCm(userId: string): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ value: string }[]>`
    SELECT "value" FROM "UserPreference" WHERE "userId" = ${userId} AND "key" = 'body_height_cm'
  `
  if (!rows.length) return null
  const v = parseFloat(rows[0].value)
  return isNaN(v) ? null : v
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const [measurements, heightCm, series] = await Promise.all([
    prisma.bodyMeasurement.findMany({
      where: { userId },
      orderBy: { date: "desc" },
    }),
    getHeightCm(userId),
    // Ten years covers every weigh-in the Body history might show, including
    // HealthLog rows the old Body query never saw.
    loadWeightSeries(userId, 3650),
  ])

  // Where the user chose another source for weight, that source's value shows.
  const chosen = await chosenWeightDays(userId, new Date(0))
  const chosenKg = new Map(series.filter(p => chosen.has(p.date)).map(p => [p.date, p.kg]))
  const rows: BodyHistoryRow[] = measurements.map(m => ({
    id: m.id,
    date: m.date.toISOString().split("T")[0],
    weightKg: chosenKg.get(m.date.toISOString().split("T")[0]) ?? m.weightKg,
    waistCm: m.waistCm,
    hipsCm: m.hipsCm,
    chestCm: m.chestCm,
    neckCm: m.neckCm,
    bodyFatPct: m.bodyFatPct,
    musclePct: m.musclePct,
    bmi: m.bmi,
    notes: m.notes,
    source: m.source,
  }))

  return NextResponse.json({
    measurements: mergeBodyHistory(rows, series, heightCm),
    heightCm,
    weightSeries: series.map(p => ({ date: p.date, weight: p.kg })),
  })
}

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const body = await req.json()
  const {
    date,
    weightKg,
    waistCm,
    hipsCm,
    chestCm,
    neckCm,
    bodyFatPct,
    musclePct,
    notes,
  } = body

  if (!date) return NextResponse.json({ error: "date required" }, { status: 400 })

  const dateObj = new Date(date + "T00:00:00.000Z")

  let bmi: number | undefined
  if (typeof weightKg === "number") {
    const heightCm = await getHeightCm(userId)
    if (heightCm) bmi = calcBmi(weightKg, heightCm)
  }

  const data = {
    ...(typeof weightKg === "number" && { weightKg }),
    ...(typeof waistCm === "number" && { waistCm }),
    ...(typeof hipsCm === "number" && { hipsCm }),
    ...(typeof chestCm === "number" && { chestCm }),
    ...(typeof neckCm === "number" && { neckCm }),
    ...(typeof bodyFatPct === "number" && { bodyFatPct }),
    ...(typeof musclePct === "number" && { musclePct }),
    ...(bmi !== undefined && { bmi }),
    ...(notes !== undefined && { notes }),
    source: "manual",
  }

  const measurement = await prisma.bodyMeasurement.upsert({
    where: { userId_date: { userId, date: dateObj } },
    create: { userId, date: dateObj, ...data },
    update: data,
  })

  // Keep HealthLog.weight in step so Metrics, the brief and any reader that
  // still looks at the daily log see the same number Body just saved.
  if (typeof weightKg === "number") {
    const weight = await resolveManualWeight(userId, dateObj, weightKg).catch(() => weightKg)
    await prisma.healthLog.upsert({
      where: { userId_date: { userId, date: dateObj } },
      create: { userId, date: dateObj, weight },
      update: { weight },
    }).catch(() => null)
  }

  return NextResponse.json({
    ...measurement,
    date: measurement.date.toISOString().split("T")[0],
    createdAt: measurement.createdAt.toISOString(),
  })
}

export async function DELETE(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const { id } = await req.json()
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })

  const row = await prisma.bodyMeasurement.findFirst({
    where: { id, userId },
    select: { date: true, weightKg: true },
  })
  await prisma.bodyMeasurement.deleteMany({ where: { id, userId } })
  // The history is merged, so a leftover HealthLog weight would put the
  // deleted weigh-in straight back on the next load.
  if (row?.weightKg != null) {
    await forgetWeight(userId, row.date)
    await prisma.healthLog.updateMany({
      where: { userId, date: row.date },
      data: { weight: null },
    }).catch(() => null)
  }
  return NextResponse.json({ ok: true })
}
