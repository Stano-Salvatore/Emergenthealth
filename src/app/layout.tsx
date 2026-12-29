import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono, Bricolage_Grotesque, Baloo_2, Nunito } from "next/font/google"
import "./globals.css"
import { cookies } from "next/headers"
import { SessionProvider } from "next-auth/react"
import { ThemeProvider } from "next-themes"
import { ServiceWorkerRegistration } from "@/components/layout/ServiceWorkerRegistration"
import { StaleChunkRecovery } from "@/components/layout/StaleChunkRecovery"
import { DeviceWidthCapture } from "@/components/layout/DeviceWidthCapture"
import { StatusBarController } from "@/components/layout/StatusBarController"
import { LegalFooter } from "@/components/layout/LegalFooter"
import { Analytics } from "@vercel/analytics/next"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

// Display face for headings and hero figures. Geist stays for prose and data
// (its tabular numerals carry every chart and table); Bricolage carries the
// app's voice — the difference between a dashboard template and a product.
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
})

// The Sunny theme's heading face (globals.css scopes it to data-theme="sunny");
// every other theme keeps Bricolage.
const baloo = Baloo_2({
  variable: "--font-baloo",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
})

// Prose face for the soft UI styles (Sunny, Clay, Pillow — see data-ui in
// globals.css); everything else keeps Geist.
const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
})

function appOrigin(): URL | undefined {
  const raw = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "").trim()
  if (!raw) return undefined
  try {
    return new URL(raw)
  } catch {
    return undefined
  }
}

export const metadata: Metadata = {
  // Absolute URLs for link previews and icons. Unset, Next falls back to
  // localhost and warns on every build.
  metadataBase: appOrigin(),
  title: {
    default: "Emergenthealth — Your health, finally in one place",
    template: "%s | Emergenthealth",
  },
  description: "Connect your wearables, apps, and habits. Oura Ring, Health Connect, Strava, Google Calendar and more — all in one beautiful dashboard.",
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    siteName: "Emergenthealth",
    title: "Emergenthealth — Your health, finally in one place",
    description: "Connect your wearables, apps, and habits. See patterns you'd never notice alone.",
    url: "https://emergenthealth.app",
    images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Emergenthealth — Your health, finally in one place",
    description: "Connect your wearables, apps, and habits. See patterns you'd never notice alone.",
    images: ["/opengraph-image"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Emergenthealth",
  },
  keywords: ["health dashboard", "oura ring", "habit tracking", "health analytics", "health connect", "strava", "sleep tracking"],
  other: {
    "mobile-web-app-capable": "yes",
    // iOS before 16.4 opens a Home Screen app full screen only with this tag;
    // newer iOS reads the manifest's display instead. Harmless elsewhere.
    "apple-mobile-web-app-capable": "yes",
  },
}

// Rendered server-side from a cookie so the viewport <meta> is CORRECT in the
// very first bytes of HTML. Android WebView computes its zoom-to-fit
// ("initial-scale") once, from whatever viewport meta is present at first
// paint — a client-side mutation afterward can widen the layout (CSS
// breakpoints pick it up) but can't retroactively change the scale already
// locked in. See src/lib/display-scale.ts for the full story.
export async function generateViewport(): Promise<Viewport> {
  const store = await cookies()
  const rawZoom = store.get("display_zoom")?.value
  const scale = rawZoom ? parseFloat(rawZoom) : 1
  const zoom = !scale || Number.isNaN(scale) || scale <= 0 ? 1 : scale

  // Midnight is the default theme; the pre-paint script below replaces this
  // with the active surface as soon as localStorage is readable. Indigo
  // (#4f46e5) used to sit here and Android painted a status bar that matched
  // neither Warm Cream nor Matte Dark.
  const themeColor = "#09090f"

  if (zoom > 0.999 && zoom < 1.001) {
    return { themeColor, width: "device-width", initialScale: 1, viewportFit: "cover" }
  }

  const rawWidth = store.get("device_width_css")?.value
  const deviceWidth = rawWidth ? parseInt(rawWidth, 10) : 400
  const width = Math.round((Number.isNaN(deviceWidth) || deviceWidth <= 0 ? 400 : deviceWidth) / zoom)

  return { themeColor, width, initialScale: zoom, viewportFit: "cover" }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} ${baloo.variable} ${nunito.variable} h-full`} suppressHydrationWarning>
      <head>
        {/* Apply saved accent + base theme before paint to avoid flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{const a=localStorage.getItem('accent');if(a&&a!=='indigo')document.documentElement.setAttribute('data-accent',a);const t=localStorage.getItem('base_theme');if(t&&t!=='midnight'&&t!=='light')document.documentElement.setAttribute('data-theme',t);const u=localStorage.getItem('ui_style')||'crafted';if(u&&u!=='original')document.documentElement.setAttribute('data-ui',u);const light=t==='light'||t==='sunny'||t==='blossom'||t==='sage'||t==='paper'||t==='lilac'||t==='sand'||t==='mint';let c=light?'#f5f5fb':'#09090f';if(u==='crafted')c=light?'#FAF3EA':'#0E0E0F';document.documentElement.style.background=c;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',c);}catch(e){}`,
          }}
        />
      </head>
      <body className="h-full antialiased bg-background text-foreground">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
          <SessionProvider>{children}</SessionProvider>
        </ThemeProvider>
        <ServiceWorkerRegistration />
        <StaleChunkRecovery />
        <DeviceWidthCapture />
        <StatusBarController />
        {/* Vercel's own analytics endpoint exists only on Vercel; self-hosted, it would 404 on every page. */}
        {process.env.VERCEL ? <Analytics /> : null}
        <LegalFooter />
      </body>
    </html>
  )
}
