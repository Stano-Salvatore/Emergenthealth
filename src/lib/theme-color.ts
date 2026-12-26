/** Resolve a CSS colour to #RRGGBB for the Android status bar and theme-color. */
export function cssColorToHex(input: string): string | null {
  const s = input.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s)
  if (!rgb) return null
  return `#${[rgb[1], rgb[2], rgb[3]].map(n => Number(n).toString(16).padStart(2, "0")).join("")}`
}

export function readSurfaceHex(fallback: string): string {
  if (typeof document === "undefined") return fallback
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--background")
  return cssColorToHex(bg) ?? fallback
}

export function applyThemeColorMeta(color: string) {
  if (typeof document === "undefined") return
  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement("meta")
    meta.setAttribute("name", "theme-color")
    document.head.appendChild(meta)
  }
  meta.setAttribute("content", color)
}
