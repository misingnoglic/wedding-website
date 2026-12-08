import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { recordLikeNotification, removeLikeNotification } from '@/lib/feedNotifications'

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

  const body = (await req.json().catch(() => null)) as { liked?: boolean } | null
  let desiredLiked: boolean
  if (typeof body?.liked === 'boolean') {
    desiredLiked = body.liked
  } else {
    const existing = await db.like.findUnique({
      where: { postId_guestId: { postId, guestId: guest.id } },
      select: { postId: true },
    })
    desiredLiked = !existing
  }

  if (desiredLiked) {
    await db.like.upsert({
      where: { postId_guestId: { postId, guestId: guest.id } },
      create: { postId, guestId: guest.id },
      update: {},
    })
    await recordLikeNotification({
      postId,
      postAuthorGuestId: post.postedByGuestId,
      postAuthorFamilyId: post.postedBy.familyId,
      actorGuestId: guest.id,
      actorGuestName: guest.name,
    }).catch(() => {})
  } else {
    await db.like.deleteMany({
      where: { postId, guestId: guest.id },
    })
    await removeLikeNotification({
      postId,
      actorGuestId: guest.id,
    }).catch(() => {})
  }

  const likeCount = await db.like.count({ where: { postId } })
  return NextResponse.json({ liked: desiredLiked, likeCount })
}
