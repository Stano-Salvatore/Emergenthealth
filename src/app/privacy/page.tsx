import Link from "next/link"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Privacy Policy — Emergenthealth",
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-6 py-12">
        {/* Back link */}
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-10"
        >
          <span aria-hidden>←</span> Back to app
        </Link>

        <h1 className="text-3xl font-bold mb-2">Privacy Policy</h1>
        <p className="text-muted-foreground text-sm mb-10">Last updated: December 2026</p>

        <div className="space-y-10 text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">The short version</h2>
            <p>
              Emergenthealth is a personal health dashboard — it pulls together your health, fitness,
              and productivity data in one place, just for you. Your data is never sold,
              never shared with advertisers, and never used to train AI models. It stays yours.
            </p>
            <p className="mt-3">
              You can export your data, or permanently delete your account and associated data, at{" "}
              <Link href="/account-delete" className="text-primary hover:underline">
                /account-delete
              </Link>{" "}
              or in the app under Settings → Privacy &amp; Data.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">What we collect</h2>
            <p className="mb-3">
              Emergenthealth collects data that you enter, import, or connect. Optional sources stay
              off until you turn them on. This includes:
            </p>
            <ul className="space-y-2 list-none pl-0">
              {[
                "Account data — your name, email address, and profile photo from Google Sign-In, plus passkeys if you add them",
                "Health, wellness, and personal logs — sleep, activity, readiness, vitals, weight and body measurements, blood work, symptoms, cycle tracking, medications and supplements, food, hydration and caffeine, journal entries, mood, habits, and focus sessions",
                "Emergy conversation and memory — messages you send Emergy, and facts Emergy stores so later chats can use them. You can review or delete that memory in Settings → Privacy & Data",
                "Photos you attach to a log or a journal entry",
                "Phone sensors, when the Android app can read them — ambient light, barometric pressure, and motion or step sensors. Phone sleep detection is a separate switch you turn on. Screen on/off and charging moments are recorded while a foreground service you enabled is running",
                "Location — saved places, places you check in by hand, and, if you turn on automatic place check-ins after the in-app disclosure, background GPS points while the app is closed or not in use. You can also import Google Timeline history. Weather uses separate optional weather coordinates you set in Settings; they are not taken from background tracking unless you choose that",
                "Physical activity — how your phone classifies movement (walking, running, cycling, in a vehicle), used to label journeys",
                "Calendar events — event titles, times, and attendees from Google Calendar (requested with Google Sign-In) and, if you grant it, your phone's calendar",
                "Connected services, only when you connect them — Google Health Connect, Apple Health, Oura Ring, Strava, Google or phone calendar, Telegram, GitHub, RescueTime, and Last.fm. Samsung Health history can be imported from a file you choose",
                "Billing records needed to provide Pro — subscription status from Stripe on the web, or from Google Play on Android. Card numbers are handled by Stripe or Google Play, not stored by Emergenthealth",
                "Notification tokens — a Web Push or Firebase Cloud Messaging token if you enable notifications, so the device can receive them",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/40 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              Most of this is fetched only when you open the app or when a sync you have enabled
              runs. There is one exception, and it is opt-in: if you turn on{" "}
              <span className="text-foreground">automatic place check-ins</span>, the Android app
              collects location in the background — while the app is closed or not in use — so that
              a visit to a place you have saved is noticed without you opening anything. Android
              shows a notification for as long as that is running, and you can switch it off in
              Settings at any time. It is off until you switch it on, and the rest of the app works
              without it.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">How we use your data</h2>
            <p className="mb-3">Your data is used exclusively to:</p>
            <ul className="space-y-2 list-none pl-0">
              {[
                "Display your health and life metrics on your dashboard",
                "Generate AI-powered insights and summaries using Anthropic Claude (your data is sent as part of prompts — see Third-party services below)",
                "Power trend charts and historical views",
                "Send reminders, alerts, and health or baseline notices you have enabled",
                "Deliver email digests if you opt in, and monthly emailed backups if that option is on",
                "Process a Pro subscription and keep your plan in sync with Stripe or Google Play",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/40 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              We do not use your data for advertising, profiling, or any purpose beyond making the
              app work for you.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Third-party services</h2>
            <p className="mb-4">
              We integrate with the following services. Each receives only the data necessary for
              its specific function. Connected health and productivity sources run only when you
              connect them:
            </p>
            <div className="space-y-4">
              {[
                {
                  name: "Google OAuth",
                  desc: "Used for sign-in. We receive your name, email, and profile photo. Google Sign-In also requests read-only Google Calendar access so the brief and correlations can use your events. We do not access your Google account data beyond what you authorize.",
                },
                {
                  name: "Anthropic Claude API",
                  desc: "Health context, journal entries, and Emergy conversation are sent to Anthropic's API to generate AI insights and chat replies. Anthropic's API usage policy applies. Data sent to the API is not used to train Anthropic's models.",
                },
                {
                  name: "Google Health Connect",
                  desc: "On Android, with your permission, we read steps, sleep, resting heart rate, heart rate variability, blood oxygen, weight, and calories from Health Connect.",
                },
                {
                  name: "Apple Health",
                  desc: "If you connect Apple Health, an iPhone Shortcut posts the health data you authorize to your Emergenthealth account using a key you generate in Settings.",
                },
                {
                  name: "Oura API",
                  desc: "Sleep, activity, readiness, and related metrics are fetched from your Oura account with your permission.",
                },
                {
                  name: "Strava API",
                  desc: "Fitness activities are fetched from your Strava account with your permission.",
                },
                {
                  name: "Google Calendar and phone calendar",
                  desc: "Google Calendar is read through the Google grant from sign-in. On Android you can also allow the app to read the calendar already on the phone, and to write events you create there.",
                },
                {
                  name: "Telegram",
                  desc: "If you link Telegram, messages you send the Emergenthealth bot are processed as Emergy conversation so you can talk to Emergy outside the app.",
                },
                {
                  name: "GitHub",
                  desc: "If you connect GitHub, we read public activity for the username you provide, and private activity if you add a personal access token.",
                },
                {
                  name: "Last.fm API",
                  desc: "Recently played tracks are fetched using your Last.fm username and, if you provide one, your Last.fm API key.",
                },
                {
                  name: "RescueTime API",
                  desc: "App and category usage data is fetched from your RescueTime account with your permission.",
                },
                {
                  name: "Open-Meteo",
                  desc: "Weather data is fetched based on the weather coordinates you set. No account identity is sent with that request.",
                },
                {
                  name: "Stripe",
                  desc: "Web Pro subscriptions are billed by Stripe. Stripe receives the payment details you enter at checkout and the subscription status we need to unlock Pro.",
                },
                {
                  name: "Google Play",
                  desc: "The Android app is distributed through Google Play. If you subscribe on Android, Google Play Billing handles payment, renewal, and cancellation. We receive the purchase status needed to unlock Pro.",
                },
                {
                  name: "Firebase Cloud Messaging and Web Push",
                  desc: "If you enable notifications, a device token is stored so we can deliver them. Firebase Cloud Messaging is used for the Android app; Web Push is used in the browser.",
                },
                {
                  name: "Email delivery",
                  desc: "If you opt in, scheduled digests and monthly account backups are sent to the email address on your account.",
                },
              ].map(({ name, desc }) => (
                <div key={name}>
                  <p className="font-medium text-foreground">{name}</p>
                  <p className="text-sm mt-0.5">{desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/*
            Health Connect requires the policy its permission-rationale screen
            links to (ACTION_SHOW_PERMISSIONS_RATIONALE, declared in the
            manifest) to say what happens to the data it hands over. This is
            that section; the list of types is the one in
            lib/health-connect-service.ts, and play-store/COMPLIANCE.md is
            where the Play form answers come from.
          */}
          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">
              On your Android phone
            </h2>
            <p className="mb-3">
              The Android app asks for a few things the website cannot. Each one is optional, each
              is asked for at the point it is used, and the app keeps working without any of them.
            </p>
            <div className="space-y-4">
              {[
                {
                  name: "Health Connect",
                  desc: "With your permission we read steps, sleep sessions, resting heart rate, heart rate variability, blood oxygen, weight, active and total calories, exercise sessions, and heart rate. Individual heart rate readings stay on your phone; only a daily total of time in each heart rate zone is kept. These are used to fill in your dashboard, your training history, your daily brief, and the correlations the app finds for you — nothing else. Health Connect data is never sold, never shared with advertisers, and never used to train AI models. You can revoke any of it in the Health Connect app, and deleting your account deletes it here.",
                },
                {
                  name: "Location, including in the background",
                  desc: "Only if you turn on automatic place check-ins, after a prominent disclosure that location is collected while the app is closed or not in use. Your phone's position is used to notice when you arrive at and leave places you have saved, and to draw your journeys. It runs while the app is closed, Android shows a notification the whole time, and one switch in Settings stops it.",
                },
                {
                  name: "Phone sensors",
                  desc: "The Android app can read ambient light and barometric pressure from sensors the phone already exposes, and motion or step sensors if you grant activity recognition. Phone sleep detection is a switch you turn on. These readings stay on your account and are used for your own dashboard and insights.",
                },
                {
                  name: "Microphone",
                  desc: "For dictation and, if you enable it, the wake word. Speech is turned into text on your device by Android's own recogniser. No recording is stored and no recording is sent to us — only the text you dictated, which is treated like anything else you type.",
                },
                {
                  name: "Calendar",
                  desc: "Reading your phone's calendar puts your day into the brief and the correlations. Creating an event writes it to the calendar already on your phone rather than through Google's API.",
                },
                {
                  name: "Physical activity",
                  desc: "Android's motion classification labels a journey as walking, running, cycling, or in a vehicle. It is not used for anything else.",
                },
                {
                  name: "Notifications",
                  desc: "Notifications cover reminders, alerts, and health or baseline notices you enable — for example a habit reminder, a medication dose, a morning brief, or a notice that a wearable has gone quiet. You can turn them off anytime in Settings. Android also shows an ongoing notification while background location or the wake word is running.",
                },
              ].map(({ name, desc }) => (
                <div key={name}>
                  <p className="font-medium text-foreground">{name}</p>
                  <p className="text-sm mt-0.5">{desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Data storage</h2>
            <p>
              Your data is stored in a Neon PostgreSQL database. Data is encrypted in transit.
              The database host encrypts stored data at rest. Databases are hosted in EU and US
              data centers.
            </p>
            <p className="mt-3">
              OAuth and API tokens for connected services are stored in the database and encrypted
              at rest where that protection applies. User-generated keys are stored as hashes where
              the app can do so — for example the Apple Health shortcut key is kept only as a
              SHA-256 hash, and the key itself is shown once. Passkeys store a public key, never a
              password. Exports never include credential tables.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Account deletion and your rights</h2>
            <p>
              You can export your data, or permanently delete your account and all associated data,
              at any time. The public deletion page is{" "}
              <Link href="/account-delete" className="text-primary hover:underline">
                /account-delete
              </Link>
              . Inside the app, the same export and deletion tools are in{" "}
              <Link href="/dashboard/settings" className="text-primary hover:underline">
                Settings → Privacy &amp; Data
              </Link>
              . Deletion is immediate and irreversible — we do not keep backups of deleted accounts.
            </p>
            <p className="mt-3">
              If you have a Pro subscription, cancel it before or as you delete the account.
              Deleting the account cancels a Stripe web subscription we hold. A Google Play
              subscription is managed in Google Play and is not cancelled by deleting the
              Emergenthealth account.
            </p>
            <p className="mt-3">
              You can disconnect any third-party integration at any time from the Settings page.
              Disconnecting removes the stored access token but does not delete the data already
              synced.
            </p>
            <p className="mt-3">
              If you are in the European Union, including the Slovak Republic, you have the GDPR
              rights below. To use them, use the in-app tools above or email{" "}
              <a
                href="mailto:privacy@emergenthealth.app"
                className="text-primary hover:underline"
              >
                privacy@emergenthealth.app
              </a>
              .
            </p>
            <ul className="mt-3 space-y-2 list-none pl-0">
              {[
                "Access — ask for a copy of the personal data we hold about you",
                "Rectification — ask us to correct inaccurate personal data",
                "Erasure — delete your account and associated data via /account-delete or Settings → Privacy & Data",
                "Data portability — export your data from Settings → Privacy & Data, including a full backup",
                "Withdrawal of consent — turn off optional sources such as background location, phone sensors, notifications, or a connected service at any time. Withdrawal does not affect processing already carried out",
                "Complaint — lodge a complaint with a supervisory authority, such as Slovakia's Úrad na ochranu osobných údajov SR, or the authority in the EU country where you live",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/40 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Cookies</h2>
            <p>
              We use a single session cookie to keep you signed in. We do not use tracking cookies,
              analytics cookies, or advertising cookies. The session cookie is deleted when you sign
              out.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Changes to this policy</h2>
            <p>
              We may update this policy as the app evolves. Significant changes will be noted at the
              top of this page with an updated date. Continued use of the app after changes
              constitutes acceptance of the updated policy.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Contact</h2>
            <p>
              Questions about privacy? Email us at{" "}
              <a
                href="mailto:privacy@emergenthealth.app"
                className="text-primary hover:underline"
              >
                privacy@emergenthealth.app
              </a>
              . Legal questions:{" "}
              <a
                href="mailto:legal@emergenthealth.app"
                className="text-primary hover:underline"
              >
                legal@emergenthealth.app
              </a>
              . General questions:{" "}
              <a
                href="mailto:hello@emergenthealth.app"
                className="text-primary hover:underline"
              >
                hello@emergenthealth.app
              </a>
              .
            </p>
          </section>
        </div>

        {/* Footer nav */}
        <div className="mt-14 pt-6 border-t border-border/50 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground/50">
          <Link href="/dashboard" className="hover:text-muted-foreground transition-colors">
            ← Back to app
          </Link>
          <div className="flex flex-wrap gap-4">
            <Link href="/account-delete" className="hover:text-muted-foreground transition-colors">
              Delete account
            </Link>
            <Link href="/terms" className="hover:text-muted-foreground transition-colors">
              Terms of Service →
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
