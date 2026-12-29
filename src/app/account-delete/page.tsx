import { auth } from "@/auth"
import Link from "next/link"
import type { Metadata } from "next"
import { TriangleAlert, X } from "lucide-react"
import { DeleteAccountForm } from "./DeleteAccountForm"

export const metadata: Metadata = {
  title: "Delete Account — Emergenthealth",
  description: "Permanently delete your Emergenthealth account and all associated data.",
}

export default async function AccountDeletePage() {
  const session = await auth()

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-border bg-card p-8 space-y-6">
          <div>
            <TriangleAlert className="h-8 w-8 text-status-off mb-3" aria-hidden />
            <h1 className="text-2xl font-bold mb-2">Delete your account</h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              This permanently deletes your account and all associated data — health logs, habits,
              mood entries, transactions, journal notes, location history, and connected integrations. This cannot
              be undone.
            </p>
            <p className="text-muted-foreground text-sm leading-relaxed mt-2">
              If you have an active Pro subscription, cancel it in Google Play or the billing portal first so you are not charged after the account is gone.
              Deleting the account cancels a Stripe web subscription we hold. A Google Play subscription is managed in Google Play and is not cancelled by deleting the Emergenthealth account.
            </p>
            <p className="text-muted-foreground text-sm leading-relaxed mt-2">
              You can also delete the account in the app under Settings → Privacy &amp; Data. See the{" "}
              <Link href="/privacy" className="text-primary hover:underline">
                Privacy Policy
              </Link>{" "}
              and{" "}
              <Link href="/terms" className="text-primary hover:underline">
                Terms of Service
              </Link>
              .
            </p>
          </div>

          <div className="rounded-xl bg-status-off/5 border border-status-off/20 p-4 space-y-2">
            <p className="text-sm font-medium text-status-off">What gets deleted:</p>
            <ul className="text-sm text-muted-foreground space-y-1">
              {[
                "All health & sleep data",
                "Mood logs & journal entries",
                "Habits & completions",
                "Financial transactions",
                "Location history",
                "Connected integrations & tokens",
                "Chat history",
                "Your account & login",
              ].map(item => (
                <li key={item} className="flex items-center gap-2">
                  <X className="h-3 w-3 text-status-off/60 shrink-0" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          {session?.user ? (
            <DeleteAccountForm userEmail={session.user.email ?? ""} />
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Sign in first to delete your account.
              </p>
              <Link
                href="/signin"
                className="block w-full rounded-xl bg-primary py-3 text-center text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity min-h-11"
              >
                Sign in
              </Link>
            </div>
          )}

          <p className="text-xs text-center text-muted-foreground/60">
            Changed your mind?{" "}
            <Link href="/dashboard" className="hover:text-muted-foreground transition-colors underline">
              Go back to the app
            </Link>
          </p>
          <p className="text-xs text-center text-muted-foreground/50 flex items-center justify-center gap-3">
            <Link href="/privacy" className="hover:text-muted-foreground transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-muted-foreground transition-colors">
              Terms
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
