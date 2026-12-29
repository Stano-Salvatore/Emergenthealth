import { Capacitor, registerPlugin } from "@capacitor/core"

export type ChatBubbleStatus = { enabled: boolean; willBubble: boolean; samsung: boolean; scheduled?: number }
export type ChatNudge = { id: number; message: string; link?: string; daily?: boolean; hour?: number; minute?: number; at?: number }

type ChatPlugin = {
  chatStatus(): Promise<ChatBubbleStatus>
  setChatEnabled(o: { enabled: boolean }): Promise<void>
  scheduleChatNudges(o: { nudges: ChatNudge[] }): Promise<{ scheduled: number }>
}

let cached: ChatPlugin | null = null
function plugin(): ChatPlugin | null {
  if (!Capacitor.isNativePlatform()) return null
  cached ??= registerPlugin<ChatPlugin>("EmergyBubble")
  return cached
}

/** Null on the web and on APKs from before chat bubbles. */
export async function chatBubbleStatus(): Promise<ChatBubbleStatus | null> {
  try {
    const p = plugin()
    return p ? await p.chatStatus() : null
  } catch {
    return null
  }
}

export async function setChatBubblesEnabled(enabled: boolean): Promise<void> {
  try { await plugin()?.setChatEnabled({ enabled }) } catch { /* older APK */ }
}

/**
 * Hands the daily nudges to the native chat. Returns how many it took, or
 * null when they should stay ordinary notifications.
 */
export async function scheduleChatNudges(nudges: ChatNudge[]): Promise<number | null> {
  try {
    const status = await chatBubbleStatus()
    if (!status?.enabled) return null
    const res = await plugin()!.scheduleChatNudges({ nudges })
    return res.scheduled
  } catch {
    return null
  }
}
