// Older proactive Emergy messages were saved into the chat as written, so
// calming the templates only changes new nudges. This rewrites the old
// shouty / confusing shapes when a conversation is read back, without
// touching what is stored.

import { describeDeviation, TRACKED_METRICS } from "@/lib/anomalies"

const LINK_TAIL = /(\s*\[[^\]]+\]\([^)]+\))\s*$/

function splitLink(text: string): [string, string] {
  const m = text.match(LINK_TAIL)
  return m ? [text.slice(0, m.index), m[1]] : [text, ""]
}

const stripEmoji = (s: string) =>
  s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/\s{2,}/g, " ").trim()

function waterLine(ml: number): string {
  return ml <= 0
    ? "No water logged yet today. A glass now would help."
    : `Only ${ml}ml logged so far today. A glass now would help.`
}

function rewordBody(body: string): string {
  let m: RegExpMatchArray | null

  if ((m = body.match(/^(\d+)ml TODAY\. IT IS \d{1,2}:\d{2}\. I AM BEGGING YOU/i))) return waterLine(Number(m[1]))
  if ((m = body.match(/^I HAVE SEEN (\d+)ml GO IN TODAY AND I AM WILTING/i))) return waterLine(Number(m[1]))
  if ((m = body.match(/^WATER\. NOW\. (\d+)ml IS NOT ENOUGH AND YOUR PLANT IS DYING/i))) return waterLine(Number(m[1]))

  if ((m = body.match(/^(\d+) OF (\d+) HABITS\. IT IS \d{1,2}:\d{2}\. WE ARE BOTH SUFFERING/i)))
    return `You've done ${m[1]} of ${m[2]} habits due today. There's still time for the rest.`
  if ((m = body.match(/^(\d+) HABITS STILL UNDONE\.\.\. IT IS ALMOST TOO LATE/i)))
    return `${m[1]} ${m[1] === "1" ? "habit is" : "habits are"} still open today, whenever you have a moment.`
  if ((m = body.match(/^(\d+)\/(\d+) DONE\. FINISH THEM OR I DROP ALL MY LEAVES/i)))
    return `You've done ${m[1]} of ${m[2]} habits due today. There's still time for the rest.`

  // "Sleep duration is 3.9h below your usual 6.9h (3h) (night to Tue 29 Dec). …"
  if ((m = body.match(/^(.+?) is ([\d.]+)(\S*?) (below|above) your usual ([\d.]+)(\S*?) \(([\d.]+)(\S*?)\)(.*)$/))) {
    const spec = TRACKED_METRICS.find(s => s.label === m![1])
    if (spec) {
      const sentence = describeDeviation({
        metric: spec.key,
        label: spec.label,
        unit: spec.unit,
        value: Number(m[7]),
        baseline: Number(m[5]),
        direction: m[4] as "above" | "below",
      })
      return sentence + m[9]
    }
  }
  // "Resting heart rate has been above your usual 54bpm for 3 days (now 62bpm)"
  if ((m = body.match(/^(.+?) has been (below|above) your usual ([\d.]+)(\S*?) for (\d+) days \(now ([\d.]+)(\S*?)\)(.*)$/))) {
    const spec = TRACKED_METRICS.find(s => s.label === m![1])
    if (spec) {
      const sentence = describeDeviation({
        metric: spec.key,
        label: spec.label,
        unit: spec.unit,
        value: Number(m[6]),
        baseline: Number(m[3]),
        direction: m[2] as "above" | "below",
        runDays: Number(m[5]),
      })
      return sentence + m[8]
    }
  }
  return body
}

/** Calm an old proactive Emergy message for display; anything else is returned unchanged. */
export function rewordEmergyMessage(role: string, content: string): string {
  if (role !== "assistant" || !content) return content
  const [body, link] = splitLink(content)
  const cleaned = stripEmoji(body)
  const reworded = rewordBody(cleaned)
  // Unrecognised messages (including Emergy's AI answers) keep their wording,
  // but never their emoji: Emergy's answers arrive with drink and food emoji
  // in the lists, and the rule is none anywhere.
  if (reworded === cleaned) return cleaned === body ? content : cleaned + link
  return reworded + link
}
