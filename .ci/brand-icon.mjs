// The Emergenthealth mark, in one place: the felt plush Emergy.
//
// The same artwork ends up in several shapes with different rules:
//
//   PWA icon            rounded square, drawn by us       (public/icons)
//   Play listing icon   square, Play rounds the corners   (play-store/assets)
//   Adaptive launcher   two layers, outer 18dp croppable  (mipmap-anydpi-v26)
//   Themed launcher     single-colour silhouette          (monochrome layer)
//   Notification        white silhouette on transparency  (ic_stat_emergy)
//
// The colour artwork is a front-facing Blender render of the plush. The
// silhouette is drawn by hand, because a traced render turns to mush at 24dp.

import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

export const BG_FROM = "#fdf6ea"
export const BG_TO = "#ecd9bd"
export const ACCENT = "#be6d3d"   // Emergy's pot; also the notification tint

const MASTER = join(dirname(fileURLToPath(import.meta.url)), "..", "assets-src/emergy/emergy-front.png")
const VIEW = 1024
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }

const svg = (body, defs = "", view = `0 0 ${VIEW} ${VIEW}`) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" width="${VIEW}" height="${VIEW}"><defs>${defs}</defs>${body}</svg>`

const background = () => svg(
  `<rect width="${VIEW}" height="${VIEW}" fill="url(#bg)"/>`,
  `<radialGradient id="bg" cx="50%" cy="40%" r="75%"><stop offset="0%" stop-color="${BG_FROM}"/><stop offset="100%" stop-color="${BG_TO}"/></radialGradient>`,
)
const png = img => img.png({ compressionLevel: 9 }).toBuffer()
const raster = (markup, size) => sharp(Buffer.from(markup)).resize(size, size).png().toBuffer()

/** Emergy alone on a transparent square, his height `fill` of the canvas. */
export async function emergyArt(size, fill = 0.96) {
  const box = Math.round(size * fill)
  const art = await sharp(MASTER).resize(box, box, { fit: "contain", background: CLEAR }).png().toBuffer()
  const off = Math.round((size - box) / 2)
  return png(sharp({ create: { width: size, height: size, channels: 4, background: CLEAR } })
    .composite([{ input: art, left: off, top: off }]))
}

/**
 * The full icon. `radius` is a fraction of the edge: 0 is the full-bleed
 * square Play and iOS want, 0.5 is a circle. `fill` is Emergy's height.
 */
export async function squareIcon(size, { radius = 0, fill = 0.8 } = {}) {
  const full = await sharp(await raster(background(), size))
    .composite([{ input: await emergyArt(size, fill) }]).png().toBuffer()
  if (!radius) return png(sharp(full).flatten({ background: BG_FROM }))
  const mask = await raster(svg(`<rect width="${VIEW}" height="${VIEW}" rx="${radius * VIEW}" fill="#fff"/>`), size)
  return png(sharp(full).composite([{ input: mask, blend: "dest-in" }]))
}

// Adaptive-icon background layer: colour only, no artwork.
export const adaptiveBackground = size => png(sharp(Buffer.from(background())).resize(size, size))

// Adaptive foreground: 108dp canvas, central 72dp visible, 66dp safe circle.
// 0.58 of 108dp is about 63dp tall, which keeps leaves and pot inside a circle.
export const adaptiveForeground = size => emergyArt(size, 0.58)

// ── Silhouette ────────────────────────────────────────────────────────────
// Drawn on a 24-unit grid, the size of a status-bar icon. Gaps are at least
// one unit so they survive at mdpi, and the eyes are holes.
const SILHOUETTE =
  '<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><g fill="#fff">' +
  '<rect x="11.1" y="2.6" width="1.8" height="5"/>' +
  '<ellipse cx="8.6" cy="3.3" rx="3.3" ry="1.75" transform="rotate(14 8.6 3.3)"/>' +
  '<ellipse cx="15.4" cy="2.7" rx="3.3" ry="1.75" transform="rotate(-14 15.4 2.7)"/>' +
  '<rect x="2.2" y="9.6" width="5" height="2.6" rx="1.3" transform="rotate(24 4.7 10.9)"/>' +
  '<rect x="16.8" y="9.6" width="5" height="2.6" rx="1.3" transform="rotate(-24 19.3 10.9)"/>' +
  '<path d="M6 15V10.6Q6 6.6 10 6.6H14Q18 6.6 18 10.6V15Z"/>' +
  '<rect x="4.6" y="15.6" width="14.8" height="2.6" rx="1.2"/>' +
  '<path d="M6 18H18L16.9 22.2Q16.6 23 15.8 23H8.2Q7.4 23 7.1 22.2Z"/>' +
  '</g><g fill="#000"><rect x="0" y="14.5" width="24" height="1.1"/>' +
  '<ellipse cx="9.7" cy="11.4" rx="1.25" ry="1.5"/><ellipse cx="14.3" cy="11.4" rx="1.25" ry="1.5"/>' +
  '</g></mask><rect width="24" height="24" fill="#fff" mask="url(#m)"/>'

// Notification small icon: Android keeps only the alpha.
export const emergySilhouette = () => svg(SILHOUETTE, "", "0 0 24 24")

// Themed-icon layer (Android 13+), the same silhouette inside the safe zone.
export const monochromeForeground = () => svg(SILHOUETTE, "", "-9 -9 42 42")
