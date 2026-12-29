// Regenerates the committed web icons from .ci/brand-icon.mjs.
//   node .ci/generate-web-icons.mjs
import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { squareIcon, emergyArt, emergySilhouette } from "./brand-icon.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const out = (p, buf) => { writeFileSync(join(root, p), buf); console.log("✓ " + p) }

for (const s of [192, 512]) {
  // The old names stay filled in for anything that still points at them.
  const any = await squareIcon(s, { radius: 0.22, fill: 0.82 })
  // maskable icons keep everything inside the central 80% circle
  const maskable = await squareIcon(s, { fill: 0.7 })
  for (const n of ["emergy", "icon"]) {
    out(`public/icons/${n}-${s}.png`, any)
    out(`public/icons/${n}-${s}-maskable.png`, maskable)
  }
}
out("public/icons/emergy-notify.png", await emergyArt(192))
out("public/icons/emergy-badge.png", await sharp(Buffer.from(emergySilhouette())).resize(96, 96).png().toBuffer())
out("src/app/apple-icon.png", await squareIcon(180, { fill: 0.84 }))
out("src/app/icon.png", await emergyArt(64, 1))

// favicon.ico holding PNG frames
const sizes = [16, 32, 48]
const frames = await Promise.all(sizes.map(s => emergyArt(s, 1)))
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
let offset = head.length
frames.forEach((f, i) => {
  const e = 6 + 16 * i
  head[e] = head[e + 1] = sizes[i]
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6)
  head.writeUInt32LE(f.length, e + 8); head.writeUInt32LE(offset, e + 12)
  offset += f.length
})
out("src/app/favicon.ico", Buffer.concat([head, ...frames]))
