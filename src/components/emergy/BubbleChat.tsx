"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowUp, Check, Copy, Maximize2, Mic, RotateCcw, RotateCw, Square, Volume2, VolumeX, X } from "lucide-react"
import { speak, speechSupported, startDictation, stopSpeaking, type DictationHandle } from "@/lib/voice"
import { imageFilesFrom } from "./ChatPhotoAttach"
import { ChatMarkdown } from "./ChatMarkdown"
import { EmergyPortrait } from "./EmergyPortrait"
import { PhotoAttachButton, PhotoPreviewStrip, useChatPhotos } from "./ChatPhotoAttach"

type Msg = { id: string; role: "user" | "assistant"; content: string }
type Bridge = {
  takePending(): string
  isPanel(): boolean
  openApp(dest: string): void
  close(): void
}

const bridge = (): Bridge | undefined => (window as unknown as { EhBubble?: Bridge }).EhBubble

function openInApp(dest: string) {
  const b = bridge()
  if (b) b.openApp(dest)
  else window.location.assign(dest)
}

/** The compact chat Android shows inside a bubble or over another app. */
export function BubbleChat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading")
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [panel, setPanel] = useState(false)
  const photoAttach = useChatPhotos()
  const [listening, setListening] = useState(false)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [voiceError, setVoiceError] = useState("")
  const dictation = useRef<DictationHandle | null>(null)
  const inFlight = useRef(false)
  const loading = useRef(false)
  const again = useRef(false)
  const turns = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    if (inFlight.current) return
    if (loading.current) { again.current = true; return }
    loading.current = true
    const turn = turns.current
    try {
      do {
        again.current = false
        const pending = bridge()?.takePending() || "{}"
        const res = await fetch("/api/emergy/bubble", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: pending,
        })
        if (res.status === 401) { setState("signed-out"); return }
        if (!res.ok) throw new Error(String(res.status))
        const data = await res.json() as { conversationId: string | null; messages: Msg[] }
        if (inFlight.current || turn !== turns.current) return
        setMessages(data.messages)
        setConversationId(data.conversationId)
        setState("ready")
      } while (again.current)
    } catch {
      setState(s => (s === "ready" ? s : "error"))
    } finally {
      loading.current = false
    }
  }, [])

  useEffect(() => {
    const refresh = () => { setPanel(!!bridge()?.isPanel()); void load() }
    refresh()
    window.addEventListener("emergy-bubble-refresh", refresh)
    return () => window.removeEventListener("emergy-bubble-refresh", refresh)
  }, [load])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => { el.scrollTop = el.scrollHeight })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  async function send(override?: string) {
    const text = (override ?? input).trim()
    const photos = photoAttach.payload()
    if ((!text && !photos) || inFlight.current) return
    inFlight.current = true
    turns.current++
    setSending(true)
    setInput("")
    photoAttach.clearPhotos()
    const history = messages.filter(m => m.content).map(({ role, content }) => ({ role, content }))
    const now = Date.now()
    const replyId = `a${now}`
    const photoNote = photos ? (photos.length === 1 ? "[sent a photo]" : `[sent ${photos.length} photos]`) : ""
    setMessages(prev => [...prev, { id: `u${now}`, role: "user", content: [text, photoNote].filter(Boolean).join(" ") }, { id: replyId, role: "assistant", content: "" }])
    const show = (content: string) => setMessages(prev => prev.map(m => (m.id === replyId ? { ...m, content } : m)))

    let full = ""
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history, conversationId, ...(photos ? { images: photos } : {}) }),
      })
      if (res.status === 401) { setState("signed-out"); return }
      if (!res.ok || !res.body) {
        show(res.status === 429
          ? "_That's a lot of questions. Give me a little while and ask again._"
          : "_I couldn't reach my brain just now. Please try again in a moment._")
        return
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue
          const data = line.slice(6)
          if (data === "[DONE]") break
          try {
            const e = JSON.parse(data)
            if (e.conversationId) setConversationId(e.conversationId)
            else if (e.type === "text" && e.text) { full += e.text; show(full) }
          } catch {}
        }
      }
      if (!full.trim()) show("_I went quiet there. Could you ask me again?_")
    } catch {
      show(`${full}\n\n_Lost the connection. Open the full chat to see if I answered._`.trim())
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  const fullChat = conversationId ? `/dashboard/chat?conversation=${encodeURIComponent(conversationId)}` : "/dashboard/chat"
  const iconBtn = "flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"

  return (
    <div
      className="fixed inset-0 flex flex-col bg-background text-foreground"
      onClickCapture={e => {
        // Links inside a message belong in the full app, not in this small window.
        const a = (e.target as HTMLElement).closest("a")
        const href = a?.getAttribute("href")
        if (!href || !bridge()) return
        if (href.startsWith("/") && !href.startsWith("//")) {
          e.preventDefault()
          e.stopPropagation()
          openInApp(href)
        } else if (a) a.removeAttribute("target")
      }}
    >
      <header className="flex shrink-0 items-center gap-2.5 border-b border-border px-3 py-2">
        <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-secondary">
          <EmergyPortrait size={36} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-semibold leading-tight">Emergy</h1>
          <p className="text-xs text-muted-foreground">{sending ? "Thinking" : "Here to talk"}</p>
        </div>
        <button type="button" className={iconBtn} aria-label="Open in the app" onClick={() => openInApp(fullChat)}>
          <Maximize2 className="h-4 w-4" />
        </button>
        {panel && (
          <button type="button" className={iconBtn} aria-label="Minimize" onClick={() => bridge()?.close()}>
            <X className="h-5 w-5" />
          </button>
        )}
      </header>

      <div ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3">
        {state === "loading" && <p className="pt-8 text-center text-sm text-muted-foreground">Loading your chat</p>}
        {state === "error" && (
          <div className="flex flex-col items-center gap-3 pt-8 text-center">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load your chat.</p>
            <button type="button" onClick={() => { setState("loading"); void load() }}
              className="flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-sm font-medium">
              <RotateCw className="h-4 w-4" /> Try again
            </button>
          </div>
        )}
        {state === "signed-out" && (
          <div className="flex flex-col items-center gap-3 pt-8 text-center">
            <p className="text-sm text-muted-foreground">Sign in to the app to talk with Emergy here.</p>
            <button type="button" onClick={() => openInApp("/dashboard/chat")}
              className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
              Open the app
            </button>
          </div>
        )}
        {state === "ready" && messages.length === 0 && (
          <p className="px-6 pt-8 text-center text-sm text-muted-foreground">Ask about your sleep, your day, or anything on your mind.</p>
        )}
        {state === "ready" && messages.map((m, i) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
              m.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-secondary"
            }`}>
              {m.role === "user" ? m.content : m.content ? <ChatMarkdown text={m.content} /> : <span className="animate-pulse text-muted-foreground">Thinking</span>}
              {m.role === "assistant" && m.content && !sending && (
                <div className="mt-1 flex gap-1">
                  <button type="button" aria-label="Copy reply" className="p-1 text-muted-foreground" onClick={() => {
                    void navigator.clipboard?.writeText(m.content).then(() => { setCopiedId(m.id); setTimeout(() => setCopiedId(null), 1600) }).catch(() => {})
                  }}>
                    {copiedId === m.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" aria-label={speakingId === m.id ? "Stop speaking" : "Read reply aloud"} className="p-1 text-muted-foreground" onClick={() => {
                    if (speakingId === m.id) { stopSpeaking(); setSpeakingId(null); return }
                    if (!speechSupported()) { setVoiceError("This device cannot read replies aloud."); return }
                    setSpeakingId(m.id)
                    const ok = speak(m.content, { onEnd: () => setSpeakingId(null) })
                    if (!ok) setSpeakingId(null)
                  }}>
                    {speakingId === m.id ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>
                  {i === messages.length - 1 && (
                    <button type="button" aria-label="Ask again" className="p-1 text-muted-foreground" onClick={() => {
                      const prev = [...messages.slice(0, i)].reverse().find(x => x.role === "user")
                      if (prev?.content) void send(prev.content.replace(/\s*\[sent (a photo|\d+ photos)\]$/, ""))
                    }}>
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {state === "ready" && (
        <div className="shrink-0 border-t border-border">
        <div className="px-3">{voiceError && <p className="pt-1 text-xs text-amber-400">{voiceError}</p>}
          <PhotoPreviewStrip photos={photoAttach.photos} onRemove={photoAttach.removePhoto} />
          {photoAttach.photoError && <p className="pt-1 text-xs text-amber-400">{photoAttach.photoError}</p>}
        </div>
        <form className="flex items-center gap-2 px-3 py-2" onSubmit={e => { e.preventDefault(); void send() }}>
          <PhotoAttachButton onFiles={files => void photoAttach.addFiles(files)} disabled={sending} className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-40" />
          <button type="button" aria-label={listening ? "Stop listening" : "Speak instead of typing"} disabled={sending}
            onClick={() => {
              if (listening) { dictation.current?.stop?.(); setListening(false); return }
              setListening(true)
              setVoiceError("")
              void startDictation({
                onPartial: text => setInput(text),
                onFinal: text => { setInput(text); setListening(false); dictation.current = null },
                onError: message => { setVoiceError(message); setListening(false); dictation.current = null },
              }).then(handle => { if (handle) dictation.current = handle; else setListening(false) })
            }}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${listening ? "animate-pulse text-primary" : "text-muted-foreground"}`}>
            {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Message Emergy"
            aria-label="Message Emergy"
            enterKeyHint="send"
            autoComplete="off"
            onPaste={e => {
              const files = imageFilesFrom(e.clipboardData?.items)
              if (files.length > 0) { e.preventDefault(); void photoAttach.addFiles(files) }
            }}
            className="h-10 min-w-0 flex-1 rounded-full border border-border bg-secondary px-4 text-base outline-none placeholder:text-muted-foreground focus:border-primary/50"
          />
          <button type="submit" disabled={(!input.trim() && photoAttach.photos.length === 0) || sending} aria-label="Send"
            onMouseDown={e => e.preventDefault()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">
            <ArrowUp className="h-5 w-5" />
          </button>
        </form>
        </div>
      )}
    </div>
  )
}
