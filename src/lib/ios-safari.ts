// Who is holding an iPhone (or iPad) in Safari, as opposed to the Android app,
// a desktop browser, or another iOS browser.
//
// Used to decide whether to offer the "Install on iPhone" help. iPadOS asks
// for the desktop site by default and reports itself as a Mac, so touch points
// give it away (same rule as lib/web-push). Other iOS browsers (Chrome,
// Firefox, Edge) are left out: the task is Safari's Share menu.

export function isIosSafariUa(ua: string, maxTouchPoints = 0): boolean {
  const apple = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && maxTouchPoints > 1)
  if (!apple) return false
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//i.test(ua)) return false
  return /safari/i.test(ua)
}

/** Client-side check. False on the server. */
export function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false
  try {
    return isIosSafariUa(navigator.userAgent, navigator.maxTouchPoints ?? 0)
  } catch {
    return false
  }
}

/** Opened from the Home Screen (standalone), not in a Safari tab. */
export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true
      || window.matchMedia("(display-mode: standalone)").matches
  } catch {
    return false
  }
}
