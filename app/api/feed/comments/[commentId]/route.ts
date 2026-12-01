import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ commentId: string }> }
) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { commentId } = await context.params
  const comment = await db.comment.findUnique({
    where: { id: commentId },
    select: { id: true, guest: { select: { familyId: true } } },
  })
  if (!comment) {
    return NextResponse.json({ error: 'Comment not found' }, { status: 404 })
  }
  if (!session.isAdmin && comment.guest.familyId !== session.familyId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await db.comment.delete({ where: { id: commentId } })
  return NextResponse.json({ deleted: true })
}
