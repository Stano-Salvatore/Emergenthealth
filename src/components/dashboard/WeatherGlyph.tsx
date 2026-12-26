"use client"

import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun,
  type LucideIcon,
} from "lucide-react"
import { weatherGlyph, weatherLabel } from "@/lib/weather-codes"

const ICONS: Record<ReturnType<typeof weatherGlyph>, LucideIcon> = {
  sun: Sun,
  "cloud-sun": CloudSun,
  cloud: Cloud,
  "cloud-fog": CloudFog,
  "cloud-drizzle": CloudDrizzle,
  "cloud-rain": CloudRain,
  "cloud-snow": CloudSnow,
  "cloud-lightning": CloudLightning,
}

export function WeatherGlyph({
  code,
  className = "h-4 w-4",
}: {
  code: number | null | undefined
  className?: string
}) {
  const Icon = ICONS[weatherGlyph(code)]
  return <Icon className={className} aria-label={weatherLabel(code)} />
}
