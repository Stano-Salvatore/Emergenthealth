// The questions whose answer is a lookup, not a judgement.
//
// A third of everything asked here has one true answer that the app already
// computes: what is logged today, how much beer that was, what is still in the
// body, how the week's sleep went. "How was my sleep this week?" was asked
// seven times word for word. Every one of those spent an Opus turn to read a
// number the database could hand over in a millisecond.
//
// This module decides, from the words alone, whether a message is one of
// those. It does not answer — `quick-answer-run.ts` does that — and it does
// not guess. The moment a question wants an opinion it belongs to Emergy, and
// the tell is usually one word: why, compare, affect, should, think.
//
// The line between the two:
//
//   "how was my sleep this week?"   → a table of seven nights, ours
//   "why has my sleep been rough?"  → his
//   "does coffee affect my sleep?"  → his
//   "how was my sleep? alcohol affecting sleep?"  → his, it is two questions
//
// PURE ON PURPOSE, like quick-log.ts: no database, no clock. It returns what
// to look up, and the caller looks it up.

import { fold } from "@/lib/supplement-normalize"

/** What the app was asked for. Each one maps to a loader in quick-answer-run. */
export type QuickAsk =
  /** Everything recorded today: drinks, doses, the day's fluid total. */
  | { kind: "logged_today" }
  /** One drink type's total for today — "how much beer did I log today?" */
  | { kind: "intake_total"; type: string; label: string }
  /** Today's medications and supplements. */
  | { kind: "doses_today" }
  /** Caffeine and alcohol still circulating right now. */
  | { kind: "body_now" }
  /** Last night, or the last seven nights; `debt` asks the shortfall rather than the summary. */
  | { kind: "sleep"; window: "night" | "week"; debt?: true }
  /** How regular the hours are — a month's question, so it carries no window. */
  | { kind: "sleep_rhythm" }
  /** The morning briefing: last night, today's calendar, habits left, overdue reminders, doses. */
  | { kind: "briefing" }
  /** The habits still due today. */
  | { kind: "habits_today" }
  /** What is on the calendar today, from all three sources. */
  | { kind: "events_today" }
  /** Steps today, or across the last seven days. */
  | { kind: "steps"; window: "today" | "week" }
  /** Caffeine in milligrams — what was drunk today and what is still circulating. */
  | { kind: "caffeine_today" }
  /** The latest weight, or every reading in the last seven days. */
  | { kind: "weight"; window: "latest" | "week" }
  /** What Emergy's own model turns have cost, split by the effort they ran at. */
  | { kind: "chat_spend" }

/**
 * Words that turn a lookup into an argument. Any of these and the message is
 * Emergy's, however well the rest of it matches — he is the one who can weigh
 * a cause, and a scripted sentence that pretends to is worse than a slow one.
 */
const NEEDS_JUDGEMENT = /\b(?:why|how come|because|affect|affects|affecting|impact|impacts|influence|cause|causes|correlat\w*|compare|compared|compares|comparing|comparison|versus|vs|changed|change|should|would|could|think|opinion|advice|advise|recommend|suggest|explain|mean|means|meaning|worry|worried|watch for|improve|better|worse|fix|help|best|worst thing|enough|worth|worthwhile|interesting|insight\w*|pattern\w*|trend\w*|predict)\b/

/** A drink type the app stores, with the word people use for it. */
const INTAKE_WORDS: { re: RegExp; type: string; label: string }[] = [
  { re: /\b(?:water|watter|wather|voda|hydration|fluid)\b/, type: "water", label: "water" },
  // "caffeine" is deliberately not here: it is a question about milligrams,
  // answered below, not about how many millilitres of coffee were drunk.
  { re: /\b(?:coffee|cofee|coffe|kava)\b/, type: "coffee", label: "coffee" },
  { re: /\b(?:beer|pivo|lager)\b/, type: "beer", label: "beer" },
  { re: /\b(?:wine|vino)\b/, type: "wine", label: "wine" },
  { re: /\b(?:tea|caj)\b/, type: "tea", label: "tea" },
  { re: /\b(?:alcohol|booze)\b/, type: "alcohol", label: "alcohol" },
]

const TODAY = /\b(?:today|so far|this morning|tonight|dnes)\b/
const HOW_MUCH = /\b(?:how much|how many|how much of)\b/
const WHAT_LOGGED = /\bwhat(?:'s| is| has| have| did)?\b.*\b(?:logged|log|logs|recorded|tracked)\b|\b(?:logged|log)\b.*\btoday\b/
const DOSE_WORDS = /\b(?:supplements?|pills?|meds?|medication|medications|medicine|tablets?|vitamins?|doses?)\b/
const BODY_NOW = /\b(?:in my (?:body|system)|in my blood|still (?:in|circulating)|body load)\b/
const RIGHT_NOW = /\b(?:right now|rn|now|currently|at the moment|atm)\b/

/**
 * The briefing. The chat screen has a button that sends this as a long typed
 * message, and every part of what it asks for is a lookup the app already
 * computes — so it is answered here rather than by a model turn.
 */
const BRIEFING = /\b(?:morning briefing|daily briefing|evening briefing|my briefing|brief me)\b/

/** The habits still due. "Which habits should I add" is his — `should` sees to that. */
const HABITS = /\b(?:habits?|streaks?)\b/
const HABIT_LEFT = /\b(?:left|remaining|missing|due|still|outstanding|to do|todo|done)\b/

/** The day's calendar. Both halves matter: the word, or the phrasing. */
const CALENDAR_WORDS = /\b(?:calendar|schedule|agenda|diary|meetings?|appointments?|events?)\b/
const WHATS_ON = /\bwhat(?:['’]?s)? (?:on|up|happening)\b|\bwhat do i have\b|\bwhat have i got\b/

/**
 * What Emergy costs to run. Both halves are required, and the first is what
 * keeps this apart from a question about money: the app also holds their bank
 * transactions, so "how much did I spend this week" is theirs, not his.
 */
const SPEND_WORDS = /\b(?:cost|costs|costing|spend|spent|spending|bill|expensive|tokens?)\b/
const IS_ABOUT_EMERGY = /\b(?:you|your|yours|yourself|emergy|emergi|this chat|our chats?)\b/

const STEPS = /\b(?:steps|step count|kroky|krokov)\b/

/**
 * A figure in the message, once its window has been read off.
 *
 * "I weigh 78.4" and "did 12000 steps today" are statements, not questions, and
 * the app has no scripted shape that needs a number: a bare weight is Emergy's
 * to log, and a specific date ("what did I weigh on 10 Sept") is a window
 * neither answer here covers. Either way, answering with today's figure would
 * be replying to a question that was not asked.
 */
const CARRIES_A_FIGURE = /\d/

/** Milligrams, not millilitres — the coffee question is a different question. */
const CAFFEINE = /\b(?:caffeine|kofein)\b/

const WEIGHT = /\b(?:weigh|weighs|weighed|weighing|weight|vaha|vazim)\b/
/** "How much weight did I lift" is a workout, and shares every word with a scale. */
const WEIGHT_NOT_A_SCALE = /\b(?:lift|lifts|lifted|lifting|training|train|gym|squat\w*|bench|deadlift\w*|reps?|sets?|plates?|goal|target)\b/

const SLEEP = /\b(?:sleep|slept|sleeping|spanok|spal)\b/
const WEEK = /\b(?:this week|past week|last week|last 7 days|past 7 days|seven days|7 nights|this past week)\b/
const LAST_NIGHT = /\b(?:last night|yesterday night|overnight|vcera v noci)\b/
const DEBT = /\b(?:debt|deficit|short|shortfall|behind)\b/
// "Consistent" and "all over the place" are the words people actually use for
// this; "regularly" is not — "do I regularly sleep badly" is a different
// question, so the adverb is deliberately absent.
const RHYTHM = /\b(?:regular|regularity|irregular|consistent|inconsistent|consistency|erratic|same time|all over the place)\b/
const RHYTHM_SUBJECT = /\b(?:sleep|slept|sleeping|spanok|spal|bed|bedtime|bedtimes|wake up|wake-up|waking)\b/

/**
 * The words a question starts with. Counted, not matched: one is a question,
 * two is two questions wearing one question mark.
 */
const QUESTION_STEM = /\b(?:how much|how many|how|what(?:'s|s)?|when|where|which|who)\b/g

/** The message with the noise a person types around a question taken off. */
function normalise(message: string): string {
  return fold(message)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/(?:^|\s)(?::-?[)(dp]|;-?\)|xd)(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Read a message as a question the app can answer from its own data, or return
 * null so it goes to Emergy.
 *
 * Refuses on sight: anything long, anything asking two things, anything with a
 * word from NEEDS_JUDGEMENT. The cost of being wrong is asymmetric — a slow
 * correct answer is fine, a fast confident wrong one is not.
 */
export function parseQuickAsk(message: string): QuickAsk | null {
  if (!message) return null
  const raw = message.trim()

  // Two questions in one message is a conversation, not a lookup.
  if ((raw.match(/\?/g) ?? []).length > 1) return null

  const text = normalise(raw)
  if (!text) return null
  if (NEEDS_JUDGEMENT.test(text)) return null

  // Before the length gate, and only here: the briefing is the app's own
  // request, sent by a button, and it is long by construction. It still has to
  // clear the judgement words above — "why was my briefing wrong" is his.
  if (BRIEFING.test(text)) return { kind: "briefing" }

  if (raw.length > 120) return null

  // "what did I eat today and how much water?" asks two things and only ends
  // with one question mark. Two question words is the tell.
  if ((text.match(QUESTION_STEM) ?? []).length > 1) return null

  // What Emergy costs to run. No window is asked for because the answer names
  // its own — the record starts the day it started being kept.
  if (SPEND_WORDS.test(text) && IS_ABOUT_EMERGY.test(text)) return { kind: "chat_spend" }

  // Regularity, before the sleep branch and outside it.
  //
  // People ask this about their BEDTIME at least as often as about their
  // "sleep" — "do I go to bed at the same time?" — and widening SLEEP to catch
  // "bed" would route every other bedtime question down the sleep branch with
  // it. So the one question that needs the wider subject carries its own.
  //
  // It also needs no window, which the sleep branch demands: the number is
  // built from pairs of consecutive days, so a month is the question and one
  // night cannot be regular or irregular at all.
  if (RHYTHM.test(text) && RHYTHM_SUBJECT.test(text) && !LAST_NIGHT.test(text)) {
    return { kind: "sleep_rhythm" }
  }

  // Sleep, the most asked thing here by a distance.
  if (SLEEP.test(text)) {
    const week = WEEK.test(text)
    const night = LAST_NIGHT.test(text)
    // A window has to be stated. "How was my sleep?" could mean last night or
    // lately, and the two answers differ enough that guessing is not on.
    if (week && night) return null
    if (DEBT.test(text) && (week || !night)) return { kind: "sleep", window: "week", debt: true }
    if (week) return { kind: "sleep", window: "week" }
    if (night) return { kind: "sleep", window: "night" }
    return null
  }

  // Steps and weight carry their own windows, like sleep, so they are read
  // before the today-only gate below rather than after it.
  if (STEPS.test(text)) {
    if (WEEK.test(text)) return { kind: "steps", window: "week" }
    if (CARRIES_A_FIGURE.test(text)) return null
    if (TODAY.test(text) || RIGHT_NOW.test(text)) return { kind: "steps", window: "today" }
    return null
  }

  if (WEIGHT.test(text)) {
    if (WEIGHT_NOT_A_SCALE.test(text)) return null
    if (WEEK.test(text)) return { kind: "weight", window: "week" }
    if (CARRIES_A_FIGURE.test(text)) return null
    // No window needed, unlike sleep: a weight moves over months, so the most
    // recent reading answers the bare question — and it is given with its date,
    // so a stale one cannot pass for this morning's.
    return { kind: "weight", window: "latest" }
  }

  // Everything else here is about today, and says so.
  if (!TODAY.test(text) && !RIGHT_NOW.test(text) && !BODY_NOW.test(text)) return null

  // Body load first: "how much caffeine is still in me" is that question, not
  // the milligram total below, and it says so in its own words.
  if (BODY_NOW.test(text)) return { kind: "body_now" }

  if (HABITS.test(text) && HABIT_LEFT.test(text)) return { kind: "habits_today" }

  if (CALENDAR_WORDS.test(text) || WHATS_ON.test(text)) return { kind: "events_today" }

  if (CAFFEINE.test(text)) return CARRIES_A_FIGURE.test(text) ? null : { kind: "caffeine_today" }

  if (DOSE_WORDS.test(text)) return { kind: "doses_today" }

  const drink = INTAKE_WORDS.find(w => w.re.test(text))
  if (drink && HOW_MUCH.test(text)) return { kind: "intake_total", type: drink.type, label: drink.label }

  // "what's logged today?" — but not "what's logged today about coffee", which
  // is the question above and would have matched it.
  if (!drink && WHAT_LOGGED.test(text)) return { kind: "logged_today" }

  return null
}
