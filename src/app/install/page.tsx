import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft, Bell, Check, Compass, HeartPulse, MapPin, Share, SquarePlus, Smartphone } from "lucide-react"

export const metadata: Metadata = {
  title: "Install on iPhone",
  description: "Add Emergenthealth to your iPhone Home Screen from Safari.",
}

const STEPS: { icon: typeof Share; title: string; body: string }[] = [
  {
    icon: Compass,
    title: "Open this site in Safari",
    body: "Adding to the Home Screen works from Safari. If you opened the link inside another app, open it in Safari first.",
  },
  {
    icon: Share,
    title: "Tap Share",
    body: "The Share button is the square with an arrow pointing up. It sits at the bottom of the screen, or in the menu behind the three dots on newer iPhones.",
  },
  {
    icon: SquarePlus,
    title: "Tap Add to Home Screen",
    body: "Scroll down the list if you don't see it. Keep \"Open as Web App\" switched on if your iPhone shows that option.",
  },
  {
    icon: Check,
    title: "Tap Add",
    body: "Emergenthealth appears on your Home Screen with its own icon and opens full screen, like any other app.",
  },
  {
    icon: Smartphone,
    title: "Open it from the Home Screen and sign in",
    body: "The Home Screen app keeps its own sign-in, so sign in once more there, even if you were signed in inside Safari.",
  },
]

const NOTES: { icon: typeof Bell; text: string }[] = [
  { icon: Bell, text: "Notifications on iPhone only work after the app is on your Home Screen (iOS 16.4 or newer). Turn them on in Settings, under Notifications." },
  { icon: HeartPulse, text: "Apple Health can send data through the Apple Health shortcut in Settings, under Health & Wearables." },
  { icon: MapPin, text: "An iPhone web app can't track your location in the background. Check in at places yourself, or import your location history." },
]

export default function InstallPage() {
  return (
    <main className="min-h-dvh bg-background text-foreground px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-md">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to app
        </Link>

        <div className="mt-4 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/emergy-192.png" alt="" className="h-12 w-12 rounded-xl" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Install on iPhone</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Put Emergenthealth on your Home Screen. No App Store needed.</p>
          </div>
        </div>

        <ol className="mt-6 space-y-3">
          {STEPS.map((step, i) => {
            const Icon = step.icon
            return (
              <li key={step.title} className="flex gap-3 rounded-2xl border border-border bg-card p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary/60 text-foreground">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    <span className="text-muted-foreground tabular-nums mr-1.5">{i + 1}</span>
                    {step.title}
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground mt-1">{step.body}</p>
                </div>
              </li>
            )
          })}
        </ol>

        <section className="mt-6 rounded-2xl border border-border bg-card p-4">
          <h2 className="text-sm font-medium">Good to know</h2>
          <ul className="mt-3 space-y-3">
            {NOTES.map((n) => {
              const Icon = n.icon
              return (
                <li key={n.text} className="flex gap-2.5 text-xs leading-relaxed text-muted-foreground">
                  <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{n.text}</span>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </main>
  )
}
