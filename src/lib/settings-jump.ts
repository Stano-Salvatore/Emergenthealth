/** Fired when a Settings jump targets the hash that is already in the URL. */
export const SETTINGS_JUMP_EVENT = "eh-settings-jump"

/**
 * Open the Settings card a hash names, even when that hash is already set.
 *
 * A second click on the same At a glance row used to do nothing: the browser
 * only fires `hashchange` when the hash actually changes, so closing the
 * section and tapping the row again left it shut.
 */
export function jumpToSettings(href: string) {
  if (typeof window === "undefined") return
  if (href.startsWith("/") && !href.startsWith("/#")) {
    window.location.assign(href)
    return
  }
  const id = href.replace(/^#/, "")
  if (!id) return
  if (window.location.hash.slice(1) === id) {
    window.dispatchEvent(new CustomEvent(SETTINGS_JUMP_EVENT, { detail: id }))
    return
  }
  window.location.hash = id
}
