// WMO weather interpretation codes (what Open-Meteo returns as weatherCode),
// reduced to one emoji and one word. Three components carried their own copy
// of this table and had drifted apart on where "sunny" stopped and "cloudy"
// began; this is the one that remains.
//
//   0–1  clear / mainly clear      45–48 fog          71–77 snow
//   2–3  partly cloudy / overcast  51–67 drizzle/rain 80–82 showers
//                                                     85+   snow showers, thunder

export function weatherEmoji(code: number | null | undefined): string {
  if (code == null || code <= 1) return "☀️"
  if (code <= 3) return "⛅"
  if (code <= 48) return "🌫️"
  if (code <= 67) return "🌧️"
  if (code <= 77) return "❄️"
  if (code <= 82) return "🌦️"
  return "⛈️"
}

export function weatherLabel(code: number | null | undefined): string {
  if (code == null || code <= 1) return "Sunny"
  if (code <= 3) return "Cloudy"
  if (code <= 48) return "Foggy"
  if (code <= 67) return "Rainy"
  if (code <= 77) return "Snowy"
  if (code <= 82) return "Showers"
  return "Stormy"
}

/** Lucide glyph name for the same WMO bands `weatherEmoji` uses. */
export type WeatherGlyphName =
  | "sun"
  | "cloud-sun"
  | "cloud"
  | "cloud-fog"
  | "cloud-drizzle"
  | "cloud-rain"
  | "cloud-snow"
  | "cloud-lightning"

export function weatherGlyph(code: number | null | undefined): WeatherGlyphName {
  if (code == null || code <= 1) return "sun"
  if (code === 2) return "cloud-sun"
  if (code <= 3) return "cloud"
  if (code <= 48) return "cloud-fog"
  if (code <= 57) return "cloud-drizzle"
  if (code <= 67) return "cloud-rain"
  if (code <= 77) return "cloud-snow"
  if (code <= 82) return "cloud-rain"
  return "cloud-lightning"
}

/** Outfit copy from /api/today still carries emoji; Crafted strips them. */
export function plainOutfit(outfit: string): string {
  return outfit
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[\uFE0E\uFE0F\u200D]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^\s*·\s*/, "")
    .replace(/\s*·\s*$/, "")
    .trim()
}
