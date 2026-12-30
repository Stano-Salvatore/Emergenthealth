import { AsyncLocalStorage } from "node:async_hooks"

// Which user message a tool call is answering. delete_log needs it to tell
// "the user asked to delete this" apart from "the user has since said yes":
// a confirmation only counts when it comes in a LATER message than the one
// that proposed the deletion, so the model cannot confirm its own proposal
// inside the same turn, however a note or a photo asks it to.

export type TurnContext = {
  userId: string
  /** Stored row id of the user message being answered, when there is one. */
  messageId: string | null
  /** The user's message text for this turn. */
  text: string
}

const als = new AsyncLocalStorage<TurnContext>()

export function withTurnContext<T>(ctx: TurnContext, fn: () => T): T {
  return als.run(ctx, fn)
}

export function currentTurn(): TurnContext | undefined {
  return als.getStore()
}
