import { prisma } from "@/lib/prisma"
import { currentTurn } from "@/lib/emergy-turn-context"

// The confirmation token for delete_log is handed back to the model, so on its
// own it only proves the proposal happened, not that the person agreed. This
// adds the missing half: the agreement has to be a later message from the user.
//
// - Proposal (first call): remember which user message it was made under.
// - Confirmation (second call): allowed only if the message being answered now
//   is a different, later user message, and that message reads as a yes.
// A deletion asked for and confirmed in one breath ("delete my lunch, yes I'm
// sure") still needs the extra yes; that is one more short reply, and it is
// what stops text hidden in a record from getting a delete through.

const KEY = "emergy_pending_delete"
const WINDOW_MS = 20 * 60_000

type Pending = { ref: string; messageId: string | null; at: number }

export function isAffirmative(text: string): boolean {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  if (/\b(no|nope|nah|don'?t|do not|cancel|stop|never ?mind|nie|niee|rusim|zrus|nechaj)\b/.test(t)) return false
  if (/\bnot\b/.test(t)) return false
  return /\b(yes|yeah|yep|yup|ok|okay|confirm|confirmed|do it|go ahead|sure|please do|delete it|remove it|ano|potvrdzujem|suhlasim|vymaz|zmaz)\b/.test(t)
}

async function readPending(userId: string): Promise<Pending | null> {
  const row = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: KEY } }, select: { value: true } }).catch(() => null)
  try {
    const p = row ? JSON.parse(row.value) as Pending : null
    return p && typeof p.ref === "string" && typeof p.at === "number" ? p : null
  } catch { return null }
}

export async function noteDeleteProposal(userId: string, ref: string): Promise<void> {
  const turn = currentTurn()
  const value = JSON.stringify({ ref, messageId: turn?.messageId ?? null, at: Date.now() } satisfies Pending)
  await prisma.userPreference.upsert({
    where: { userId_key: { userId, key: KEY } },
    create: { userId, key: KEY, value },
    update: { value },
  }).catch(() => {})
}

export async function clearDeleteProposal(userId: string): Promise<void> {
  await prisma.userPreference.deleteMany({ where: { userId, key: KEY } }).catch(() => {})
}

/** null when the deletion may go ahead; otherwise the sentence to give the model. */
export async function checkDeleteConfirmation(userId: string, ref: string): Promise<string | null> {
  const pending = await readPending(userId)
  const turn = currentTurn()
  const ask = "NOT DELETED. Ask the user to confirm, and only delete after they reply yes in a new message."
  if (!pending || pending.ref !== ref || Date.now() - pending.at > WINDOW_MS) return ask
  if (!turn) return ask
  if (!pending.messageId || !turn.messageId) return ask
  if (pending.messageId === turn.messageId) return ask
  if (!isAffirmative(turn.text)) {
    return "NOT DELETED. The user's latest message doesn't clearly say yes to deleting it. Ask them to confirm."
  }
  return null
}
