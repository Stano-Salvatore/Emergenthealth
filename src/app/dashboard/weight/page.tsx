"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

/** Old Weight route. Proxy already sends /dashboard/weight to Body; this covers a client navigation that still lands here. */
export default function WeightPage() {
  const router = useRouter()
  useEffect(() => {
    router.replace("/dashboard/health?tab=body")
  }, [router])
  return null
}
