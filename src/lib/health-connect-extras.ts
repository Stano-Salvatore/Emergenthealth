import { prisma } from "@/lib/prisma"
import { recordDrink, forgetDrinkCaffeine } from "@/lib/intake-write"

// Records Health Connect keeps one by one: blood pressure, body fat, drinks,
// meals and blood glucose, plus the daily floors and body temperature that
// have no column of their own and live as custom metrics.

export const HC_NOTE = "From Health Connect"
const FLOORS = "Floors climbed"
const BODY_TEMP = "Body temperature"

type Extras = {
  bloodPressure?: { id: string; time: string; systolic: number; diastolic: number }[]
  bodyFat?: { id: string; time: string; day: string; pct: number }[]
  hydration?: { id: string; time: string; ml: number }[]
  nutrition?: { id: string; time: string; name: string; mealType: string; kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }[]
  glucose?: { id: string; time: string; day: string; mmol: number }[]
  read?: string[]
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const when = (v: unknown): Date | null => { if (typeof v !== "string") return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d }
const dayOf = (v: unknown): Date | null => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00.000Z") : null
const key = (userId: string, kind: string, id: string) => ("hc_" + kind + "_" + userId + "_" + id).slice(0, 190)
const list = <T,>(v: unknown): T[] => Array.isArray(v) ? v.slice(0, 2000) as T[] : []

async function customDaily(userId: string, name: string, unit: string, rows: { date: Date; value: number }[], from: Date, to: Date, replace: boolean) {
  if (rows.length === 0 && !replace) return
  let metric = await prisma.customMetric.findFirst({ where: { userId, name } })
  if (!metric && rows.length > 0) metric = await prisma.customMetric.create({ data: { id: key(userId, "metric", name.replace(/\W/g, "")), userId, name, unit, emoji: "" } })
  if (!metric) return
  const keep = new Set<number>()
  for (const r of rows) {
    keep.add(r.date.getTime())
    await prisma.customMetricLog.upsert({
      where: { metricId_date: { metricId: metric.id, date: r.date } },
      create: { id: key(userId, "log", metric.id + r.date.toISOString().slice(0, 10)), userId, metricId: metric.id, date: r.date, value: r.value, note: HC_NOTE },
      update: { value: r.value },
    })
  }
  if (replace) {
    const old = await prisma.customMetricLog.findMany({ where: { metricId: metric.id, note: HC_NOTE, date: { gte: from, lte: to } }, select: { id: true, date: true } })
    const gone = old.filter(o => !keep.has(o.date.getTime())).map(o => o.id)
    if (gone.length) await prisma.customMetricLog.deleteMany({ where: { id: { in: gone } } })
  }
}

export async function importHcExtras(
  userId: string,
  extrasRaw: unknown,
  days: { date: string; floors?: unknown; bodyTemp?: unknown }[],
  coverage: { from: string; to: string; failed: Set<string> } | null,
) {
  const extras = (extrasRaw && typeof extrasRaw === "object" ? extrasRaw : null) as Extras | null
  if (!extras) return
  const read = new Set(Array.isArray(extras.read) ? extras.read : [])
  const from = coverage ? new Date(coverage.from + "T00:00:00.000Z") : null
  const to = coverage ? new Date(coverage.to + "T23:59:59.999Z") : null
  // Times are local; allow a day of slack on either side of the covered days.
  const fromT = from ? new Date(from.getTime() - 86_400_000) : null
  const toT = to ? new Date(to.getTime() + 86_400_000) : null
  const canClear = (t: string) => !!coverage && read.has(t) && !coverage.failed.has(t)

  if (read.has("BloodPressure")) {
    const ids: string[] = []
    for (const r of list<NonNullable<Extras["bloodPressure"]>[number]>(extras.bloodPressure)) {
      const t = when(r?.time)
      if (!t || !finite(r.systolic) || !finite(r.diastolic) || r.systolic < 50 || r.systolic > 260 || r.diastolic < 30 || r.diastolic > 200) continue
      const id = key(userId, "bp", String(r.id))
      ids.push(id)
      await prisma.bloodPressureLog.upsert({
        where: { id },
        create: { id, userId, systolic: Math.round(r.systolic), diastolic: Math.round(r.diastolic), loggedAt: t, notes: HC_NOTE },
        update: { systolic: Math.round(r.systolic), diastolic: Math.round(r.diastolic), loggedAt: t },
      })
    }
    if (canClear("BloodPressure") && fromT && toT) {
      await prisma.bloodPressureLog.deleteMany({ where: { userId, notes: HC_NOTE, loggedAt: { gte: fromT, lte: toT }, id: { notIn: ids } } })
    }
  }

  if (read.has("Hydration")) {
    const ids: string[] = []
    for (const r of list<NonNullable<Extras["hydration"]>[number]>(extras.hydration)) {
      const t = when(r?.time)
      if (!t || !finite(r.ml) || r.ml <= 0 || r.ml > 10_000) continue
      const id = key(userId, "water", String(r.id))
      ids.push(id)
      const existing = await prisma.intakeLog.findUnique({ where: { id } })
      if (existing) await prisma.intakeLog.update({ where: { id }, data: { amountMl: Math.round(r.ml), loggedAt: t } })
      else await recordDrink({ id, userId, type: "water", amountMl: Math.round(r.ml), note: HC_NOTE, at: t })
    }
    if (canClear("Hydration") && fromT && toT) {
      const gone = await prisma.intakeLog.findMany({ where: { userId, note: HC_NOTE, loggedAt: { gte: fromT, lte: toT }, id: { notIn: ids } }, select: { id: true } })
      if (gone.length) {
        await prisma.intakeLog.deleteMany({ where: { id: { in: gone.map(g => g.id) } } })
        for (const g of gone) await forgetDrinkCaffeine(userId, { intakeId: g.id })
      }
    }
  }

  if (read.has("Nutrition")) {
    const ids: string[] = []
    for (const r of list<NonNullable<Extras["nutrition"]>[number]>(extras.nutrition)) {
      const t = when(r?.time)
      if (!t) continue
      const id = key(userId, "meal", String(r.id))
      ids.push(id)
      const data = {
        name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 120) : "Meal",
        mealType: ["breakfast", "lunch", "dinner", "snack"].includes(r.mealType) ? r.mealType : "other",
        calories: finite(r.kcal) && r.kcal >= 0 && r.kcal < 20_000 ? Math.round(r.kcal) : 0,
        proteinG: finite(r.proteinG) ? r.proteinG : null,
        carbsG: finite(r.carbsG) ? r.carbsG : null,
        fatG: finite(r.fatG) ? r.fatG : null,
        loggedAt: t,
      }
      await prisma.foodLog.upsert({ where: { id }, create: { id, userId, ...data, note: HC_NOTE }, update: data })
    }
    if (canClear("Nutrition") && fromT && toT) {
      await prisma.foodLog.deleteMany({ where: { userId, note: HC_NOTE, loggedAt: { gte: fromT, lte: toT }, id: { notIn: ids } } })
    }
  }

  if (read.has("BloodGlucose")) {
    const keep: string[] = []
    for (const r of list<NonNullable<Extras["glucose"]>[number]>(extras.glucose)) {
      const d = dayOf(r?.day)
      if (!d || !finite(r.mmol) || r.mmol < 1 || r.mmol > 40) continue
      const note = HC_NOTE + " " + String(r.id)
      keep.push(note)
      const existing = await prisma.labResult.findFirst({ where: { userId, marker: "Glucose", notes: note } })
      if (existing) await prisma.labResult.update({ where: { id: existing.id }, data: { value: r.mmol, date: d } })
      else await prisma.labResult.create({ data: { userId, marker: "Glucose", value: r.mmol, unit: "mmol/L", date: d, notes: note } })
    }
    if (canClear("BloodGlucose") && from && to) {
      await prisma.labResult.deleteMany({ where: { userId, marker: "Glucose", notes: { startsWith: HC_NOTE }, date: { gte: from, lte: to }, NOT: { notes: { in: keep } } } })
    }
  }

  if (read.has("BodyFat")) {
    const keepDays = new Set<string>()
    // Latest reading of each day.
    const byDay = new Map<string, { day: string; pct: number; t: number }>()
    for (const r of list<NonNullable<Extras["bodyFat"]>[number]>(extras.bodyFat)) {
      const t = when(r?.time)
      if (!t || !dayOf(r.day) || !finite(r.pct) || r.pct <= 0 || r.pct > 80) continue
      const prev = byDay.get(r.day)
      if (!prev || prev.t < t.getTime()) byDay.set(r.day, { day: r.day, pct: r.pct, t: t.getTime() })
    }
    for (const r of byDay.values()) {
      const date = dayOf(r.day)!
      keepDays.add(r.day)
      const existing = await prisma.bodyMeasurement.findUnique({ where: { userId_date: { userId, date } } })
      if (!existing) await prisma.bodyMeasurement.create({ data: { userId, date, bodyFatPct: r.pct, source: "health_connect" } })
      // A body fat typed by hand stays.
      else if (existing.bodyFatPct == null || existing.source === "health_connect") await prisma.bodyMeasurement.update({ where: { id: existing.id }, data: { bodyFatPct: r.pct } })
    }
    if (canClear("BodyFat") && from && to) {
      const rows = await prisma.bodyMeasurement.findMany({ where: { userId, source: "health_connect", bodyFatPct: { not: null }, date: { gte: from, lte: to } } })
      for (const m of rows) {
        if (keepDays.has(m.date.toISOString().slice(0, 10))) continue
        if (m.weightKg == null && m.waistCm == null && m.hipsCm == null && m.chestCm == null && m.neckCm == null) await prisma.bodyMeasurement.delete({ where: { id: m.id } })
        else await prisma.bodyMeasurement.update({ where: { id: m.id }, data: { bodyFatPct: null } })
      }
    }
  }

  if (from && to) {
    const floors = days.filter(d => finite(d.floors) && d.floors >= 0 && dayOf(d.date)).map(d => ({ date: dayOf(d.date)!, value: d.floors as number }))
    const temps = days.filter(d => finite(d.bodyTemp) && d.bodyTemp > 30 && d.bodyTemp < 45 && dayOf(d.date)).map(d => ({ date: dayOf(d.date)!, value: d.bodyTemp as number }))
    if (read.has("FloorsClimbed")) await customDaily(userId, FLOORS, "floors", floors, from, to, canClear("FloorsClimbed"))
    if (read.has("BodyTemperature")) await customDaily(userId, BODY_TEMP, "°C", temps, from, to, canClear("BodyTemperature"))
  }
}
