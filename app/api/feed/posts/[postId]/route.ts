import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { deleteR2Objects } from '@/lib/r2'
import { deleteMuxAsset } from '@/lib/mux'
import { isWeddingEvent } from '@/lib/feedEvents'

export async function PATCH(
  req: Request,
  context: { params: Promise<{ postId: string }> }
) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { postId } = await context.params
  const post = await db.post.findUnique({
    where: { id: postId },
    select: {
      id: true,
      postedBy: { select: { familyId: true } },
      _count: { select: { media: true } },
    },
  })
  if (!post) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }
  if (!session.isAdmin && post.postedBy.familyId !== session.familyId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = (await req.json().catch(() => null)) as {
    caption?: string | null
    event?: string | null
  } | null

  const data: { caption?: string | null; event?: string } = {}
  if (body && 'caption' in body) {
    const cleaned =
      typeof body.caption === 'string' && body.caption.trim()
        ? body.caption.trim().slice(0, 2000)
        : null
    if (post._count.media === 0 && !cleaned) {
      return NextResponse.json({ error: 'A text note cannot be empty.' }, { status: 400 })
    }
    data.caption = cleaned
  }
  if (isWeddingEvent(body?.event)) {
    data.event = body.event
  }

  const updated = await db.post.update({
    where: { id: postId },
    data,
    select: { id: true, caption: true, event: true },
  })

  return NextResponse.json({ post: updated })
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ postId: string }> }
) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { postId } = await context.params
  const post = await db.post.findUnique({
    where: { id: postId },
    include: {
      postedBy: { select: { familyId: true } },
      media: {
        select: {
          r2OriginalKey: true,
          r2FullKey: true,
          r2DisplayKey: true,
          r2ThumbKey: true,
          muxAssetId: true,
        },
      },
    },
  })
  if (!post) {
    return NextResponse.json({ error: 'Post not found' }, { status: 404 })
  }
  if (!session.isAdmin && post.postedBy.familyId !== session.familyId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await db.post.delete({ where: { id: postId } })

  const keys = post.media.flatMap((m) => [
    m.r2OriginalKey,
    m.r2FullKey,
    m.r2DisplayKey,
    m.r2ThumbKey,
  ])
  const muxAssetIds = post.media
    .map((m) => m.muxAssetId)
    .filter((id): id is string => Boolean(id))

  await Promise.all([
    deleteR2Objects(keys).catch((err) => {
      console.error('Failed to clean up R2 objects after post delete:', err)
    }),
    ...muxAssetIds.map((assetId) => deleteMuxAsset(assetId)),
  ])

  return NextResponse.json({ deleted: true })
}
