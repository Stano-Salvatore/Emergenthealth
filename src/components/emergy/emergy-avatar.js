// <emergy-avatar mood="okay" fit="icon" gesture="">  — the 3D mascot, mounted anywhere in the UI.
// One WebGL renderer is shared by every instance on the page and blitted into
// each element's own 2D canvas, so a nav button, a sidebar mark and a chat
// portrait cost one context between them.
//
// Copied from the design handoff (design/handoff/emergy-avatar.js) with one
// change: three.js comes from the npm bundle instead of a CDN import map.
// Client-only — import it from an effect, never at module scope of an SSR'd file.

import * as THREE from "three"
import { buildEmergy, setMood, poseEmergy, makeStudio, FITS } from "./emergy-model.js"

let bootCtx = null
const instances = new Set()

// One still per mood, in this order, shown while the felt model loads.
const POSTER_URL = "/emergy/emergy-felt-v1-poster.webp"
const POSTER_MOODS = ["thriving", "happy", "okay", "tired", "wilting", "screaming"]
const POSTER_PX = 160
const GIVE_UP_MS = 10000

function loadFeltInto(ctx) {
  ctx.state = "loading"          // loading -> felt | fallback
  ctx.poster = new Image()
  ctx.poster.onerror = () => { if (ctx.state === "loading") ctx.state = "fallback" }
  ctx.poster.src = POSTER_URL
  const giveUp = setTimeout(() => { if (ctx.state === "loading") ctx.state = "fallback" }, GIVE_UP_MS)
  import("./emergy-felt.js").then(async felt => {
    const model = await felt.loadFelt(THREE)
    const scene = felt.makeFeltStudio(THREE, model, ctx.scene.getObjectByName("ground-shadow"))
    clearTimeout(giveUp)
    Object.assign(ctx, { felt, model, scene, state: "felt", lastFit: null })
  }).catch(err => {
    clearTimeout(giveUp)
    ctx.state = "fallback"
    console.warn("Emergy: using the built-in model", err)
  })
}

function boot() {
  const off = document.createElement("canvas")
  const renderer = new THREE.WebGLRenderer({ canvas: off, antialias: true, alpha: true })
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const model = buildEmergy(THREE)
  const scene = makeStudio(THREE, model)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40)

  const ctx = { renderer, off, scene, camera, model, lastFit: null, felt: null }
  loadFeltInto(ctx)
  const t0 = performance.now()
  let last = 0
  function tick(now) {
    requestAnimationFrame(tick)
    if (instances.size === 0) return
    if (now - last < 33) return          // ~30fps is plenty for a mascot
    last = now
    const t = (now - t0) / 1000
    // render fit-by-fit so the renderer resizes a few times per frame, not per slot
    for (const fit of ["full", "icon", "bust"]) {
      for (const el of instances) if (el._fit === fit && el._visible) el._draw(ctx, t)
    }
  }
  requestAnimationFrame(tick)
  return ctx
}

class EmergyAvatarElement extends HTMLElement {
  static observedAttributes = ["mood", "fit", "gesture"]

  connectedCallback() {
    if (!this._canvas) {
      // fill whatever box the host gives us; square if the host has no height
      this.style.display = "block"
      if (!this.style.width) this.style.width = "100%"
      if (!this.style.height) this.style.height = "100%"
      this._canvas = document.createElement("canvas")
      this._canvas.style.cssText = "display:block;width:100%;height:100%"
      this._ctx2d = this._canvas.getContext("2d")
      this.appendChild(this._canvas)
      this._ro = new ResizeObserver(() => this._resize())
      this._ro.observe(this)
      this._io = new IntersectionObserver(es => { this._visible = es.some(e => e.isIntersecting) }, { rootMargin: "120px" })
      this._io.observe(this)
    }
    this._visible = true
    this._resize()
    instances.add(this)
    bootCtx ??= boot()
  }

  disconnectedCallback() { instances.delete(this) }

  attributeChangedCallback() { /* read live in _draw */ }

  get _fit() { const f = this.getAttribute("fit"); return f === "full" || f === "icon" || f === "bust" ? f : "icon" }

  _resize() {
    const r = this.getBoundingClientRect()
    const cssW = r.width || 40
    const cssH = r.height > cssW * 0.6 ? r.height : cssW    // hosts that don't set a height get a square
    const w = Math.max(8, Math.round(cssW * 2))
    const h = Math.max(8, Math.round(cssH * 2))
    if (r.height < cssW * 0.6) this.style.aspectRatio = "1 / 1"
    if (this._canvas.width !== w) this._canvas.width = w
    if (this._canvas.height !== h) this._canvas.height = h
  }

  /** Play a one-off gesture (default 4.4s for a wave, 6.2s for a sigh). */
  play(gesture, ms) {
    this._forced = gesture
    this._forcedUntil = performance.now() + (ms ?? (gesture === "sigh" ? 6400 : 4600))
  }

  _draw(ctx, t) {
    const { renderer, camera, off, scene, model, felt } = ctx
    const mood = this.getAttribute("mood") || "okay"
    if (ctx.state === "loading") {
      const c = this._canvas, img = ctx.poster
      if (!img.complete || !img.naturalWidth) return
      const i = POSTER_MOODS.indexOf(POSTER_MOODS.includes(mood) ? mood : "okay")
      const d = Math.min(c.width, c.height)
      this._ctx2d.clearRect(0, 0, c.width, c.height)
      this._ctx2d.drawImage(img, i * POSTER_PX, 0, POSTER_PX, POSTER_PX, (c.width - d) / 2, (c.height - d) / 2, d, d)
      return
    }
    // slots of 44 CSS px or less (nav icons, incl. the raised 40px centre tab) get a tighter framing
    const tiny = !!felt && this._fit === "icon" && this._canvas.width <= 88
    const fit = tiny ? "tiny" : this._fit
    const f = felt ? felt.FELT_FITS[fit] : FITS[fit]
    if (ctx.lastFit !== fit) {
      renderer.setSize(f.w, f.h, false)
      camera.aspect = f.w / f.h
      camera.position.set(...f.cam)
      camera.lookAt(...f.target)
      camera.updateProjectionMatrix()
      ctx.lastFit = fit
    }
    const forced = this._forcedUntil > performance.now() ? this._forced : (this.getAttribute("gesture") || null)
    if (felt) {
      felt.setFeltMood(model, mood)
      felt.poseFelt(model, mood, t, forced, tiny)
    } else {
      setMood(model, mood)
      poseEmergy(model, mood, t, forced)
    }
    renderer.render(scene, camera)
    const c = this._canvas
    this._ctx2d.clearRect(0, 0, c.width, c.height)
    const s = Math.min(c.width / f.w, c.height / f.h)
    const dw = f.w * s, dh = f.h * s
    this._ctx2d.drawImage(off, 0, 0, f.w, f.h, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh)
  }
}

if (typeof window !== "undefined" && !customElements.get("emergy-avatar")) {
  customElements.define("emergy-avatar", EmergyAvatarElement)
}

/** Make every mascot on the page wave (or sigh). */
export function emergyPlay(gesture, ms) { for (const el of instances) el.play(gesture, ms) }
