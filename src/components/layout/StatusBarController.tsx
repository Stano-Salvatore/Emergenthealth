"use client"

import { useEffect } from "react"
import { LIGHT_THEMES } from "@/lib/theme-mode"
import { UI_STYLE_EVENT } from "@/lib/ui-style"
import { applyThemeColorMeta, readSurfaceHex } from "@/lib/theme-color"

/* eslint-disable @typescript-eslint/no-explicit-any */

// Keeps the app's content from colliding with the Android system status bar
// (clock, signal, battery, notifications). Native-only — the status-bar plugin
// is dynamically imported so nothing loads or runs on the web build.
//
// We deliberately do NOT hide the status bar. On modern Android (targetSdk 35+)
// edge-to-edge is forced by the system and StatusBar.hide() is unreliable — the
// bar reappears and overlaps the UI (the sidebar was rendering underneath the
// clock/wifi icons). Instead we:
//   1. Ask the system to lay the WebView out BELOW the bar (overlay: false).
//   2. Colour the bar to match the app so it blends in.
//   3. Pick light/dark icons based on the active theme.
// A matching set of `env(safe-area-inset-top)` paddings in the layout handles
// the case where the OS forces edge-to-edge anyway (then the inset is non-zero
// and content is padded down; when overlay:false is honoured the inset is 0 and
// nothing is double-spaced).
//
// theme-color is also kept in sync on the web: Android Chrome and the Capacitor
// WebView both read it, and a leftover indigo (#4f46e5) or the browser default
// white is what made Warm Cream and Matte Dark look like a bright strip.

function isLightSurface(): boolean {
  const theme = document.documentElement.getAttribute("data-theme")
  return (
    document.documentElement.classList.contains("light") ||
    LIGHT_THEMES.has(theme ?? "")
  )
}

function applySurfaceChrome() {
  const isLight = isLightSurface()
  const fallback = isLight ? "#f5f5fb" : "#09090f"
  const barColor = readSurfaceHex(fallback)
  applyThemeColorMeta(barColor)
  document.documentElement.style.background = barColor

  const cap = (window as any).Capacitor
  if (!cap?.isNativePlatform?.()) return

  import("@capacitor/status-bar")
    .then(({ StatusBar, Style }) => {
      StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {})
      StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark }).catch(() => {})
      StatusBar.setBackgroundColor({ color: barColor }).catch(() => {})
      StatusBar.show().catch(() => {})
    })
    .catch(() => {})
}

export function StatusBarController() {
  useEffect(() => {
    applySurfaceChrome()

    const obs = new MutationObserver(() => applySurfaceChrome())
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "data-ui", "data-accent"],
    })
    window.addEventListener(UI_STYLE_EVENT, applySurfaceChrome)
    window.addEventListener("storage", applySurfaceChrome)
    return () => {
      obs.disconnect()
      window.removeEventListener(UI_STYLE_EVENT, applySurfaceChrome)
      window.removeEventListener("storage", applySurfaceChrome)
    }
  }, [])

  return null
}
