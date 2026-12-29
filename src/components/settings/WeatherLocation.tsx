"use client"

import { useEffect, useState } from "react"
import { MapPin, LocateFixed, Check, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

interface Coords { lat: number; lon: number; label?: string }

export function WeatherLocation() {
  const [saved, setSaved]     = useState<Coords | null>(null)
  const [status, setStatus]   = useState<"idle"|"detecting"|"saving"|"saved"|"error">("idle")
  const [msg, setMsg]         = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/preferences/location")
      .then(r => r.json())
      .then(d => { if (d.lat) setSaved({ lat: d.lat, lon: d.lon, label: d.label }) })
      .catch(() => {})
  }, [])

  async function detect() {
    if (!navigator.geolocation) { setMsg("Geolocation not supported in this browser"); return }
    setStatus("detecting")
    setMsg(null)
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude: lat, longitude: lon } = pos.coords
        let label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`)
          const d = await r.json()
          label = d.address?.city ?? d.address?.town ?? d.address?.village ?? d.name ?? label
          if (d.address?.country) label += `, ${d.address.country}`
        } catch {}
        await save({ lat, lon, label })
      },
      err => { setStatus("error"); setMsg(`Could not detect: ${err.message}`) },
      { timeout: 10000 }
    )
  }

  async function save(coords: Coords) {
    setStatus("saving")
    const res = await fetch("/api/preferences/location", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(coords),
    })
    if (res.ok) {
      setSaved(coords)
      setStatus("saved")
      setTimeout(() => setStatus("idle"), 2000)
    } else {
      setStatus("error")
      setMsg("Failed to save location")
    }
  }

  const place = saved?.label && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(saved.label)
    ? saved.label
    : saved ? "Current location" : null

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-primary shrink-0" />
          <div>
            <p className="text-sm font-medium">Location & Weather</p>
            <p className="text-xs text-muted-foreground mt-0.5">Used for forecasts in Today, Garden and Emergy</p>
          </div>
        </div>

        {saved ? (
          <div className="flex items-center gap-2 rounded-lg bg-status-on/10 border border-status-on/20 px-3 py-2">
            <Check className="h-3.5 w-3.5 text-status-on shrink-0" />
            <p className="text-xs font-medium text-status-on">{place}</p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Weather is currently using a default location. Set yours to get accurate forecasts.
          </p>
        )}

        <Button variant="outline" onClick={detect}
          disabled={status === "detecting" || status === "saving"}
          className="gap-2 w-full min-h-11">
          {status === "detecting" || status === "saving"
            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
            : <LocateFixed className="h-3.5 w-3.5" />}
          {status === "detecting" ? "Detecting…" : status === "saving" ? "Saving…" : status === "saved" ? "Saved" : "Use my current location"}
        </Button>

        {msg && <p className="text-xs text-status-off">{msg}</p>}
      </CardContent>
    </Card>
  )
}
