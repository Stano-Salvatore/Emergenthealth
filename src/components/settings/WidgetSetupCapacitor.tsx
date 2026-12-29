"use client"

import { useState, useEffect, useSyncExternalStore } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Copy, Check, RefreshCw, Trash2, Smartphone } from "lucide-react"
import { ensureWidgetActivation, isCapacitorAndroid } from "@/lib/widget-activator"
import { copyText } from "@/lib/utils"
import { AdvancedSetup } from "@/components/settings/AdvancedSetup"
import { InfoNote } from "@/components/ui/info-note"

function maskKey(key: string): string {
  if (key.length <= 8) return key
  return key.slice(0, 8) + "****..." + "****" + key.slice(-4)
}

export function WidgetSetupCapacitor() {
  const [apiKey, setApiKey] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [activated, setActivated] = useState(false)
  const [activating, setActivating] = useState(false)

  // Re-linking writes into the Android app's SharedPreferences. In a desktop
  // browser it would write to localStorage, report "Linked!", and change
  // nothing on anyone's home screen — so the button belongs on the phone only.
  const onAndroid = useSyncExternalStore(() => () => {}, isCapacitorAndroid, () => false)

  useEffect(() => {
    fetch("/api/widget/key")
      .then((r) => r.json())
      .then((data) => {
        setApiKey(data.key ?? null)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  async function generateKey() {
    if (apiKey && !confirm("Regenerate widget key?")) return
    const previous = apiKey
    setGenerating(true)
    try {
      const res = await fetch("/api/widget/key", { method: "POST" })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.key) {
        setApiKey(previous)
        return
      }
      setApiKey(data.key)
    } catch {
      setApiKey(previous)
    }
    setGenerating(false)
  }

  async function revokeKey() {
    if (!confirm("Revoke the widget API key? The widget will stop working until you generate a new key.")) return
    const previous = apiKey
    setRevoking(true)
    try {
      const res = await fetch("/api/widget/key", { method: "DELETE" })
      if (!res.ok) {
        setApiKey(previous)
        return
      }
      setApiKey(null)
    } catch {
      setApiKey(previous)
    }
    setRevoking(false)
  }

  async function handleActivate() {
    setActivating(true)
    try {
      // Same call the app makes on every launch; here it is a manual retry for
      // when something has gone visibly wrong on the home screen.
      const result = await ensureWidgetActivation()
      if (result !== "failed") {
        // The key may have been minted by this very call.
        const res = await fetch("/api/widget/key").then(r => r.json()).catch(() => null)
        if (res?.key) setApiKey(res.key)
        setActivated(true)
        setTimeout(() => setActivated(false), 3000)
      }
    } catch {
      // silently ignore
    }
    setActivating(false)
  }

  async function copyKey() {
    if (!apiKey) return
    if (!await copyText(apiKey)) return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Android home screen widgets exist only in the Android app.
  if (!onAndroid) return null

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-4">
        {/* Header */}
        <div className="flex items-center gap-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Android widget</p>
        </div>

        <div>
          <p className="text-sm font-medium">Android Home Screen Widget</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Today, Quick Log, Habits and Reminders — straight from your home screen
          </p>
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-3">
            {apiKey ? (
              <div className="space-y-2">
                <div className="flex gap-2 flex-wrap">
                  {onAndroid && (
                    <Button className="min-h-11 text-xs gap-1.5" onClick={handleActivate} disabled={activating}>
                      {activated ? (
                        <>
                          <Check className="h-3 w-3" /> Linked!
                        </>
                      ) : (
                        <>
                          <Smartphone className="h-3 w-3" /> {activating ? "Linking…" : "Re-link now"}
                        </>
                      )}
                    </Button>
                  )}
                </div>
                <AdvancedSetup>
                  <p className="text-xs font-medium text-muted-foreground">Widget API Key</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg bg-secondary/60 px-3 py-2 font-mono text-xs text-muted-foreground break-all">
                      {maskKey(apiKey)}
                    </code>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button variant="outline" className="min-h-11 text-xs gap-1.5" onClick={copyKey}>
                      {copied ? (
                        <>
                          <Check className="h-3 w-3 text-status-on" /> Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy Key
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11 text-xs gap-1.5"
                      onClick={generateKey}
                      disabled={generating}
                    >
                      <RefreshCw className={`h-3 w-3 ${generating ? "animate-spin" : ""}`} />
                      Regenerate
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11 text-xs gap-1.5 text-status-off"
                      onClick={revokeKey}
                      disabled={revoking}
                    >
                      <Trash2 className="h-3 w-3" />
                      Revoke
                    </Button>
                  </div>
                  <p className="text-xs font-medium">Adding a widget</p>
                  <ol className="text-xs text-muted-foreground space-y-1.5 list-decimal list-inside">
                    <li>Open the app on your Android phone — it links the widgets itself</li>
                    <li>Long-press home screen → Widgets → Emergenthealth</li>
                    <li>Drop the one you want on the screen</li>
                  </ol>
                  <InfoNote label="How widget linking works">
                    <p>
                      Linking used to be a manual step here, and missing it left every widget
                      showing &ldquo;Set up in the app&rdquo;. The app now stores the key on each
                      launch. Re-link now is only for when a widget still looks
                      wrong after opening the app.
                    </p>
                    <p>
                      Four widgets share this key: Today (readiness, sleep, steps,
                      habits and the next dose), Quick Log, Habits and
                      Reminders. Revoking the key switches all of them off at once.
                    </p>
                  </InfoNote>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">Manual entry — full key:</p>
                    <div className="rounded-lg bg-secondary/60 border border-border/50 px-3 py-2 font-mono text-[11px] text-muted-foreground break-all">
                      {apiKey}
                    </div>
                  </div>
                </AdvancedSetup>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  No widget key yet. Generate one to enable the Android home screen widget.
                </p>
                <Button onClick={generateKey} disabled={generating} className="gap-1.5 min-h-11">
                  {generating ? (
                    <>
                      <RefreshCw className="h-3 w-3 animate-spin" /> Generating…
                    </>
                  ) : (
                    "Generate Key"
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
