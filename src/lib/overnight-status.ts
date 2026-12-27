// The Overview vitals line and the Insights "Off your baseline" card used to
// answer different questions with the same reassuring sentence. The panel
// judges overnight vitals at two sigma, including time to fall asleep and
// sleep efficiency; the scan also watches scores, steps, and three-day drifts
// at one sigma, then grades those together as strain. A night can sit inside
// the two-sigma band and still be a major-strain night. This is the honest
// header for that.

export type OvernightTone = "good" | "watch" | "off"

export function overnightBandStatus(opts: {
  flaggedCount: number
  measuredCount: number
  totalCount: number
  strainLevel?: "none" | "minor" | "major" | null
  strainHeadline?: string | null
}): { text: string; tone: OvernightTone } {
  if (opts.flaggedCount > 0) {
    return {
      text: `${opts.flaggedCount} outside the usual band`,
      tone: opts.flaggedCount >= 2 ? "off" : "watch",
    }
  }
  if (opts.strainLevel && opts.strainLevel !== "none" && opts.strainHeadline) {
    return {
      text: opts.strainHeadline,
      tone: opts.strainLevel === "major" ? "off" : "watch",
    }
  }
  const text = opts.measuredCount === opts.totalCount
    ? "all in your usual band"
    : `all ${opts.measuredCount} measured in your usual band`
  return { text, tone: "good" }
}
