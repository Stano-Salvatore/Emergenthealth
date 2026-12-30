import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

const head = readFileSync("android-widget/EmergyHeadService.java", "utf8")
const plugin = readFileSync("android-widget/EmergyBubblePlugin.java", "utf8")

describe("floating Emergy position", () => {
  it("starts centered near the top and restores where he was dropped", () => {
    const place = head.slice(head.indexOf("private void placeHead()"), head.indexOf("private void savePosition()"))
    expect(place).toContain("int x = (area.x - dp(56)) / 2")
    expect(place).toContain("int y = dp(160)")
    expect(place).toContain("prefs.getInt(EmergyBubblePlugin.POSITION_X")
    expect(place).toContain("prefs.getInt(EmergyBubblePlugin.POSITION_Y")
    expect(place).toContain("clamp(x, 0, area.x - dp(64))")
    expect(place).toContain("clamp(y, 0, area.y - dp(60))")
  })

  it("saves a normal drop and still dismisses on the bottom target", () => {
    const up = head.slice(head.indexOf("case MotionEvent.ACTION_UP:"), head.indexOf("case MotionEvent.ACTION_CANCEL:"))
    expect(up).toContain("boolean drop = dragged && overDropTarget()")
    expect(up).toContain("EmergyBubblePlugin.setKeepHead(EmergyHeadService.this, false)")
    expect(up).toContain("if (!dragged) { v.performClick(); openApp(); }")
    expect(up).toContain("else savePosition()")
  })

  it("forgets the saved spot only when he is put away or newly enabled", () => {
    const keep = plugin.slice(plugin.indexOf("static void setKeepHead"), plugin.indexOf("static void ensureHeadRunning"))
    expect(keep).toContain("if (!keep || !prefs.getBoolean(KEEP_KEY, false))")
    expect(keep).toContain("edit.remove(POSITION_X).remove(POSITION_Y)")
  })

  it("opens the chat centered across the screen, independent of the head", () => {
    expect(head).toContain("Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL")
  })
})
