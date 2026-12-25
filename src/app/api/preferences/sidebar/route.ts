import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { getCycleSettings } from "@/lib/cycle-load"
import { isFeatureEnabled } from "@/lib/features"
import { isHomeOwner } from "@/lib/home-owner"
import { getStoredToken } from "@/lib/toggl"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ hidden: [], order: [] }, { status: 401 })
  const userId = session.user.id
  const rows = await prisma.$queryRaw<{ key: string; value: string }[]>`
    SELECT "key", "value" FROM "UserPreference"
    WHERE "userId" = ${userId} AND "key" IN ('sidebar_hidden', 'sidebar_order')
  `
  const get = (k: string) => rows.find(r => r.key === k)?.value
  const { visibility } = await getCycleSettings(userId).catch(() => ({ visibility: "off" as const }))

  const [lastfm, rescuetime, toggl, google] = await Promise.all([
    prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM "LastfmKey" WHERE "userId" = ${userId}
    `.then(r => Number(r[0]?.n ?? 0)).catch(() => 0),
    prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM "RescuetimeKey" WHERE "userId" = ${userId}
    `.then(r => Number(r[0]?.n ?? 0)).catch(() => 0),
    getStoredToken(userId).catch(() => null),
    prisma.account.findFirst({
      where: { userId, provider: "google" },
      select: { access_token: true },
    }).catch(() => null),
  ])

  // Apps the folder may list: connected integrations, feature-gated extras,
  // and the two first-party auxiliary pages that are always available.
  const apps = [
    lastfm > 0 ? "lastfm" : null,
    rescuetime > 0 ? "rescuetime" : null,
    toggl ? "toggl" : null,
    isFeatureEnabled("gmail") && google?.access_token ? "gmail" : null,
    isHomeOwner(session.user.email) ? "home" : null,
    "reading",
    "location",
  ].filter((k): k is string => !!k)

  return NextResponse.json({
    hidden: get("sidebar_hidden") ? JSON.parse(get("sidebar_hidden")!) : [],
    order:  get("sidebar_order")  ? JSON.parse(get("sidebar_order")!)  : [],
    // Opt-in pages the sidebar may show (lib/nav-items OPT_IN_ROUTES).
    optIn: visibility === "off" ? [] : ["cycle"],
    apps,
  })
}

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id
  const body = await req.json()

  if (Array.isArray(body.hidden)) {
    const v = JSON.stringify(body.hidden)
    await prisma.$executeRaw`
      INSERT INTO "UserPreference" ("userId","key","value") VALUES (${userId},'sidebar_hidden',${v})
      ON CONFLICT ("userId","key") DO UPDATE SET "value"=${v}
    `
  }
  if (Array.isArray(body.order)) {
    const v = JSON.stringify(body.order)
    await prisma.$executeRaw`
      INSERT INTO "UserPreference" ("userId","key","value") VALUES (${userId},'sidebar_order',${v})
      ON CONFLICT ("userId","key") DO UPDATE SET "value"=${v}
    `
  }
  return NextResponse.json({ ok: true })
}
