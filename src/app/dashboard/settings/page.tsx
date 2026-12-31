import type { Metadata } from "next"
export const metadata: Metadata = { title: "Settings" }

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { Card, CardContent } from "@/components/ui/card"
import { FitKeyManager } from "@/components/settings/FitKeyManager"
import { OuraManager } from "@/components/settings/OuraManager"
import { DataSourcesCard } from "@/components/settings/DataSourcesCard"
import { HealthConnectManager } from "@/components/settings/HealthConnectManager"
import { DeviceCalendarManager } from "@/components/settings/DeviceCalendarManager"
import { DeviceCalendarColors } from "@/components/settings/DeviceCalendarColors"
import { NotificationNudges } from "@/components/settings/NotificationNudges"
import { MorningBriefToggle } from "@/components/settings/MorningBriefToggle"
import { SamsungHealthImporter } from "@/components/settings/SamsungHealthImporter"
import { TimelineImport } from "@/components/location/TimelineImport"
import { SeedDemoButton } from "@/components/settings/SeedDemoButton"
import { GoalsEditor } from "@/components/settings/GoalsEditor"
import { EmergyMemory } from "@/components/settings/EmergyMemory"
import { VoiceSettings } from "@/components/settings/VoiceSettings"
import { ThemeSwitcher } from "@/components/ui/ThemeSwitcher"
import { ZoomControl } from "@/components/settings/ZoomControl"
import { LayoutModeControl } from "@/components/settings/LayoutModeControl"
import { ExportButton } from "@/components/settings/ExportButton"
import { DigestButton } from "@/components/settings/DigestButton"
import { StatusOverview } from "@/components/settings/StatusOverview"
import { PermissionSetup } from "@/components/settings/PermissionSetup"
import { TelegramCard } from "@/components/settings/TelegramCard"
import { BubbleCard } from "@/components/settings/BubbleCard"
import { ChatBubblesCard } from "@/components/settings/ChatBubblesCard"
import { WakeWordCard } from "@/components/settings/WakeWordCard"
import { MotionCard } from "@/components/settings/MotionCard"
import { PhoneSensorsCard } from "@/components/settings/PhoneSensorsCard"
import { DigestPreferences } from "@/components/settings/DigestPreferences"
import { WeeklyReviewSchedule } from "@/components/settings/WeeklyReviewSchedule"
import { StravaManager } from "@/components/settings/StravaManager"
import { AppleHealthManager } from "@/components/settings/AppleHealthManager"
import { readyShortcutUrl } from "@/lib/apple-shortcut"
import { stravaOffered } from "@/lib/strava-access"
import { GitHubManager } from "@/components/settings/GitHubManager"
import { RescuetimeManager } from "@/components/settings/RescuetimeManager"
import { LastfmManager } from "@/components/settings/LastfmManager"
import { FeedbackInbox } from "@/components/settings/FeedbackInbox"
import { DeleteAccount } from "@/components/settings/DeleteAccount"
import { PushNotifications } from "@/components/settings/PushNotifications"
import { WidgetSetupCapacitor } from "@/components/settings/WidgetSetupCapacitor"
import { BackgroundLocationCard } from "@/components/settings/BackgroundLocationCard"
import { TimezoneDetector } from "@/components/settings/TimezoneDetector"
import { WeatherLocation } from "@/components/settings/WeatherLocation"
import { PasskeyManager } from "@/components/settings/PasskeyManager"
import { ManageBillingButton } from "@/components/settings/ManageBillingButton"
import { HelpCard } from "@/components/settings/HelpCard"
import { AppUpdateCard } from "@/components/settings/AppUpdateCard"
import { InviteCard } from "@/components/settings/InviteCard"
import { SettingsSection } from "@/components/settings/SettingsSection"
import { IosInstallLink } from "@/components/install/IosInstallLink"
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { CraftedSettingsLinks } from "@/components/crafted/CraftedSettingsLinks"
import { SignOutCard } from "@/components/settings/SignOutCard"
import { SessionsCard } from "@/components/settings/SessionsCard"
import { SecretUrl } from "@/components/settings/SecretUrl"
import { MoreConnections } from "@/components/settings/MoreConnections"
import { APP_VERSION } from "@/lib/version"
import { getUserPlan } from "@/lib/plan"
import { isStripeConfigured } from "@/lib/stripe"
import { isOwnerEmail } from "@/lib/daily-cap"
import Link from "next/link"
import { headers } from "next/headers"
import { isFeatureEnabled } from "@/lib/features"

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    oura_connected?: string
    oura_error?: string
    strava_connected?: string
    strava_error?: string
    upgraded?: string
  }>
}) {
  const session = await auth()
  if (!session?.user?.id) return null
  const userId = session.user.id
  const params = await searchParams
  const ouraConnected = params.oura_connected === "1"
  const ouraError = params.oura_error
  const stravaConnected = params.strava_connected === "1"
  const stravaError = params.strava_error
  const upgraded = params.upgraded === "1"

  const isOwner = isOwnerEmail(session.user.email)

  // Tables may not exist yet if migration hasn't run — fail gracefully
  let ouraToken = null
  let keys: { id: string; name: string; token: string; createdAt: Date }[] = []
  let dbMissing = false
  try {
    const ouraPromise = prisma.ouraToken.findUnique({ where: { userId }, select: { updatedAt: true, scope: true } })
    const keysPromise = isOwner
      ? prisma.mcpApiKey.findMany({
          where: { userId },
          select: { id: true, name: true, token: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([] as { id: string; name: string; token: string; createdAt: Date }[])
    ;[ouraToken, keys] = await Promise.all([ouraPromise, keysPromise])
  } catch {
    dbMissing = true
  }

  // Strava token check — table may not exist yet
  const stravaTokenRows = await prisma.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "StravaToken" WHERE "userId" = ${userId} LIMIT 1
  `.catch(() => [] as { userId: string }[])
  const isStravaConnected = stravaTokenRows.length > 0
  const offerStrava = await stravaOffered(userId)

  // GitHub profile check — table may not exist yet
  const githubRows = await prisma.$queryRaw<{ username: string }[]>`
    SELECT "username" FROM "GitHubProfile" WHERE "userId" = ${userId} LIMIT 1
  `.catch(() => [] as { username: string }[])
  const githubUsername = githubRows[0]?.username ?? null

  const rescuetimeRows = await prisma.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "RescuetimeKey" WHERE "userId" = ${userId} LIMIT 1
  `.catch(() => [] as { userId: string }[])
  const hasRescuetimeKey = rescuetimeRows.length > 0

  const isOuraConnected = !!ouraToken
  const ouraOauthReady = !!(process.env.OURA_CLIENT_ID && process.env.OURA_CLIENT_SECRET)
  const showOura = isOuraConnected || ouraOauthReady || isOwner
  const telegramReady = !!process.env.TELEGRAM_BOT_TOKEN

  // Health Connect last sync
  const hcSyncRows = await prisma.userPreference.findUnique({
    where: { userId_key: { userId, key: "health_connect_last_sync" } },
    select: { value: true },
  }).catch(() => null)
  const hcLastSync = hcSyncRows?.value ?? null

  // Device calendar (Samsung / local) last sync
  const deviceCalSyncRows = await prisma.userPreference.findUnique({
    where: { userId_key: { userId, key: "device_calendar_last_sync" } },
    select: { value: true },
  }).catch(() => null)
  const deviceCalLastSync = deviceCalSyncRows?.value ?? null
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? process.env.AUTH_URL ?? ""
  const plan = await getUserPlan(userId)
  // Google Play billing policy: no external purchase links inside the Android app
  const ua = (await headers()).get("user-agent") ?? ""
  const isCapacitorApp = ua.includes("Emergenthealth-Capacitor")
  const stripeReady = isStripeConfigured() && !isCapacitorApp

  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
  }).catch(() => null)
  const isTrialing = sub?.status === "trialing"
  const trialDaysLeft = isTrialing && sub.currentPeriodEnd
    ? Math.max(0, Math.ceil((sub.currentPeriodEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null

  const keyRows = keys.map((k) => ({
    id: k.id,
    name: k.name,
    tokenPreview: `${k.token.slice(0, 8)}...${k.token.slice(-4)}`,
    createdAt: k.createdAt.toISOString(),
  }))

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <CraftedHeader eyebrow="Account, devices and preferences" title="Settings" />
      <div className="original-only">
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Your account, devices and preferences</p>
      </div>

      {/* Anything Android still has to grant, gathered rather than scattered
          across the cards that happen to need each one. Renders nothing on the
          web, and nothing on a phone with everything already granted. */}
      <PermissionSetup />

      {/* Everything connected and whether it is working — the quick look,
          before the sections. */}
      <StatusOverview userId={userId} isOwner={isOwner} />

      {/* ── Alerts (connection results & warnings) ── */}
      {upgraded && (
        <Card className="border-status-on/30 bg-status-on/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Welcome to Pro</p>
            <p className="text-xs text-muted-foreground mt-0.5">Your subscription is active. All Pro features are now unlocked.</p>
          </CardContent>
        </Card>
      )}

      {dbMissing && (
        <Card className="border-status-watch/30 bg-status-watch/5">
          <CardContent className="pt-4 pb-3 space-y-1">
            <p className="text-sm font-medium text-status-watch">Some settings are unavailable</p>
            <p className="text-xs text-muted-foreground">
              {isOwner
                ? "The MCP tables haven't been created yet — run the migration below, then reload this page."
                : "We're finishing a maintenance update. Everything else works normally; please check back shortly."}
            </p>
          </CardContent>
        </Card>
      )}

      {ouraConnected && (
        <Card className="border-status-on/30 bg-status-on/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Oura Ring connected</p>
            <p className="text-xs text-muted-foreground mt-0.5">Your health data is ready to sync.</p>
          </CardContent>
        </Card>
      )}

      {ouraError && (
        <Card className="border-status-off/30 bg-status-off/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-off">Oura Ring connection failed</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {ouraError === "invalid_grant"
                ? "The authorisation code expired or was already used. Please try connecting again."
                : ouraError === "db_error"
                  ? "The connection went through, but we couldn't save it. Please try again in a moment."
                  : ouraError === "session_mismatch"
                    ? "That connection was started from a different Emergenthealth account than the one signed in here, so nothing was saved. Start it again from this account."
                    : "Something went wrong connecting Oura. Please try again."}
            </p>
          </CardContent>
        </Card>
      )}

      {stravaConnected && (
        <Card className="border-status-on/30 bg-status-on/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Strava connected</p>
            <p className="text-xs text-muted-foreground mt-0.5">Use Sync now to pull your recent activities.</p>
          </CardContent>
        </Card>
      )}

      {stravaError && (
        <Card className="border-status-off/30 bg-status-off/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-off">{stravaError === "closed" ? "Strava isn't open yet" : "Strava connection failed"}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {stravaError === "closed"
                ? "Strava isn't open to new accounts yet — it limits how many people a new app can connect until it approves more. Workouts can still be logged by hand on the Training page."
                : stravaError === "invalid_grant"
                ? "The authorisation code expired or was already used. Please try connecting again."
                : stravaError === "db_error"
                  ? "Tokens were received but could not be saved. Please try again."
                  : stravaError === "session_mismatch"
                    ? "That connection was started from a different Emergenthealth account than the one signed in here, so nothing was saved. Start it again from this account."
                    : "Something went wrong connecting Strava. Please try again."}
            </p>
          </CardContent>
        </Card>
      )}

      {/* ══ Account & Permissions ══ */}
      <SettingsSection id="account" title="Account & Permissions" summary="Plan, invite, passkeys, sessions, help and sign out" icon="user">
      <Card className={plan === "pro" ? "border-primary/30 bg-primary/5" : ""}>
        <CardContent className="pt-4 pb-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold">
                  {plan === "pro" ? "Pro plan" : "Free plan"}
                </p>
                {plan === "pro" && (
                  <span className="rounded-full bg-primary/20 text-primary text-[10px] font-semibold px-2 py-0.5 uppercase tracking-wide">
                    Pro
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isTrialing && trialDaysLeft !== null
                  ? trialDaysLeft > 0
                    ? isCapacitorApp
                      ? `Free trial — ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} remaining.`
                      : `Free trial — ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} remaining. Add payment to keep Pro.`
                    : isCapacitorApp
                      ? "Trial ended."
                      : "Trial ended. Add payment to keep Pro features."
                  : plan === "pro"
                  ? sub?.cancelAtPeriodEnd
                    ? `Cancels ${sub.currentPeriodEnd ? sub.currentPeriodEnd.toLocaleDateString() : "soon"}.`
                    : "You have access to all Pro features."
                  : "Upgrade to unlock unlimited history, daily AI insights, and more."}
              </p>
            </div>
            {plan === "pro" ? (
              stripeReady ? (
                <ManageBillingButton />
              ) : null
            ) : isCapacitorApp ? null : (
              <Link
                href="/pricing"
                className="shrink-0 rounded-lg bg-primary/15 text-primary text-xs font-semibold px-3 py-2.5 min-h-11 inline-flex items-center hover:bg-primary/25 transition-colors"
              >
                {stripeReady ? "Upgrade →" : "View plans →"}
              </Link>
            )}
          </div>
        </CardContent>
      </Card>

      <InviteCard />
      <PasskeyManager />
      <SessionsCard />
      <IosInstallLink />
      <HelpCard />
      <SignOutCard email={session.user.email} />
      </SettingsSection>

      {/* ══ Appearance ══ */}
      <SettingsSection id="appearance" title="Appearance" summary="Theme, UI style, accent colour, zoom and layout" icon="palette">
      <Card>
        <CardContent className="pt-4 pb-4 space-y-5">
          <ThemeSwitcher />
          <div className="border-t border-border/50" />
          <ZoomControl />
          <div className="border-t border-border/50" />
          <LayoutModeControl />
        </CardContent>
      </Card>
      </SettingsSection>

      {/* ══ Health & Wearables ══ */}
      <SettingsSection id="health" title="Health & Wearables" summary="Health Connect, Oura, Apple Health, goals and history" icon="heart">
      <div id="health-connect" className="scroll-mt-4"><HealthConnectManager lastSync={hcLastSync} /></div>
      {showOura && (
        <div id="oura" className="scroll-mt-4">
          <OuraManager isConnected={isOuraConnected} hasOauthConfig={ouraOauthReady} />
        </div>
      )}
      <AppleHealthManager shortcutUrl={readyShortcutUrl()} />
      <div id="data-sources" className="scroll-mt-4"><DataSourcesCard /></div>
      <div id="goals" className="scroll-mt-4"><GoalsEditor /></div>
      <Link href="/dashboard/cycle" className="block">
        <Card className="hover:bg-muted/30 transition-colors">
          <CardContent className="pt-4 pb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Cycle tracking</p>
              <p className="text-xs text-muted-foreground mt-0.5">Periods, phases and the pill — turn it on or change it on its page.</p>
            </div>
            <span className="text-xs text-primary shrink-0">Open →</span>
          </CardContent>
        </Card>
      </Link>
      <div id="samsung" className="scroll-mt-4"><SamsungHealthImporter /></div>
      </SettingsSection>

      {/* ══ Connected Apps ══ */}
      <SettingsSection id="connected" title="Connected Apps" summary="Phone calendar, Strava, Telegram and more" icon="link">
      <div id="device-calendar" className="scroll-mt-4"><DeviceCalendarManager lastSync={deviceCalLastSync} /></div>
      <DeviceCalendarColors />
      {isFeatureEnabled("strava") && offerStrava && (
        <div id="strava" className="scroll-mt-4"><StravaManager isConnected={isStravaConnected} /></div>
      )}
      {(telegramReady || isOwner) && (
        <div id="telegram" className="scroll-mt-4"><TelegramCard /></div>
      )}
      <MoreConnections>
        <div id="github" className="scroll-mt-4"><GitHubManager username={githubUsername} /></div>
        {isFeatureEnabled("rescuetime") && (
          <div id="rescuetime" className="scroll-mt-4"><RescuetimeManager hasKey={hasRescuetimeKey} /></div>
        )}
        {isFeatureEnabled("lastfm") && (
          <div id="lastfm" className="scroll-mt-4"><LastfmManager /></div>
        )}
      </MoreConnections>
      </SettingsSection>

      {/* ══ Notifications ══ */}
      <SettingsSection id="notifications" title="Notifications" summary="Push, phone reminders, morning brief and email summaries" icon="bell">
      <div id="push" className="scroll-mt-4"><PushNotifications /></div>
      <div id="phone-notifications" className="scroll-mt-4"><NotificationNudges /></div>
      <MorningBriefToggle />
      <div id="email-summaries" className="scroll-mt-4">
        <Card>
          <CardContent className="pt-4 pb-4 space-y-4">
            <p className="text-sm font-medium">Email summaries</p>
            <DigestPreferences />
            <div className="border-t border-border/50" />
            <WeeklyReviewSchedule />
            <div className="border-t border-border/50" />
            <DigestButton />
          </CardContent>
        </Card>
      </div>
      </SettingsSection>

      {/* ══ Emergy & Phone ══ */}
      <SettingsSection id="emergy-phone" title="Emergy & Phone" summary="App build, chat bubbles, floating Emergy, check-ins, weather and widgets" icon="phone">
      <AppUpdateCard />
      <div id="bubble" className="scroll-mt-4 space-y-3"><ChatBubblesCard /><BubbleCard /></div>
      <WakeWordCard />
      <div id="voice" className="scroll-mt-4"><VoiceSettings /></div>
      <div id="background-location" className="scroll-mt-4"><BackgroundLocationCard /></div>
      {isOwner && keys[0]?.token && (
        <Card>
          <CardContent className="pt-4 pb-4 space-y-3">
            <p className="text-sm font-medium">OwnTracks · Live Location</p>
            <p className="text-xs text-muted-foreground">
              Open OwnTracks → Preferences → Connection → Mode: <strong>HTTP</strong>. Paste the URL below.
            </p>
            <SecretUrl
              url={`${appUrl}/api/location/track?token=${keys[0].token}`}
              secret={keys[0].token}
              label="contains your API key"
            />
            <p className="text-[10px] text-muted-foreground/60">
              Set update interval to 60–300 s. Your path appears on the dashboard Location card automatically.
            </p>
          </CardContent>
        </Card>
      )}
      <TimezoneDetector />
      <div id="weather" className="scroll-mt-4"><WeatherLocation /></div>
      <div id="motion" className="scroll-mt-4"><MotionCard /></div>
      <PhoneSensorsCard />
      <div id="widget" className="scroll-mt-4"><WidgetSetupCapacitor /></div>
      </SettingsSection>

      {/* ══ Privacy & Data ══ */}
      <SettingsSection id="privacy" title="Privacy & Data" summary="Memory, imports, export, policies and account deletion" icon="shield">
      <EmergyMemory />
      <TimelineImport />
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Export your data</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Per-topic CSVs, or the full backup (JSON) of every table — also emailed to you on the 1st of each month.
              </p>
            </div>
            <ExportButton isPro={plan === "pro"} hideBillingLinks={isCapacitorApp} />
          </div>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Link href="/privacy" className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg border border-border text-sm hover:bg-muted/40 transition-colors">
          Privacy policy
        </Link>
        <Link href="/terms" className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg border border-border text-sm hover:bg-muted/40 transition-colors">
          Terms
        </Link>
      </div>
      </SettingsSection>

      {/* Owner-only tooling. Hidden from every other account, in every UI style. */}
      {isOwner && (
      <SettingsSection id="developer" title="Developer" summary="API keys, MCP, feedback and demo tools" icon="flask">
      <FitKeyManager initialKeys={keyRows} />

      <Card className="border-dashed">
        <CardContent className="pt-4 pb-3 space-y-2">
          <p className="text-sm font-medium">MCP Server URL</p>
          <code className="block text-xs bg-secondary rounded px-3 py-2 break-all">
            {appUrl}/api/mcp
          </code>
          <p className="text-[11px] text-muted-foreground">
            Add this URL + a Bearer token to Claude Code or Claude.ai mobile → Settings → MCP Servers.
          </p>
        </CardContent>
      </Card>

      <FeedbackInbox />
      <SeedDemoButton />
      </SettingsSection>
      )}

      <CraftedSettingsLinks />
      <div id="delete-account" className="scroll-mt-4">
        <DeleteAccount />
      </div>

      <p className="text-center text-[11px] text-muted-foreground/40 pb-2">
        Emergenthealth v{APP_VERSION}
      </p>
    </div>
  )
}
