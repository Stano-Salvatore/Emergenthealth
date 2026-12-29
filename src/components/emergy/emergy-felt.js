// The felt plush Emergy: a Blender-made glTF (public/emergy/) driven by the
// same moods and gestures as the procedural model in emergy-model.js, which
// stays as the fallback when the file cannot be loaded.
//
// Every felt part shares one neutral baked atlas (fibre variation, ambient
// occlusion, normals, roughness). Moods are applied as tints over it.

import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { MOODS, poseEmergy } from "./emergy-model.js"

// Versioned name: the service worker serves this from cache first.
export const FELT_URL = "/emergy/emergy-felt-v1.glb"

// Dyed-wool versions of the mood colours. 'happy' is the original plush.
export const FELT_MOODS = {
  thriving:  { body: 0x8fc47a, band: 0x3f8a4c, gleam: 0xdcebc4, leaf: 0x6fa84a, stem: 0x4a7a3c, eyes: "open",    droop: 0,    blush: true },
  happy:     { body: 0xb0c894, band: 0x668c5e, gleam: 0xdfe6c6, leaf: 0x86a65e, stem: 0x5b7a48, eyes: "open",    droop: 0,    blush: true },
  okay:      { body: 0xf0d27e, band: 0xdcab48, gleam: 0xf8ecc8, leaf: 0x86a65e, stem: 0x5b7a48, eyes: "open",    droop: 0.08, blush: true },
  tired:     { body: 0xc9cbcd, band: 0x8b9098, gleam: 0xe6e7e8, leaf: 0x9a9ea4, stem: 0x73787f, eyes: "tired",   droop: 0.5,  blush: false },
  wilting:   { body: 0xeba9a2, band: 0xc9605a, gleam: 0xf8e0da, leaf: 0x8a9468, stem: 0x6a744e, eyes: "worried", droop: 0.4, blush: false },
  screaming: { body: 0xe07a6c, band: 0xb23a32, gleam: 0xf6d2c8, leaf: 0x8a9468, stem: 0x6a744e, eyes: "wide",    droop: 0,    blush: false },
}

const FIXED = { terracotta: 0xbe6d3d, soil: 0x76523a, "blush-rose": 0xd9a092 }
const THREAD = 0xf1e6cc
const GAIN = 1 / 0.78   // the baked atlas averages about 0.78 in linear light

// The plush is a little taller than the procedural Emergy, so it has its own framing.
export const FELT_FITS = {
  full: { w: 320, h: 400, cam: [1.3, 1.7, 4.0], target: [0, 0.84, 0] },
  icon: { w: 320, h: 320, cam: [1.05, 1.5, 3.3], target: [0, 0.83, 0] },
  // nav-sized slots: tighter, more frontal, so the face survives
  tiny: { w: 320, h: 320, cam: [0.7, 1.35, 3.25], target: [0, 0.83, 0] },
  bust: { w: 280, h: 280, cam: [0.7, 1.45, 2.3], target: [0, 1.14, 0] },
}

function feltMaterial(THREE, src) {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name, map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap,
    roughness: 1, metalness: 0, specularIntensity: 0.25,
    sheen: 0.8, sheenRoughness: 0.5, side: THREE.DoubleSide,
  })
  m.normalScale.set(0.45, 0.45)
  return m
}

function tint(mat, hex, white) {
  mat.color.setHex(hex)
  mat.sheenColor.copy(mat.color).lerp(white, 0.35)
  mat.color.multiplyScalar(GAIN)
}

export function adaptFelt(THREE, root) {
  const need = name => {
    const o = root.getObjectByName(name)
    if (!o) throw new Error("felt Emergy is missing " + name)
    return o
  }
  const white = new THREE.Color(0xffffff)
  const cream = new THREE.Color(THREAD)
  const mats = {}
  root.traverse(o => {
    if (!o.isMesh) return
    const src = o.material
    if (!mats[src.name]) {
      let m
      if (src.map) m = feltMaterial(THREE, src)
      else if (src.name === "eye-white") m = new THREE.MeshBasicMaterial({ name: src.name, color: 0xfff8ea })
      else m = new THREE.MeshStandardMaterial({
        name: src.name, color: src.color.clone(), metalness: 0,
        roughness: src.name === "eye-dark" ? 0.4 : 0.9, side: THREE.DoubleSide,
      })
      mats[src.name] = m
      src.dispose()
    }
    o.material = mats[src.name]
  })
  for (const [n, hex] of Object.entries(FIXED)) tint(mats[n], hex, white)
  const thread = (k, hex) => mats["thread-" + k].color.setHex(hex).lerp(cream, 0.32)
  thread("pot", FIXED.terracotta)

  const sides = ["left", "right"]
  const eyes = sides.map(s => need("eye-" + s))
  const eyeSets = {}
  for (const v of ["open", "tired", "worried", "wide"]) eyeSets[v] = sides.map(s => need(`eyes-${v}-${s}`))
  const arms = { left: need("arm-pivot-left"), right: need("arm-pivot-right") }
  arms.left.userData.rest = 0
  arms.right.userData.rest = 0
  const sprout = need("sprout")

  // Stand-in that poseEmergy drives, so both models share one choreography.
  const proxy = {
    him: new THREE.Object3D(), sprout: new THREE.Object3D(),
    arms: { left: new THREE.Object3D(), right: new THREE.Object3D() },
    eyes: { whites: [new THREE.Object3D(), new THREE.Object3D()], pupils: [new THREE.Object3D(), new THREE.Object3D()], glints: [{}, {}] },
    metrics: { headY: 0 },
  }
  proxy.arms.left.userData.rest = proxy.arms.right.userData.rest = 0

  const model = {
    group: root, him: need("emergy-body"), sprout, arms, eyes, proxy, mats, thread, white,
    leaves: sides.map(s => need("leaf-pivot-" + s)),
    mouths: { smile: need("mouth-smile"), flat: need("mouth-flat"), open: need("mouth-open") },
    blush: need("blush"), eyeSets,
    glints: sides.flatMap(s => Object.keys(eyeSets).map(v => need(`glint-${v}-${s}`))),
    restY: need("emergy-body").position.y, headY: sprout.position.y,
    mood: null,
  }
  return model
}

export function setFeltMood(model, mood) {
  const key = FELT_MOODS[mood] ? mood : "okay"
  if (model.mood === key) return
  model.mood = key
  const f = FELT_MOODS[key], M = model.mats
  tint(M.body, f.body, model.white)
  tint(M.band, f.band, model.white)
  tint(M.gleam, f.gleam, model.white)
  tint(M["leaf-green"], f.leaf, model.white)
  tint(M["stem-green"], f.stem, model.white)
  model.thread("body", f.body)
  model.thread("band", f.band)
  model.thread("leaf", f.leaf)
  M["thread-gleam"].color.setHex(f.band).lerp(M.gleam.sheenColor, 0.5)
  for (const [k, o] of Object.entries(model.mouths)) o.visible = k === MOODS[key].mouth
  for (const [k, set] of Object.entries(model.eyeSets)) for (const o of set) o.visible = k === f.eyes
  model.blush.visible = f.blush
}

export function poseFelt(model, mood, t, forced, tiny = false) {
  const key = FELT_MOODS[mood] ? mood : "okay"
  const g = forced ?? MOODS[key].gesture
  const p = model.proxy
  poseEmergy(p, key, t, forced)

  model.him.position.set(p.him.position.x, model.restY + p.him.position.y, p.him.position.z)
  model.him.rotation.copy(p.him.rotation)
  model.him.scale.copy(p.him.scale)

  // Plush arms already rest above horizontal, so swings are a bit shorter.
  const k = g === "wave" ? 0.8 : g === "shake" ? 1.15 : 1
  const upR = p.arms.right.rotation.z, upL = -p.arms.left.rotation.z
  // The procedural pose never drops below rest; these arms have room to sag.
  const sag = g === "sigh" ? -0.4 : 0
  model.arms.right.rotation.set(0, 0, sag + upR * k)
  model.arms.left.rotation.set(0, 0, -(sag + upL * k))

  const droop = FELT_MOODS[key].droop
  model.sprout.rotation.set(p.sprout.rotation.x * 0.7, 0, p.sprout.rotation.z * (g === "sigh" ? 0.25 : 1))
  model.sprout.position.y = model.headY + p.sprout.position.y
  model.leaves[0].rotation.set(0, 0, droop * 0.7)
  model.leaves[1].rotation.set(0, 0, -droop)

  const sy = p.eyes.whites[0].scale.y / 1.02
  const squash = g === "sigh" ? 0.55 + 0.45 * sy : sy
  const big = tiny ? 1.22 : 1
  for (const e of model.eyes) e.scale.set(big, squash * big, 1)
  for (const gl of model.glints) gl.visible = p.eyes.glints[0].visible
}

/** Soft, warm studio for felt: broad ambient light and a gentle key. */
export function makeFeltStudio(THREE, model, shadow) {
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a7a68, 1.9))
  const key = new THREE.DirectionalLight(0xfff2e0, 2.3); key.position.set(-1.6, 3.2, 3.4); scene.add(key)
  const fill = new THREE.DirectionalLight(0xf2f6ff, 0.6); fill.position.set(3, 1.2, 1.5); scene.add(fill)
  const rim = new THREE.DirectionalLight(0xfff4e4, 1.2); rim.position.set(1.5, 2.6, -3); scene.add(rim)
  if (shadow) {
    const s = shadow.clone()
    s.material = shadow.material.clone()
    s.material.opacity = 0.6
    s.scale.setScalar(0.72)
    s.position.set(0, 0.004, 0)
    scene.add(s)
  }
  scene.add(model.group)
  return scene
}

export async function loadFelt(THREE, url = FELT_URL) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)   // bundled inline, no CDN
  const gltf = await loader.loadAsync(url)
  return adaptFelt(THREE, gltf.scene)
}
