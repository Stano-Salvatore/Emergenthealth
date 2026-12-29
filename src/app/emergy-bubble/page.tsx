import type { Metadata, Viewport } from "next"
import { BubbleChat } from "@/components/emergy/BubbleChat"

export const metadata: Metadata = { title: "Emergy", robots: { index: false, follow: false } }

// The bubble is narrower than the phone, so the saved device width does not apply.
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" }

export default function EmergyBubblePage() {
  return <BubbleChat />
}
