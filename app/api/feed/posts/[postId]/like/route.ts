import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'

export async function POST(
  _req: Request,
  context: { params: Promise<{ postId: string }> }
) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const guest =
    session.family.guests.find((g) => g.id === session.guestId) ?? session.family.guests[0]
  if (!guest) {
    return NextResponse.json({ error: 'No guest found' }, { status: 400 })
  }

  const { postId } = await context.params
  const existing = await db.like.findUnique({
    where: { postId_guestId: { postId, guestId: guest.id } },
  })

  if (existing) {
    await db.like.delete({ where: { postId_guestId: { postId, guestId: guest.id } } })
  } else {
    await db.like.create({ data: { postId, guestId: guest.id } })
  }

  const likeCount = await db.like.count({ where: { postId } })
  return NextResponse.json({ liked: !existing, likeCount })
}
