import { auth } from "@/auth"
import { saveGoals } from "@/lib/goals"
import { NextResponse } from "next/server"

export async function PATCH(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const userId = session.user.id

  const { heightCm } = await req.json()
  if (typeof heightCm !== "number" || heightCm < 50 || heightCm > 300) {
    return NextResponse.json({ error: "heightCm must be a number between 50 and 300" }, { status: 400 })
  }

  await saveGoals(userId, { heightCm })

  return NextResponse.json({ ok: true, heightCm })
}
