import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { chatPush, stripEmoji } from "@/lib/emergy-chat-push"
import { buildChatNudges } from "@/lib/native/notifications"

const java = (f: string) => readFileSync(`android-widget/${f}.java`, "utf8")

describe("chat bubbles", () => {
  it("treats Emergy's own pushes as chat and leaves action reminders alone", () => {
    expect(chatPush({ title: "Emergy", body: "A glass now would help.", tag: "water" })).toEqual({ chat: "A glass now would help.", saved: true })
    expect(chatPush({ title: "🌅 Morning check-in", body: "How do you feel?", tag: "morning-checkin" })).toEqual({ chat: "Morning check-in: How do you feel?", saved: false })
    expect(chatPush({ title: "Dose", body: "x", tag: "med-reminder" })).toBeNull()
    expect(chatPush({ title: "Habit", body: "x", tag: "habit-1" })).toBeNull()
    expect(stripEmoji("✅ Habits")).toBe("Habits")
  })

  it("moves only nudges into the chat", () => {
    const at = new Date(2_000_000_000_000)
    expect(buildChatNudges([
      { id: 1, title: "Dose", body: "x", schedule: { at }, extra: { kind: "med" } },
      { id: 910001, title: "Morning", body: "Check in", schedule: { on: { hour: 8, minute: 0 } }, extra: { kind: "nudge", url: "/dashboard/checkin" } },
      { id: 910004, title: "Evening", body: "How did it go?", schedule: { at }, extra: { kind: "nudge", url: "/dashboard/checkin" } },
    ])).toEqual([
      { id: 910001, message: "Check in", link: "/dashboard/checkin", daily: true, hour: 8, minute: 0 },
      { id: 910004, message: "How did it go?", link: "/dashboard/checkin", at: at.getTime() },
    ])
  })

  it("ships every native piece", () => {
    const build = readFileSync(".ci/customize-android.py", "utf8")
    for (const c of ["EmergyChat", "EmergyChatView", "EmergyChatReceiver", "EmergyReplyJob"]) expect(build).toContain(`/${c}.java`)
    expect(java("HeadBootReceiver")).toContain("EmergyChatReceiver.rearmNudges")
  })

  it("keeps background location quiet", () => {
    const src = java("EmergyLocationService")
    expect(src).toContain("IMPORTANCE_MIN")
    expect(src).toContain("deleteNotificationChannel(OLD_CHANNEL_ID)")
    expect(src).toContain("FOREGROUND_SERVICE_TYPE_LOCATION")
    expect(src).not.toContain("waiting for the next upload")
  })
})

describe("single Emergy on Samsung notifications", () => {
  it("uses a standard message notification without a second avatar and keeps replies", () => {
    const src = java("EmergyChat")
    const start = src.indexOf("if (singleIcon()) {")
    const end = src.indexOf("} else if (Build.VERSION.SDK_INT >= 28) {", start)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)
    const samsung = src.slice(start, end)
    expect(samsung).toContain("new Notification.BigTextStyle()")
    expect(samsung).not.toContain("new Notification.MessagingStyle")
    expect(samsung).not.toContain(".setLargeIcon(")
    expect(samsung).not.toContain(".setIcon(")
    expect(src).toContain("if (!singleIcon() && bubblesSupported() && !EmergyBubblePlugin.keepHead(ctx)) {")
    expect(src.slice(0, start)).toContain(".addAction(action.build())")
    expect(src).toContain("new RemoteInput.Builder(REPLY_KEY)")
  })

  it("also removes duplicate pictures from service notifications and previously scheduled reminders", () => {
    for (const f of ["EmergyHeadService", "EmergyWakeService"]) {
      expect(java(f)).toContain('"samsung".equalsIgnoreCase(android.os.Build.MANUFACTURER) ? (android.graphics.drawable.Icon) null')
    }
    const build = readFileSync(".ci/customize-android.py", "utf8")
    expect(build).toContain("public Bitmap getLargeIcon(Context context)")
    expect(build).toContain("android.os.Build.MANUFACTURER)) return null;")
  })
})
