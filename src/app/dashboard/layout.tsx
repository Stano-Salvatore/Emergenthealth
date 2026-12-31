import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { DashboardShell } from "@/components/layout/DashboardShell"
import { EmergyPanel } from "@/components/emergy/EmergyPanel"
import { AutoSync } from "@/components/layout/AutoSync"
import { HealthConnectAutoSync } from "@/components/HealthConnectAutoSync"
import { DeviceCalendarAutoSync } from "@/components/DeviceCalendarAutoSync"
import { NativeBridge } from "@/components/NativeBridge"
import { NotificationsHealthBanner } from "@/components/NotificationsHealthBanner"
import { FeedbackButton } from "@/components/dashboard/FeedbackButton"
import { TimezoneSync } from "@/components/TimezoneSync"
import { WidgetAutoActivate } from "@/components/WidgetAutoActivate"
import { MorningBriefPopup } from "@/components/dashboard/MorningBriefPopup"
import { UpdateAvailableBanner } from "@/components/UpdateAvailableBanner"
import { ClientErrorReporter } from "@/components/layout/ClientErrorReporter"
import { needsOnboarding } from "@/lib/onboarding"
import { prisma } from "@/lib/prisma"

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user) redirect("/signin")

  if (await needsOnboarding(session.user.id)) redirect("/onboarding")

  const uid = session.user.id
  const [account, ouraConn, stravaConn, lastfmConn, rescuetimeConn] = uid
    ? await Promise.all([
        prisma.user.findUnique({ where: { id: uid }, select: { createdAt: true } }).catch(() => null),
        prisma.ouraToken.findUnique({ where: { userId: uid }, select: { userId: true } }).catch(() => null),
        prisma.stravaToken.findUnique({ where: { userId: uid }, select: { userId: true } }).catch(() => null),
        prisma.lastfmKey.findUnique({ where: { userId: uid }, select: { userId: true } }).catch(() => null),
        prisma.rescuetimeKey.findUnique({ where: { userId: uid }, select: { userId: true } }).catch(() => null),
      ])
    : [null, null, null, null, null]
  const connected = {
    oura: !!ouraConn,
    strava: !!stravaConn,
    lastfm: !!lastfmConn,
    rescuetime: !!rescuetimeConn,
  }

  return (
    <>
      <DashboardShell>{children}</DashboardShell>
      <MorningBriefPopup
        name={session.user.name?.split(" ")[0] ?? "there"}
        accountCreatedAt={account?.createdAt.toISOString() ?? null}
      />
      <EmergyPanel />
      <TimezoneSync />
      <AutoSync connected={connected} />
      <HealthConnectAutoSync />
      <DeviceCalendarAutoSync />
      <NativeBridge />
      <WidgetAutoActivate />
      <NotificationsHealthBanner />
      <UpdateAvailableBanner />
      {/* What the page itself throws on a phone, reported to the feedback
          inbox — the only trace a blank WebView leaves. */}
      <ClientErrorReporter />
      {/* The whole compose → /api/feedback → owner-notification pipeline
          existed but nothing rendered this button, so the only way to send
          feedback was the mailto link in Settings. */}
      <FeedbackButton />
    </>
  )
}
