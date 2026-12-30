import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { userToday } from "@/lib/user-timezone"
import { markHealthDataChanged } from "@/lib/insights-invalidate"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const habit = await prisma.habit.findFirst({
    where: { id, userId: session.user.id },
  })
  if (!habit) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const dateStr = body.date ?? await userToday(session.user.id)
  const dateObj = new Date(dateStr)
  if (Number.isNaN(dateObj.getTime())) return NextResponse.json({ error: "bad date" }, { status: 400 })
  dateObj.setUTCHours(0, 0, 0, 0)

  // Done and skipped are exclusive: ticking a day the user had skipped
  // withdraws the skip.
  const [, completion] = await prisma.$transaction([
    prisma.habitSkip.deleteMany({ where: { habitId: id, userId: session.user.id, date: dateObj } }),
    prisma.habitCompletion.upsert({
      where: { habitId_date: { habitId: id, date: dateObj } },
      create: { habitId: id, userId: session.user.id, date: dateObj },
      update: {},
    }),
  ])

  void markHealthDataChanged(session.user.id)

  return NextResponse.json(completion)
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const dateStr = body.date ?? await userToday(session.user.id)
  const dateObj = new Date(dateStr)
  if (Number.isNaN(dateObj.getTime())) return NextResponse.json({ error: "bad date" }, { status: 400 })
  dateObj.setUTCHours(0, 0, 0, 0)

  // Un-ticking settles nothing: Home shows a skipped habit as ticked, and
  // clearing only the completion left the skip, so it came back ticked on
  // reload. Done and skipped are exclusive, so for the Habits page, which
  // sends this only for a completion, the skip delete finds nothing.
  await prisma.$transaction([
    prisma.habitCompletion.deleteMany({ where: { habitId: id, userId: session.user.id, date: dateObj } }),
    prisma.habitSkip.deleteMany({ where: { habitId: id, userId: session.user.id, date: dateObj } }),
  ])

  void markHealthDataChanged(session.user.id)

  return NextResponse.json({ success: true })
}
