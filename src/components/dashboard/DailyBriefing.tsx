"use client"

import { useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { generatedLabel } from "@/lib/generated-label"
import { EmergyAvatar } from "@/components/emergy/EmergyAvatar"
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
        <div className="flex items-start gap-2.5">
          <div className="h-10 w-10 rounded-full bg-secondary/60 animate-pulse shrink-0" />
          <div className="flex-1 border-l-2 border-border pl-3 space-y-2">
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
        <div className="flex items-start gap-2.5">
          <div className="shrink-0 pt-0.5">
            <EmergyAvatar mood={mood} fit="icon" size={38} />
          </div>
          <div className="flex-1 min-w-0 border-l-2 border-primary pl-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-primary">Emergy</p>
            <p className="mt-1.5 text-[13.5px] leading-[1.55] text-muted-foreground">
              The brief couldn&apos;t refresh just now. Your rings and vitals below are still your own data.
            </p>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="mt-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              Try again
            </button>
          </div>
        </div>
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
      <div className="flex items-start gap-2.5">
        <div className="shrink-0 pt-0.5">
          <EmergyAvatar mood={mood} fit="icon" size={38} />
        </div>
        <div className="flex-1 min-w-0 border-l-2 border-primary pl-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-primary">Emergy</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {staleFrom === "saved" ? "Saved" : generatedLabel(generatedAt)}
            </span>
          </div>
          <div className="mt-1.5 text-[13.5px] leading-[1.55] text-foreground">
            <ChatMarkdown text={briefing} />
          </div>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="mt-1 text-[11px] text-muted-foreground/70 hover:text-foreground"
            aria-label="Refresh briefing"
          >
            Refresh
          </button>
        </div>
      </div>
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
