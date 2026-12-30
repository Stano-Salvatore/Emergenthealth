import { signIn } from "@/auth"
import { Button } from "@/components/ui/button"
import { EmergyPortrait } from "@/components/emergy/EmergyPortrait"
import { Suspense } from "react"
import { RefCapture } from "./RefCapture"
import { MobileSignInButton } from "./MobileSignInButton"
import { SignInOthers } from "./SignInOthers"
import { headers } from "next/headers"
import { IosInstallLink } from "@/components/install/IosInstallLink"

const ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked: "This email is already linked to a different sign-in method.",
  OAuthCallbackError: "Something went wrong during sign-in. Please try again.",
  OAuthSignin: "Could not start the sign-in flow. Please try again.",
  OAuthCreateAccount: "Could not create your account. Please try again.",
  Callback: "Sign-in callback failed. Please try again.",
  InvalidState: "Sign-in expired or was interrupted. Please try again.",
  CredentialsSignin: "Invalid username or password.",
  MobileOtherNetwork: "Sign-in finished on a different network from this app (for example Wi-Fi to mobile data). Please sign in again on one network.",
  MobileTooManyAttempts: "Too many sign-in attempts from this network. Wait a few minutes and try again.",
  Default: "An error occurred during sign-in. Please try again.",
}

const GoogleIcon = () => (
  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      fill="#EA4335"
    />
  </svg>
)

const GOOGLE_BTN_CLASS =
  "w-full gap-2.5 h-11 text-sm font-semibold rounded-xl bg-white text-gray-900 hover:bg-gray-100 border border-border"

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams
  const errorKey = sp.error ?? ""
  const errorMsg = ERROR_MESSAGES[errorKey] ?? (errorKey ? ERROR_MESSAGES.Default : null)
  const buttonLabel = errorMsg ? "Try again with Google" : "Continue with Google"

  // Inside the Android app the plain web OAuth form is a dead end: the flow
  // opens in a Chrome Custom Tab, so the session cookie is set in Chrome's
  // cookie jar and the WebView — which has its own — stays signed out. The
  // handoff that solves this (mobile-signin → mobile-auth-bridge → poll →
  // set-cookie) already existed but nothing on this page ever triggered it,
  // so no one installing from the Play Store could sign in at all.
  const ua = (await headers()).get("user-agent") ?? ""
  const isCapacitorApp = ua.includes("Emergenthealth-Capacitor")

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-background py-6">
      <Suspense><RefCapture /></Suspense>

      <div className="relative mx-4 w-full max-w-sm">
        <div className="space-y-6 rounded-2xl border border-border bg-card p-8">
          <div className="space-y-3 text-center">
            <div className="mb-1 flex flex-col items-center gap-2">
              <EmergyPortrait size={64} />
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">Emergenthealth</h1>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Your personal health and life companion
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-status-off/30 bg-status-off/10 px-4 py-3 text-center text-sm text-status-off" role="alert">
              {errorMsg}
            </div>
          )}

          <div className="space-y-3">
            {isCapacitorApp ? (
              <MobileSignInButton label={buttonLabel} />
            ) : (
              <form
                action={async () => {
                  "use server"
                  await signIn("google", { redirectTo: "/dashboard" })
                }}
              >
                <Button type="submit" className={GOOGLE_BTN_CLASS} size="lg">
                  <GoogleIcon />
                  {buttonLabel}
                </Button>
              </form>
            )}
            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              Signing in with Google also creates a new account if you don&apos;t have one yet.
            </p>

            <SignInOthers defaultOpen={errorKey === "CredentialsSignin"} />
          </div>

          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            Syncs with Health Connect, Oura, and more.
          </p>
          <p className="text-center text-[11px] text-muted-foreground">
            By signing in you agree to our{" "}
            <a href="/terms" className="underline underline-offset-2 hover:text-foreground">Terms</a>
            {" "}and{" "}
            <a href="/privacy" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</a>
          </p>
          <IosInstallLink variant="plain" />
        </div>
      </div>
    </div>
  )
}
