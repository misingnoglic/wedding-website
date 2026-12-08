import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { recordCommentNotification } from '@/lib/feedNotifications'

export async function POST(
  req: Request,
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

  const body = (await req.json().catch(() => null)) as { body?: string } | null
  const text = typeof body?.body === 'string' ? body.body.trim().slice(0, 1000) : ''
  if (!text) {
    return NextResponse.json({ error: 'Comment cannot be empty' }, { status: 400 })
  }

  const { postId } = await context.params
  const post = await db.post.findFirst({
    where: {
      id: postId,
      ...(session.family.adminRole === 'FULL' ? {} : { hiddenAt: null }),
    },
    select: {
      id: true,
      postedByGuestId: true,
      postedBy: { select: { familyId: true } },
    },
  })
  if (!post) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }

  const comment = await db.comment.create({
    data: {
      postId,
      guestId: guest.id,
      body: text,
    },
    include: {
      guest: { select: { id: true, name: true } },
    },
  })

  await recordCommentNotification({
    postId,
    commentId: comment.id,
    commentBody: comment.body,
    postAuthorGuestId: post.postedByGuestId,
    postAuthorFamilyId: post.postedBy.familyId,
    actorGuestId: guest.id,
    actorGuestName: guest.name,
  }).catch(() => {})

  return NextResponse.json({
    comment: {
      id: comment.id,
      guestId: comment.guest.id,
      guestName: comment.guest.name,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      canDelete: true,
    },
  })
}
