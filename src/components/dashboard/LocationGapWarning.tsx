"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { MapPin } from "lucide-react"

/** Shown when the phone has been in use but no location has arrived for over 6 hours. */
export function LocationGapWarning() {
  const [hours, setHours] = useState<number | null>(null)

  useEffect(() => {
    fetch("/api/location/gap")
      .then(r => (r.ok ? r.json() : null))
      .then((d: { warn?: boolean; hours?: number } | null) => {
        if (d?.warn) setHours(typeof d.hours === "number" ? d.hours : 6)
      })
      .catch(() => {})
  }, [])

  if (hours == null) return null
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2 flex items-start gap-2">
      <MapPin className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
      <p className="text-xs text-muted-foreground">
        No location has arrived from this phone for about {hours} hours, even though the phone has been in use.
        {" "}
        <Link href="/dashboard/settings" className="underline">Check location tracking</Link>
      </p>
    </div>
  )
}
