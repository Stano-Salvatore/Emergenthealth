"use client"

import { useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { isNativeShell } from "@/lib/native/shell"
import { checkForUpdate, type UpdateCheck } from "@/lib/app-update-client"

/**
 * Which build this phone runs, and whether a newer one is out.
 *
 * Play updates production installs. Sideload and GitHub APK links do not
 * belong in the consumer app. Native only — a browser has no installed build.
 */
export function AppUpdateCard() {
  const [inShell, setInShell] = useState(false)
  const [check, setCheck] = useState<UpdateCheck | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isNativeShell()) return
    setInShell(true)
    checkForUpdate().then(setCheck).catch(() => {})
  }, [])

  if (!inShell) return null

  async function recheck() {
    setBusy(true)
    try { setCheck(await checkForUpdate(true)) } finally { setBusy(false) }
  }

  const v = check?.verdict
  const installedLabel = v?.installed != null ? `build ${v.installed}` : "a build from before the app reported its number"

  return (
    <Card className={v?.status === "behind" ? "border-status-watch/30 bg-status-watch/5" : ""}>
      <CardContent className="pt-4 pb-4 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">App build</p>
            <p className="text-xs text-muted-foreground mt-0.5">Which version of Emergenthealth this phone is running</p>
          </div>
          <Button size="sm" variant="outline" className="min-h-11 text-xs" disabled={busy} onClick={recheck}>
            <RefreshCw className={`h-3 w-3 mr-1 ${busy ? "animate-spin" : ""}`} /> Check now
          </Button>
        </div>

        {!check ? (
          <p className="text-sm text-muted-foreground">Checking…</p>
        ) : v?.status === "current" ? (
          <p className="text-sm">Up to date — build {v.installed} is the newest.</p>
        ) : v?.status === "behind" ? (
          <>
            <p className="text-sm">
              Build {v.latest} is out; this phone runs {installedLabel}.
            </p>
            <p className="text-xs text-muted-foreground">
              Check Google Play for updates.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Couldn&apos;t find out what the newest build is — this phone runs {installedLabel}. Try again in a minute.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
