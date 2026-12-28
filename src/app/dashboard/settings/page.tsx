import type { Metadata } from "next"
export const metadata: Metadata = { title: "Settings" }

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { Card, CardContent } from "@/components/ui/card"
import { FitKeyManager } from "@/components/settings/FitKeyManager"
import { OuraManager } from "@/components/settings/OuraManager"
import { HealthConnectManager } from "@/components/settings/HealthConnectManager"
import { DeviceCalendarManager } from "@/components/settings/DeviceCalendarManager"
import { DeviceCalendarColors } from "@/components/settings/DeviceCalendarColors"
import { ScreenTimeManager } from "@/components/settings/ScreenTimeManager"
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
import { CraftedHeader } from "@/components/crafted/CraftedHeader"
import { CraftedSettingsLinks } from "@/components/crafted/CraftedSettingsLinks"
import { SignOutCard } from "@/components/settings/SignOutCard"
import { SessionsCard } from "@/components/settings/SessionsCard"
import { SecretUrl } from "@/components/settings/SecretUrl"
import { APP_VERSION } from "@/lib/version"
import { getUserPlan } from "@/lib/plan"
import { isStripeConfigured } from "@/lib/stripe"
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

  // Tables may not exist yet if migration hasn't run — fail gracefully
  let ouraToken = null
  let keys: { id: string; name: string; token: string; createdAt: Date }[] = []
  let dbMissing = false
  try {
    ;[ouraToken, keys] = await Promise.all([
      prisma.ouraToken.findUnique({ where: { userId }, select: { updatedAt: true, scope: true } }),
      prisma.mcpApiKey.findMany({
        where: { userId },
        select: { id: true, name: true, token: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
    ])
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

  // LastfmManager loads its own username; this page used to query for it too
  // and throw the answer away — a database round trip on every settings load.

  const isOuraConnected = !!ouraToken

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
  // Owner-only tooling: the migrate endpoint 403s for everyone else, so showing
  // the button to normal users only ever produced a red error.
  const ownerEmail = process.env.FEEDBACK_NOTIFY_EMAIL ?? process.env.OWNER_EMAIL
  const isOwner = !!ownerEmail && session.user.email === ownerEmail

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
    <div className="space-y-6 max-w-2xl">
      <CraftedHeader eyebrow="Account, devices and preferences" title="Settings" />
      <div className="original-only">
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Your account, devices and preferences</p>
      </div>
      <CraftedSettingsLinks />

      {/* Anything Android still has to grant, gathered rather than scattered
          across the cards that happen to need each one. Renders nothing on the
          web, and nothing on a phone with everything already granted. */}
      <PermissionSetup />

      {/* Everything connected and whether it is working — the quick look,
          before the sections. */}
      <StatusOverview userId={userId} />

      {/* ── Alerts (connection results & warnings) ── */}
      {upgraded && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Welcome to Pro</p>
            <p className="text-xs text-muted-foreground mt-0.5">Your subscription is active. All Pro features are now unlocked.</p>
          </CardContent>
        </Card>
      )}

      {dbMissing && (
        <Card className="border-yellow-500/30 bg-yellow-500/5">
          <CardContent className="pt-4 pb-3 space-y-1">
            <p className="text-sm font-medium text-yellow-400">Some settings are unavailable</p>
            <p className="text-xs text-muted-foreground">
              {isOwner
                ? "The MCP tables haven't been created yet — run the migration below, then reload this page."
                : "We're finishing a maintenance update. Everything else works normally; please check back shortly."}
            </p>
          </CardContent>
        </Card>
      )}

      {ouraConnected && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Oura Ring connected</p>
            <p className="text-xs text-muted-foreground mt-0.5">Your health data is ready. Generate an API key in Developer tools if you want to connect another app.</p>
          </CardContent>
        </Card>
      )}

      {ouraError && (
        <Card className="border-red-500/30 bg-red-500/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-red-400">Oura Ring connection failed</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {ouraError === "invalid_grant"
                ? "The authorisation code expired or was already used. Please try connecting again."
                : ouraError === "db_error"
                  ? "Tokens were received but could not be saved. Run the OuraToken SQL migration in Neon, then try again."
                  : ouraError === "session_mismatch"
                    ? "That connection was started from a different Emergenthealth account than the one signed in here, so nothing was saved. Start it again from this account."
                    : `Error: ${ouraError}. Please try again.`}
            </p>
          </CardContent>
        </Card>
      )}

      {stravaConnected && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-status-on">Strava connected</p>
            <p className="text-xs text-muted-foreground mt-0.5">Use Sync now to pull your recent activities.</p>
          </CardContent>
        </Card>
      )}

      {stravaError && (
        <Card className="border-red-500/30 bg-red-500/5">
          <CardContent className="pt-4 pb-3">
            <p className="text-sm font-medium text-red-400">{stravaError === "closed" ? "Strava isn't open yet" : "Strava connection failed"}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {stravaError === "closed"
                ? "Strava isn't open to new accounts yet — it limits how many people a new app can connect until it approves more. Workouts can still be logged by hand on the Training page."
                : stravaError === "invalid_grant"
                ? "The authorisation code expired or was already used. Please try connecting again."
                : stravaError === "db_error"
                  ? "Tokens were received but could not be saved. Please try again."
                  : stravaError === "session_mismatch"
                    ? "That connection was started from a different Emergenthealth account than the one signed in here, so nothing was saved. Start it again from this account."
                    : `Error: ${stravaError}. Please try again.`}
            </p>
          </CardContent>
        </Card>
      )}

      {/* ══ Account & plan ══ */}
      <SettingsSection id="account" title="Account and plan" icon="user">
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
                    ? `Free trial — ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} remaining. Add payment to keep Pro.`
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
                className="shrink-0 rounded-lg bg-primary/15 text-primary text-xs font-semibold px-3 py-1.5 hover:bg-primary/25 transition-colors"
              >
                {stripeReady ? "Upgrade →" : "View plans →"}
              </Link>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Invite friends */}
      <InviteCard />

      {/* Passkeys / biometric login */}
      <PasskeyManager />

      {/* Signed-in devices */}
      <SessionsCard />

      {/* Help & Support */}
      <HelpCard />

      {/* Sign out */}
      <SignOutCard email={session.user.email} />
      </SettingsSection>

      {/* ══ Appearance ══ */}
      <SettingsSection id="appearance" title="Appearance" icon="palette">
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

      {/* ══ Notifications ══ */}
      <SettingsSection id="notifications" title="Notifications" icon="bell">
      {/* Push notifications */}
      <PushNotifications />
      {/* Daily nudge notifications — Android only */}
      <NotificationNudges />
      <MorningBriefToggle />
      </SettingsSection>

      {/* ══ Emergy on this phone ══ Everything that runs in the phone itself:
          the chat head that survives closing the app, the ears that answer to
          his name, the voice he replies in, the phone's own sensors. Grouped
          together because "does he work when the app is shut" is one question
          and it used to be answered in three different places. */}
      <SettingsSection id="emergy-phone" title="Emergy on this phone" icon="phone">
      {/* First, because it explains the rest: half of "the toggle below does
          nothing" is an APK from before the toggle existed. Native only. */}
      <AppUpdateCard />
      <div id="bubble" className="scroll-mt-4"><BubbleCard /></div>
      <WakeWordCard />
      <div id="voice" className="scroll-mt-4"><VoiceSettings /></div>
      <div id="background-location" className="scroll-mt-4"><BackgroundLocationCard /></div>
      <div id="motion" className="scroll-mt-4"><MotionCard /></div>
      <PhoneSensorsCard />
      {/* Screen Time — Android only, reads native UsageStats */}
      <div id="screentime" className="scroll-mt-4">
        {isFeatureEnabled("screentime") && <ScreenTimeManager />}
      </div>
      {/* Android home screen widget */}
      <div id="widget" className="scroll-mt-4"><WidgetSetupCapacitor /></div>
      </SettingsSection>

      {/* ══ Connected apps & devices ══ */}
      <SettingsSection id="data-connections" title="Data connections" icon="link">
      <div id="telegram" className="scroll-mt-4"><TelegramCard /></div>

      {/* Oura Ring connection (client component) */}
      <div id="oura" className="scroll-mt-4">
        <OuraManager isConnected={isOuraConnected} hasOauthConfig={!!(process.env.OURA_CLIENT_ID && process.env.OURA_CLIENT_SECRET)} />
      </div>
      {/* Apple Watch / Apple Health — an iPhone Shortcut posts it (lib/apple-health) */}
      <AppleHealthManager shortcutUrl={readyShortcutUrl()} />
      {/* Health Connect — Android only, syncs from Garmin/Fitbit/Samsung/etc */}
      <div id="health-connect" className="scroll-mt-4"><HealthConnectManager lastSync={hcLastSync} /></div>

      <div id="device-calendar" className="scroll-mt-4"><DeviceCalendarManager lastSync={deviceCalLastSync} /></div>

      <DeviceCalendarColors />
      {/* Strava */}
      {isFeatureEnabled("strava") && offerStrava && (
        <div id="strava" className="scroll-mt-4"><StravaManager isConnected={isStravaConnected} /></div>
      )}
      {/* GitHub */}
      <div id="github" className="scroll-mt-4"><GitHubManager username={githubUsername} /></div>
      {/* RescueTime */}
      {isFeatureEnabled("rescuetime") && (
        <div id="rescuetime" className="scroll-mt-4"><RescuetimeManager hasKey={hasRescuetimeKey} /></div>
      )}
      {/* Last.fm */}
      {isFeatureEnabled("lastfm") && (
        <div id="lastfm" className="scroll-mt-4"><LastfmManager /></div>
      )}
      </SettingsSection>

      {/* ══ Location & weather ══ Where the app knows you are, and how it
          knows. The switch that turns background tracking on lives with the
          rest of the "Emergy on this phone" toggles; here are the sources
          feeding the same map. */}
      <SettingsSection id="location-weather" title="Location and weather" icon="pin">
      {/* OwnTracks live location */}
      {keys[0]?.token && (
        <Card>
          <CardContent className="pt-4 pb-4 space-y-3">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">OwnTracks · Live Location</p>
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
      </SettingsSection>

      {/* ══ Goals & reports ══ */}
      <SettingsSection id="goals" title="Goals and reports" icon="target">
      {/* Personal goals */}
      <GoalsEditor />

      {/* Cycle tracking lives on its own page, switch included. */}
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

      {/* Emergy's long-term memory, with delete */}
      <EmergyMemory />

      <Card>
        <CardContent className="pt-4 pb-4 space-y-4">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Email summaries</p>
          <DigestPreferences />
          <div className="border-t border-border/50" />
          <WeeklyReviewSchedule />
          <div className="border-t border-border/50" />
          <DigestButton />
        </CardContent>
      </Card>
      </SettingsSection>

      {/* ══ Import & export ══ */}
      <SettingsSection id="import-export" title="Import and export" icon="download">
      {/* Samsung Health — one-time CSV import for historical data */}
      <SamsungHealthImporter />
      {/* Google Timeline — the same importer as the Location page: GPS points,
          travel modes, and visits to saved places as check-ins */}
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
            <ExportButton isPro={plan === "pro"} />
          </div>
        </CardContent>
      </Card>
      </SettingsSection>

      {/* ══ Developer ══ Power-user tooling: API keys for the MCP server and
          home-screen widgets. Kept last and collapsed — nobody needs it to use
          the app. */}
      <div className="ops-internal">
      <SettingsSection id="developer" title="Developer" icon="flask">
      {/* Key manager (client component) */}
      <FitKeyManager initialKeys={keyRows} />

      {/* MCP server info */}
      <Card className="border-dashed">
        <CardContent className="pt-4 pb-3 space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">MCP Server URL</p>
          <code className="block text-xs bg-secondary rounded px-3 py-2 break-all">
            {appUrl}/api/mcp
          </code>
          <p className="text-[11px] text-muted-foreground">
            Add this URL + a Bearer token to Claude Code or Claude.ai mobile → Settings → MCP Servers.
          </p>
        </CardContent>
      </Card>

      {/* Feedback inbox */}
      <FeedbackInbox />

      {/* Owner-only tooling; both endpoints 403 for everyone else */}
      {isOwner && <SeedDemoButton />}
      </SettingsSection>
      </div>

      {/* ══ Danger zone ══ */}
      <div id="danger-zone">
      <SettingsSection id="danger" title="Danger zone" icon="alert" defaultOpen={false}>
      <DeleteAccount />
      </SettingsSection>
      </div>

      <p className="text-center text-[11px] text-muted-foreground/40 pb-2">
        Emergenthealth v{APP_VERSION}
      </p>
      {/* The only route to these inside the app — the global corner links are
          hidden here, where they landed on top of the bottom nav. */}
      <p className="text-center text-[11px] text-muted-foreground/40 pb-2 flex justify-center gap-3">
        <Link href="/privacy" className="hover:text-muted-foreground transition-colors">Privacy</Link>
        <span aria-hidden>·</span>
        <Link href="/terms" className="hover:text-muted-foreground transition-colors">Terms</Link>
      </p>
    </div>
  )
}
