import Link from "next/link"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Terms of Service — Emergenthealth",
}

export default function TermsPage() {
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

        <h1 className="text-3xl font-bold mb-2">Terms of Service</h1>
        <p className="text-muted-foreground text-sm mb-10">Last updated: December 2026</p>

        <div className="space-y-10 text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Acceptance of terms</h2>
            <p>
              By signing in to Emergenthealth, you agree to these Terms of Service. If you do not
              agree, please do not use the app. These terms apply to all users of the service.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">What Emergenthealth is</h2>
            <p>
              Emergenthealth is a personal health and life dashboard designed for individual use. It
              aggregates data from health trackers, wearables, and productivity services to give you
              a unified view of your wellbeing. It is not a medical service, a financial advisory
              service, or a clinical tool.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Your data</h2>
            <p>
              You own your data. By using the app, you grant Emergenthealth a limited license to
              process your data solely to provide the service to you. We do not claim ownership of
              any content you create or data you connect.
            </p>
            <p className="mt-3">
              You are responsible for ensuring that connecting third-party accounts (Oura,
              Strava, etc.) complies with those services&apos; own terms. Emergenthealth is not
              affiliated with or endorsed by any of the third-party services it integrates with.
            </p>
            <p className="mt-3">
              How we collect, use, and delete personal data is described in the{" "}
              <Link href="/privacy" className="text-primary hover:underline">
                Privacy Policy
              </Link>
              . You can permanently delete your account and associated data from{" "}
              <Link href="/account-delete" className="text-primary hover:underline">
                /account-delete
              </Link>{" "}
              or from Settings → Privacy &amp; Data.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Acceptable use</h2>
            <p className="mb-3">
              Emergenthealth is for personal, non-commercial use. You agree not to:
            </p>
            <ul className="space-y-2 list-none pl-0">
              {[
                "Share your account with others or use the service on behalf of a third party",
                "Attempt to access another user's data",
                "Use automated scripts or bots to scrape or overload the service",
                "Reverse engineer, decompile, or attempt to extract the source code",
                "Use the service for any unlawful purpose",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/40 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">AI features</h2>
            <p>
              Emergenthealth uses Anthropic Claude to generate insights, summaries, and suggestions
              based on your data. These AI-generated outputs are for informational purposes only.
            </p>
            <p className="mt-3 font-medium text-foreground/80">
              AI insights are not medical advice. Do not make health or medical decisions based
              solely on outputs from this app. Always consult a qualified healthcare professional
              for medical questions.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">
              Subscriptions, trials, renewals, and cancellation
            </h2>
            <p>
              Emergenthealth offers a free plan and an optional paid Pro plan. Prices, billing
              period, and what Pro includes are shown before you pay. A paid subscription is a
              continuing contract: it renews automatically until you cancel.
            </p>
            <p className="mt-3">
              <span className="font-medium text-foreground">Web billing (Stripe).</span> If you
              subscribe on the website, payment is handled by Stripe. Checkout currently starts a
              14-day free trial. Unless you cancel before the trial ends, the subscription converts
              to a paid plan and Stripe charges the payment method you provided. After that, Stripe
              charges at the start of each billing period (monthly or annual, as you chose) until
              you cancel. You can manage or cancel a web subscription from Settings, which opens
              the Stripe billing portal.
            </p>
            <p className="mt-3">
              <span className="font-medium text-foreground">Android billing (Google Play).</span>{" "}
              If you subscribe inside the Android app, payment is handled by Google Play Billing.
              Google Play is the merchant of record for that purchase. Subscriptions bought through
              Google Play are managed and cancelled in Google Play — in the Play Store app under
              Payments &amp; subscriptions, or at{" "}
              <a
                href="https://play.google.com/store/account/subscriptions"
                className="text-primary hover:underline"
              >
                play.google.com/store/account/subscriptions
              </a>
              . Emergenthealth cannot cancel a Google Play subscription for you from inside the
              app. Any free trial, introductory price, or renewal shown by Google Play is governed
              by the offer Google Play displays at purchase.
            </p>
            <p className="mt-3">
              <span className="font-medium text-foreground">Auto-renewal.</span> Paid plans renew
              automatically at the end of each billing period unless you cancel before the renewal
              date. Cancelling stops the next renewal. You keep Pro access until the end of the
              period you have already paid for, unless a refund is issued or applicable law
              requires otherwise.
            </p>
            <p className="mt-3">
              <span className="font-medium text-foreground">Refunds.</span> Google Play purchases
              follow Google Play&apos;s refund rules; request those refunds through Google Play.
              For web subscriptions billed by Stripe, email{" "}
              <a href="mailto:legal@emergenthealth.app" className="text-primary hover:underline">
                legal@emergenthealth.app
              </a>{" "}
              or{" "}
              <a href="mailto:hello@emergenthealth.app" className="text-primary hover:underline">
                hello@emergenthealth.app
              </a>
              . Nothing in these terms limits mandatory refund, withdrawal, or other consumer
              rights that apply in your country of residence. If you are a consumer in the European
              Union, you may have a 14-day right of withdrawal for a distance contract. Where the
              law allows that right to end once digital content or a digital service has started
              with your prior express consent, we will say so at checkout.
            </p>
            <p className="mt-3">
              <span className="font-medium text-foreground">Account deletion.</span> Deleting your
              Emergenthealth account removes the account and the data we hold for it. When a Stripe
              subscription is on file, we cancel that Stripe subscription as part of deletion. A
              Google Play subscription is billed by Google and is not cancelled by deleting the
              Emergenthealth account — cancel it in Google Play first, or Google may keep charging
              you. After deletion you will not be able to sign back in to recover the account.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Disclaimer and liability</h2>
            <p>
              Emergenthealth is provided &quot;as is&quot; without warranties of any kind, express or implied.
              We do not guarantee uptime, data accuracy, or that the service will meet your specific
              needs.
            </p>
            <p className="mt-3">
              To the fullest extent permitted by applicable law, Emergenthealth is not liable for
              any indirect, incidental, or consequential damages arising from your use of the
              service — including but not limited to health decisions, financial decisions, or data
              loss.
            </p>
            <p className="mt-3">
              We are a small independent project. We take care to build things well, but we are not
              a large company with deep pockets or legal teams. Please use the app accordingly.
            </p>
            <p className="mt-3">
              Nothing in these terms excludes or limits liability that cannot be excluded or limited
              under applicable law, including mandatory consumer-protection rules.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Termination</h2>
            <p>
              You may stop using Emergenthealth at any time. You can permanently delete your account
              and all associated data from{" "}
              <Link href="/dashboard/settings" className="text-primary hover:underline">
                Settings → Privacy &amp; Data
              </Link>
              , or from the public deletion page at{" "}
              <Link href="/account-delete" className="text-primary hover:underline">
                /account-delete
              </Link>
              .
            </p>
            <p className="mt-3">
              We reserve the right to suspend or terminate accounts that violate these terms, though
              we will try to give notice where possible.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Changes to these terms</h2>
            <p>
              We may update these terms from time to time. The updated date at the top of this page
              reflects the most recent revision. Continued use of the app after changes constitutes
              acceptance of the updated terms.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Governing law</h2>
            <p>
              These terms are governed by the laws of the Slovak Republic (European Union). Any
              disputes will be resolved in the appropriate courts of the Slovak Republic.
            </p>
            <p className="mt-3">
              If you are a consumer, this choice of law does not deprive you of the protection of
              mandatory provisions of the law of the EU country in which you live. You may also
              bring proceedings in the courts of your country of residence where consumer law gives
              you that right. Mandatory consumer rights in your EU country of residence still apply.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">Contact</h2>
            <p>
              Questions about these terms? Email us at{" "}
              <a
                href="mailto:legal@emergenthealth.app"
                className="text-primary hover:underline"
              >
                legal@emergenthealth.app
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
            <Link href="/privacy" className="hover:text-muted-foreground transition-colors">
              Privacy Policy →
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
