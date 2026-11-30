import { NextResponse } from 'next/server'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { loadFeedPosts } from '@/lib/feedData'
import { guessWeddingEvent, isWeddingEvent } from '@/lib/feedEvents'
import { enqueueFaceJobs } from '@/lib/faceQueue'
import { verifyUploadTicket } from '@/lib/uploadTicket'

export async function GET(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const event = searchParams.get('event')
  const kindParam = searchParams.get('kind')
  const sourceParam = searchParams.get('source')
  const takenByGuestId = searchParams.get('takenBy')
  const taggedParam = searchParams.get('tagged')
  const cursor = searchParams.get('cursor')
  const limit = Number.parseInt(searchParams.get('limit') || '24', 10)

  const taggedGuestIds = taggedParam
    ? taggedParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  const result = await loadFeedPosts({
    viewerFamilyId: session.family.id,
    viewerGuestId: session.guestId ?? session.family.guests[0]?.id ?? null,
    viewerIsAdmin: session.family.isAdmin,
    event,
    kind: kindParam === 'photo' || kindParam === 'video' ? kindParam : null,
    source: sourceParam === 'guest' || sourceParam === 'professional' ? sourceParam : null,
    takenByGuestId,
    taggedGuestIds,
    cursor,
    limit: Number.isNaN(limit) ? 24 : limit,
  })

  return NextResponse.json(result)
}

interface IncomingMediaItem {
  mediaId: string
  kind?: 'photo' | 'video'
  r2OriginalKey?: string | null
  uploadTicket?: string
  muxAssetId?: string | null
  muxPlaybackId?: string | null
  originalFilename?: string | null
  mimeType?: string | null
  fileSizeBytes?: number | null
  contentHash?: string | null
  takenAt?: string | null
  width?: number | null
  height?: number | null
  wasShrunk?: boolean
}

export async function POST(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    caption?: string | null
    event?: string | null
    postedByGuestId?: string | null
    media?: IncomingMediaItem[]
  } | null

  const rawMedia = Array.isArray(body?.media) ? body.media : []
  if (rawMedia.length === 0) {
    return NextResponse.json({ error: 'At least one photo is required.' }, { status: 400 })
  }
  if (rawMedia.length > 50) {
    return NextResponse.json({ error: 'Maximum 50 items per post.' }, { status: 400 })
  }

  // Pick posting guest: explicit (must belong to family) → session.guestId → first guest in family
  const requestedGuestId = body?.postedByGuestId ?? session.guestId
  const postingGuest =
    session.family.guests.find((g) => g.id === requestedGuestId) ?? session.family.guests[0]

  if (!postingGuest) {
    return NextResponse.json({ error: 'No guest found for this family.' }, { status: 400 })
  }

  // Verify every media item carries a valid HMAC upload ticket minted by this family
  const seenIds = new Set<string>()
  const seenKeys = new Set<string>()
  for (const m of rawMedia) {
    if (
      typeof m?.mediaId !== 'string' ||
      typeof m?.r2OriginalKey !== 'string' ||
      seenIds.has(m.mediaId) ||
      seenKeys.has(m.r2OriginalKey) ||
      !verifyUploadTicket(m.uploadTicket, {
        familyId: session.family.id,
        mediaId: m.mediaId,
        r2Key: m.r2OriginalKey,
      })
    ) {
      return NextResponse.json(
        { error: 'Invalid or expired upload authorization. Please re-upload your photos.' },
        { status: 403 }
      )
    }
    seenIds.add(m.mediaId)
    seenKeys.add(m.r2OriginalKey)
  }

  // Prevent ticket replay or claiming an already-attached R2 key
  const alreadyClaimed = await db.media.findFirst({
    where: {
      OR: [
        { id: { in: Array.from(seenIds) } },
        { r2OriginalKey: { in: Array.from(seenKeys) } },
      ],
    },
    select: { id: true },
  })
  if (alreadyClaimed) {
    return NextResponse.json(
      { error: 'One or more uploaded photos were already posted.' },
      { status: 409 }
    )
  }

  const firstTakenAt = rawMedia.find((m) => m.takenAt)?.takenAt ?? null
  const event = isWeddingEvent(body?.event) ? body.event : guessWeddingEvent(firstTakenAt)
  const caption =
    typeof body?.caption === 'string' && body.caption.trim()
      ? body.caption.trim().slice(0, 2000)
      : null

  const post = await db.post.create({
    data: {
      postedByGuestId: postingGuest.id,
      caption,
      event,
      media: {
        create: rawMedia.map((m, idx) => {
          const kind = m.kind === 'video' ? 'video' : 'photo'
          return {
            id: m.mediaId,
            kind,
            r2OriginalKey: m.r2OriginalKey ?? null,
            muxAssetId: m.muxAssetId ?? null,
            muxPlaybackId: m.muxPlaybackId ?? null,
            muxStatus: kind === 'video' ? 'preparing' : null,
            originalFilename: m.originalFilename ?? null,
            mimeType: m.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
            fileSizeBytes: typeof m.fileSizeBytes === 'number' ? m.fileSizeBytes : null,
            contentHash: m.contentHash ?? null,
            takenAt: m.takenAt ? new Date(m.takenAt) : null,
            width: typeof m.width === 'number' ? m.width : null,
            height: typeof m.height === 'number' ? m.height : null,
            wasShrunk: Boolean(m.wasShrunk),
            faceStatus: kind === 'video' ? 'skipped' : 'waiting',
            sortOrder: idx,
          }
        }),
      },
    },
    select: { id: true, media: { select: { id: true, kind: true } } },
  })

  const photoMediaIds = post.media.filter((m) => m.kind === 'photo').map((m) => m.id)
  if (photoMediaIds.length > 0) {
    after(() => enqueueFaceJobs(photoMediaIds))
  }
  const mediaIds = post.media.map((m) => m.id)

  const { posts } = await loadFeedPosts({
    viewerFamilyId: session.family.id,
    viewerGuestId: postingGuest.id,
    viewerIsAdmin: session.family.isAdmin,
    postId: post.id,
    limit: 1,
  })
  const created = posts[0] ?? null

  return NextResponse.json({
    postId: post.id,
    mediaIds,
    post: created,
  })
}
