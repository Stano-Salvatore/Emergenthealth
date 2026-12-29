import { redirect } from "next/navigation"
import { EmergyPortrait } from "@/components/emergy/EmergyPortrait"

// Chrome Custom Tab opens this URL. When an auth_key is present we immediately
// redirect to the Route Handler that initiates Google OAuth via a plain HTTP
// response (not a Server Action), so Set-Cookie headers reach Chrome's cookie
// jar correctly. Without a key the Custom Tab was opened by hand, so a Crafted
// card explains how to start from the app.
export default async function MobileSignIn({
  searchParams,
}: {
  searchParams: Promise<{ auth_key?: string }>
}) {
  const sp = await searchParams
  const authKey = sp.auth_key ?? ""
  if (authKey) {
    redirect(`/api/mobile-auth-start?auth_key=${encodeURIComponent(authKey)}`)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
        <div className="flex justify-center">
          <EmergyPortrait size={56} />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">Sign in from the app</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          This page finishes Google sign-in for the Emergenthealth Android app.
          Open the app and tap Continue with Google to start.
        </p>
        <a
          href="/signin"
          className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-border bg-background text-sm font-semibold text-foreground"
        >
          Back to sign in
        </a>
      </div>
    </div>
  )
}
