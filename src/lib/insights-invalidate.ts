// Server-only helper to mark that health or lifestyle data changed,
// invalidating cached correlation runs so the next read recomputes.

import { prisma } from "@/lib/prisma"
import { HEALTH_CHANGE_KEY, parseHealthChange } from "@/lib/insights-cache"

/**
 * Record that a user's health data, manual logs, or data-source choices
 * changed. Non-fatal on error so logging never fails because of cache upkeep.
 */
export async function markHealthDataChanged(userId: string, bulk = false): Promise<void> {
  try {
    const where = { userId_key: { userId, key: HEALTH_CHANGE_KEY } }
    const prev = parseHealthChange((await prisma.userPreference.findUnique({ where }))?.value)
    const at = Date.now()
    const value = JSON.stringify({ at, bulkAt: bulk ? at : prev?.bulkAt ?? 0 })
    await prisma.userPreference.upsert({
      where,
      create: { userId, key: HEALTH_CHANGE_KEY, value },
      update: { value },
    })
  } catch {
    // Non-fatal: cache will still refresh on its normal schedule.
  }
}
