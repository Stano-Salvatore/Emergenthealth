/** Pick the weekday whose average is highest. Ties keep the first such day. */
export function bestDowDay(
  rows: { day: string; val: number | null }[],
): string | null {
  const known = rows.filter((r): r is { day: string; val: number } => r.val != null)
  if (known.length === 0) return null
  return known.reduce((best, row) => (row.val > best.val ? row : best)).day
}

/** UTC weekday of a date-only HealthLog stamp (stored at UTC midnight). */
export function utcWeekday(date: Date): number {
  return date.getUTCDay()
}
