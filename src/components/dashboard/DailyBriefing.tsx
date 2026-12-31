"use client"

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react"
import { RefreshCw } from "lucide-react"
import { generatedLabel } from "@/lib/generated-label"
import { EmergyAvatar, playEmergyGesture } from "@/components/emergy/EmergyAvatar"
import { useEmergyState } from "@/lib/emergy-store"
import { ChatMarkdown } from "@/components/emergy/ChatMarkdown"
import { waitForPhoneDrain } from "@/lib/native/phone-uploads"

type BriefingState =
  | { status: "loading" }
  | { status: "loaded"; briefing: string; generatedAt: string; staleFrom: string | null }
  | { status: "empty" }
  | { status: "unavailable" }

const BRIEF_CACHE = "eh_brief_cache"

function readCachedBrief(): { briefing: string; generatedAt: string } | null {
  try {
    const raw = localStorage.getItem(BRIEF_CACHE)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { briefing?: string; generatedAt?: string }
    return parsed.briefing ? { briefing: parsed.briefing, generatedAt: parsed.generatedAt ?? "" } : null
  } catch {
    return null
  }
}

function writeCachedBrief(briefing: string, generatedAt: string) {
  try { localStorage.setItem(BRIEF_CACHE, JSON.stringify({ briefing, generatedAt })) } catch { /* */ }
}

/**
 * `empty` and `unavailable` are different answers and used not to be.
 *
 * Every failure — a 503 with no API key, a model call that fell over because
 * the credit ran out, a dropped connection — collapsed into `empty`, and
 * `empty` renders nothing. So the headline feature of the dashboard would one
 * day simply not be there, with no message, and the only account of why lived
 * in a server log.
 *
 * `empty` still means what it says: the server answered, and there was
 * nothing to write. That renders nothing, and should.
 */
async function loadBriefing(force: boolean): Promise<BriefingState> {
  try {
    const res = await fetch(force ? "/api/briefing?force=1" : "/api/briefing", { cache: "no-store" })
    if (!res.ok) {
      const cached = typeof window !== "undefined" ? readCachedBrief() : null
      if (cached) return { status: "loaded", briefing: cached.briefing, generatedAt: cached.generatedAt, staleFrom: "saved" }
      return { status: "unavailable" }
    }
    const data = await res.json() as { briefing?: string; generatedAt?: string; stale?: boolean; period?: string }
    if (!data.briefing) return { status: "empty" }
    const generatedAt = data.generatedAt ?? new Date().toISOString()
    writeCachedBrief(data.briefing, generatedAt)
    return {
      status: "loaded",
      briefing: data.briefing,
      generatedAt,
      // The server serves an out-of-date brief rather than nothing when it
      // cannot write a new one. At 19:00 that was the morning's "the day is
      // ahead…" under a plain timestamp, reading as current.
      staleFrom: data.stale ? (data.period ?? "") : null,
    }
  } catch {
    const cached = typeof window !== "undefined" ? readCachedBrief() : null
    if (cached) {
      return { status: "loaded", briefing: cached.briefing, generatedAt: cached.generatedAt, staleFrom: "saved" }
    }
    return { status: "unavailable" }
  }
}


/**
 * The daily briefing, spoken by Emergy.
 *
 * This is the one briefing component — the dashboard and the Brief page both
 * render it, so the brief can never look or behave differently between them.
 * It reads as a chat bubble from the mascot rather than an anonymous italic
 * quote, because that is what it is: the same voice that answers in the chat,
 * getting the first word of the day in. His face carries his current mood.
 */
export function DailyBriefing({ layout = "bubble" }: { layout?: "bubble" | "crafted" }) {
  const [state, setState] = useState<BriefingState>({ status: "loading" })
  const [refreshing, setRefreshing] = useState(false)
  const mood = useEmergyState()

  // Every state update lands after an await, and `cancelled` drops the answer
  // if the component goes away first — the load lives in the effect rather
  // than in a callback the effect invokes, so nothing renders twice on mount.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      // On the phone, last night may still be sitting in the Sleep API's
      // buffer: NativeBridge mounts after this component, so without the
      // wait the brief is generated — and cached — before the drain begins.
      await waitForPhoneDrain()
      if (cancelled) return
      const next = await loadBriefing(false)
      if (!cancelled) setState(next)
    })()

    // Coming back to the app is when a check-in or the ring's night has
    // usually just landed. The server regenerates once when either arrives
    // and otherwise answers from its cache, so asking again is cheap; a
    // failed ask keeps the brief already on screen.
    //
    // The first foreground of a new day writes that day's brief, so it waits
    // for the drain NativeBridge starts on the same event. This listener was
    // added first and runs first: the timeout lets NativeBridge's run, and
    // the wait then holds for the drain it began.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      void (async () => {
        await new Promise(resolve => setTimeout(resolve, 0))
        await waitForPhoneDrain()
        const next = await loadBriefing(false)
        if (!cancelled && next.status === "loaded") setState(next)
      })()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  async function handleRefresh() {
    setRefreshing(true)
    setState({ status: "loading" })
    setState(await loadBriefing(true))
    setRefreshing(false)
  }

  if (state.status === "loading") {
    if (layout === "crafted") {
      return (
        <div className="relative mt-[78px] rounded-[24px] bg-card px-[18px] pt-[28px] pb-[14px]">
          <div className="space-y-2">
            <div className="h-3 rounded bg-secondary/80 w-11/12 animate-pulse" />
            <div className="h-3 rounded bg-secondary/80 w-3/4 animate-pulse" />
          </div>
        </div>
      )
    }
    return (
      <div className="flex items-end gap-2.5">
        <div className="h-11 w-11 rounded-full bg-secondary/60 animate-pulse shrink-0 mb-0.5" />
        <div className="flex-1 rounded-2xl rounded-bl-md border border-primary/15 bg-primary/5 px-4 py-3">
          <div className="animate-pulse space-y-2">
            <div className="h-3 rounded bg-secondary/80 w-11/12" />
            <div className="h-3 rounded bg-secondary/80 w-3/4" />
          </div>
        </div>
      </div>
    )
  }

  if (state.status === "empty") return null

  // Quiet, and in Emergy's own bubble rather than as an error banner — a brief
  // that could not be written is a small thing, not a fault the person needs
  // to act on. It says so and offers the retry that is already here, instead
  // of leaving a gap where the first thing on the screen used to be.
  if (state.status === "unavailable") {
    if (layout === "crafted") {
      return (
        <CraftedPeekBrief mood={mood}>
          <p className="text-[13.5px] leading-[1.55] text-muted-foreground">
            The brief couldn&apos;t refresh just now. Your rings and vitals below are still your own data.
          </p>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="mt-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            Try again
          </button>
        </CraftedPeekBrief>
      )
    }
    return (
      <div className="flex items-end gap-2.5">
        <div className="shrink-0 mb-0.5">
          <EmergyAvatar mood={mood} fit="icon" size={44} />
        </div>
        <div className="flex-1 min-w-0 rounded-2xl rounded-bl-md border border-border/40 bg-secondary/20 px-4 py-3">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Couldn&apos;t write your brief just now. Everything else on this page is your own
            data and is unaffected.
          </p>
          <div className="mt-1 flex items-center justify-end">
            {/* -mr-2 keeps the padding from pushing the label off the bubble's
                right edge: the target grows, the text stays where it looks
                right. A 15px-tall retry is not a retry anybody hits. */}
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="text-[10px] text-muted-foreground/70 hover:text-foreground transition-colors flex items-center gap-1 disabled:opacity-50 min-h-[32px] px-2 -mr-2"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
              Try again
            </button>
          </div>
        </div>
      </div>
    )
  }

  const { briefing, generatedAt, staleFrom } = state

  if (layout === "crafted") {
    return (
      <CraftedPeekBrief mood={mood}>
        <div className="text-[13.5px] leading-[1.55] text-foreground">
          <ChatMarkdown text={briefing} />
        </div>
        <div className="mt-[14px] flex items-center justify-between gap-2">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="text-[11px] text-muted-foreground/70 hover:text-foreground"
            aria-label="Refresh briefing"
          >
            Refresh
          </button>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {staleFrom === "saved" ? "Saved" : generatedLabel(generatedAt)}
          </span>
        </div>
      </CraftedPeekBrief>
    )
  }

  return (
    <div className="flex items-end gap-2.5">
      <div className="shrink-0 mb-0.5">
        <EmergyAvatar mood={mood} fit="icon" size={44} />
      </div>
      {/* The flattened corner nearest the avatar is what makes it a speech
          bubble rather than another card. */}
      <div className="flex-1 min-w-0 rounded-2xl rounded-bl-md border border-primary/20 bg-primary/5 px-4 py-3">
        {/* The same figure treatment as chat: numbers bold, in their domain
            hue, so "8.5 hours" and "readiness 73" stand out of the paragraph. */}
        <div className="text-sm leading-relaxed text-foreground/90"><ChatMarkdown text={briefing} /></div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[10px] text-muted-foreground/60">
            Emergy · {staleFrom == null
              ? generatedLabel(generatedAt)
              : staleFrom
                ? `from this ${staleFrom}, couldn't refresh`
                : `${generatedLabel(generatedAt)}, couldn't refresh`}
          </p>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="text-muted-foreground/40 hover:text-muted-foreground/80 transition-colors shrink-0 p-1 -m-1 disabled:opacity-50"
            title="Refresh briefing"
            aria-label="Refresh briefing"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
    </div>
  )
}

const PEEK_INTRO_KEY = "eh_brief_peek_intro"
const PEEK_INTRO_MS = 1900
let peekIntroDecided: boolean | null = null

/**
 * The pop-out-and-wave plays once per app launch. sessionStorage lives as long
 * as the app's tab or WebView does, so switching tabs or pages inside the app
 * does not replay it; the in-memory answer keeps a remount in the same load
 * from changing its mind after the flag is written.
 */
function takePeekIntro(): boolean {
  if (peekIntroDecided !== null) return peekIntroDecided
  if (typeof window === "undefined") return false
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      peekIntroDecided = false
      return false
    }
  } catch { /* no matchMedia: animate */ }
  try {
    if (sessionStorage.getItem(PEEK_INTRO_KEY) === "1") {
      peekIntroDecided = false
      return false
    }
    sessionStorage.setItem(PEEK_INTRO_KEY, "1")
  } catch { /* storage blocked: still once per page load */ }
  peekIntroDecided = true
  return true
}

const peekIntroListeners = new Set<() => void>()
let peekIntroPlaying = false

function subscribePeekIntro(onChange: () => void) {
  peekIntroListeners.add(onChange)
  // Decided on the client only, after hydration, so the server HTML matches.
  if (takePeekIntro() && !peekIntroPlaying) {
    peekIntroPlaying = true
    queueMicrotask(() => { for (const l of peekIntroListeners) l() })
  }
  return () => { peekIntroListeners.delete(onChange) }
}

function getPeekIntro() {
  return peekIntroPlaying
}

function endPeekIntro() {
  peekIntroPlaying = false
  for (const l of peekIntroListeners) l()
}

/** The card outline: rounded card, a wide soft curve in front of his lower body, and a small tail beside him. */
function peekShapePath(W: number, H: number): string {
  const c = W / 2
  const x = (d: number) => Math.round((c + d) * 10) / 10
  return `M 34 0 L ${x(-65)} 0 C ${x(-53)} 0 ${x(-51)} 2 ${x(-43)} 7 C ${x(-33)} 14 ${x(-18)} 14 ${x(0)} 14 C ${x(18)} 14 ${x(33)} 14 ${x(43)} 7 C ${x(51)} 2 ${x(53)} 0 ${x(65)} 0 L ${x(74)} 0 C ${x(80)} -7 ${x(81)} -12 ${x(83)} -15 C ${x(89)} -7 ${x(95)} 0 ${x(109)} 0 L ${W - 34} 0 C ${W - 12} 0 ${W} 12 ${W} 34 L ${W} ${H - 34} C ${W} ${H - 12} ${W - 12} ${H} ${W - 34} ${H} L 34 ${H} C 12 ${H} 0 ${H - 12} 0 ${H - 34} L 0 34 C 0 12 12 0 34 0 Z`
}

const PEEK_W = 118
const PEEK_H = Math.round(PEEK_W * 550 / 360)
const PEEK_TOP = -17

/**
 * Emergy peeking over the middle of his brief, both arms resting over its
 * curved top edge. The body sits behind the card, so his pot is hidden and the
 * edge cuts him off naturally; a second copy that draws only his arms sits in
 * front, so the arms lie on the card.
 *
 * On the first open of the app he starts down behind the card, rises up out of
 * his pot, waves, and settles into the resting pose.
 */
function CraftedPeekBrief({ mood, children }: { mood: ComponentProps<typeof EmergyAvatar>["mood"]; children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement>(null)
  const pathRef = useRef<SVGPathElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const backRef = useRef<HTMLDivElement>(null)
  const armsRef = useRef<HTMLDivElement>(null)
  const intro = useSyncExternalStore(subscribePeekIntro, getPeekIntro, () => false)

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const draw = () => {
      const W = card.offsetWidth, H = card.offsetHeight
      if (!W || !H || !pathRef.current || !svgRef.current) return
      svgRef.current.setAttribute("viewBox", `0 -60 ${W} ${H + 120}`)
      pathRef.current.setAttribute("d", peekShapePath(W, H))
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(card)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!intro) return
    const wave = window.setTimeout(() => {
      for (const host of [backRef.current, armsRef.current]) {
        playEmergyGesture(host?.querySelector("emergy-avatar"), "wave", 950)
      }
    }, 560)
    const done = window.setTimeout(() => endPeekIntro(), PEEK_INTRO_MS)
    return () => {
      window.clearTimeout(wave)
      window.clearTimeout(done)
    }
  }, [intro])

  const person = "pointer-events-none absolute left-1/2 top-0 z-0"
  const rise = intro ? " eh-peek-rise" : ""
  return (
    <div className="relative isolate pt-[78px]">
      <style>{`
        @keyframes eh-peek-rise {
          0% { transform: translate(-50%, 92px); }
          34% { transform: translate(-50%, -5px); }
          46% { transform: translate(-50%, 0); }
          100% { transform: translate(-50%, 0); }
        }
        .eh-peek-rise { animation: eh-peek-rise ${PEEK_INTRO_MS}ms cubic-bezier(.22,.8,.3,1) both; }
        @keyframes eh-peek-arms {
          0%, 14% { z-index: 0; }
          15%, 100% { z-index: 2; }
        }
        .eh-peek-arms { animation: eh-peek-arms ${PEEK_INTRO_MS}ms linear both; }
        @media (prefers-reduced-motion: reduce) { .eh-peek-rise, .eh-peek-arms { animation: none; } }
      `}</style>
      <div
        ref={backRef}
        aria-hidden="true"
        className={person + rise}
        style={{ width: PEEK_W, height: PEEK_H, top: PEEK_TOP, transform: "translateX(-50%)", filter: "drop-shadow(0 2px 3px color-mix(in srgb, var(--foreground) 10%, transparent))" }}
      >
        <EmergyAvatar mood={mood} fit="peek" pose="peek" layer="body" size={PEEK_W} height={PEEK_H} />
      </div>
      <div ref={cardRef} className="relative z-[1] px-[18px] pt-[28px] pb-[14px]">
        <svg
          ref={svgRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[-60px] z-0 h-[calc(100%+120px)] w-full overflow-visible"
          style={{ filter: "drop-shadow(0 3px 5px color-mix(in srgb, var(--foreground) 7%, transparent))" }}
        >
          <path ref={pathRef} className="fill-card" />
        </svg>
        <div className="relative z-[1]">{children}</div>
      </div>
      {/* Both copies share one position. The whole rounded arms lie over the card, without a clipping box. */}
      <div
        aria-hidden="true"
        className={"pointer-events-none absolute left-1/2 top-0 z-[2] -translate-x-1/2" + (intro ? " eh-peek-arms" : "")}
        style={{ width: PEEK_W + 32, height: PEEK_H }}
      >
        <div
          ref={armsRef}
          className={"absolute left-1/2 top-0" + rise}
          style={{ width: PEEK_W, height: PEEK_H, top: PEEK_TOP, transform: "translateX(-50%)", filter: "drop-shadow(0 2px 1.5px color-mix(in srgb, var(--foreground) 23%, transparent))" }}
        >
          <EmergyAvatar mood={mood} fit="peek" pose="peek" layer="arms" size={PEEK_W} height={PEEK_H} />
        </div>
      </div>
    </div>
  )
}
