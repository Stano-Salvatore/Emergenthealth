import { describe, it, expect } from "vitest"
import { readFileSync, statSync } from "node:fs"
import { MOODS } from "@/components/emergy/emergy-model.js"
import { FELT_MOODS, FELT_URL } from "@/components/emergy/emergy-felt.js"

const file = "public" + FELT_URL
const buf = readFileSync(file)
const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"))
type Node = { name: string; children?: number[] }
const nodes: Node[] = gltf.nodes
const names = new Set(nodes.map(n => n.name))
const kids = (name: string) => (nodes.find(n => n.name === name)?.children ?? []).map(i => nodes[i].name)

describe("felt Emergy asset", () => {
  it("stays small enough for a phone", () => {
    expect(statSync(file).size).toBeLessThan(1_000_000)
  })

  it("covers every mood with a mouth and a pair of eyes", () => {
    expect(Object.keys(FELT_MOODS).sort()).toEqual(Object.keys(MOODS).sort())
    for (const [mood, f] of Object.entries(FELT_MOODS)) {
      expect(names).toContain("mouth-" + MOODS[mood as keyof typeof MOODS].mouth)
      for (const s of ["left", "right"]) expect(names).toContain(`eyes-${f.eyes}-${s}`)
    }
  })

  it("keeps stitches on the parts that move", () => {
    for (const s of ["left", "right"]) {
      expect(kids("arm-pivot-" + s)).toEqual(expect.arrayContaining(["arm-" + s, "stitches-arm-" + s]))
      expect(kids("leaf-pivot-" + s)).toEqual(expect.arrayContaining(["leaf-" + s, "stitches-leaf-" + s]))
    }
  })

  it("has separate materials to recolour", () => {
    const mats = gltf.materials.map((m: { name: string }) => m.name)
    expect(mats).toEqual(expect.arrayContaining(["body", "band", "gleam", "leaf-green", "stem-green"]))
  })

  it("fronts the chat head and notifications", () => {
    const gen = readFileSync(".ci/generate-android-icons.mjs", "utf8")
    for (const r of ["ic_emergy_large", "ic_stat_emergy", "emergy_accent"]) expect(gen).toContain(r)
    expect(readFileSync("android-widget/EmergyHeadService.java", "utf8")).toContain("setImageResource(R.drawable.ic_emergy_large)")
    const cap = readFileSync("capacitor.config.ts", "utf8")
    expect(cap).toContain("smallIcon: 'ic_stat_emergy'")
    expect(cap).toContain("iconColor: '#be6d3d'")
    expect(readFileSync(".ci/customize-android.py", "utf8")).toContain("default_notification_icon")
  })

  it("has every icon the manifest and service worker name", () => {
    for (const f of ["public/manifest.json", "public/sw.js"]) {
      const refs = readFileSync(f, "utf8").match(/\/icons\/[\w-]+\.png/g) ?? []
      expect(refs.length).toBeGreaterThan(0)
      for (const r of refs) expect(statSync("public" + r).size).toBeGreaterThan(0)
    }
  })
})
