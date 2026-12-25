"use client"

import { useSyncExternalStore } from "react"

/** Fired after ThemeSwitcher writes `ui_style`, so every reader updates together. */
export const UI_STYLE_EVENT = "eh-ui-style"

export const CRAFTED_NAV = [
  "/dashboard",
  "/dashboard/health",
  "/dashboard/chat",
  "/dashboard/intake",
  "/dashboard/insights",
] as const

export const ORIGINAL_NAV = [
  "/dashboard",
  "/dashboard/intake",
  "/dashboard/chat",
  "/dashboard/habits",
  "/dashboard/settings",
] as const

function readUiStyle(): string {
  try {
    return localStorage.getItem("ui_style") ?? "original"
  } catch {
    return "original"
  }
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener(UI_STYLE_EVENT, onStoreChange)
  window.addEventListener("storage", onStoreChange)
  return () => {
    window.removeEventListener(UI_STYLE_EVENT, onStoreChange)
    window.removeEventListener("storage", onStoreChange)
  }
}

export function useUiStyle(): string {
  return useSyncExternalStore(subscribe, readUiStyle, () => "original")
}

export function useIsCrafted(): boolean {
  return useUiStyle() === "crafted"
}

export function applyUiStyleAttribute(id: string) {
  if (id === "original") document.documentElement.removeAttribute("data-ui")
  else document.documentElement.setAttribute("data-ui", id)
  window.dispatchEvent(new Event(UI_STYLE_EVENT))
}

export function toggleSidebar() {
  window.dispatchEvent(new Event("eh-toggle-sidebar"))
}
