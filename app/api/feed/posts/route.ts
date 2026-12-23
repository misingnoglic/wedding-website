import { NextResponse } from 'next/server'
import { after } from 'next/server'
import { Redis } from '@upstash/redis'
import { db } from '@/lib/db'
import { getOptionalSession, getOptionalSessionIdentity } from '@/lib/auth'
import { loadFeedPosts, type FeedSort } from '@/lib/feedData'
import { guessWeddingEvent, isWeddingEvent } from '@/lib/feedEvents'
import { enqueueFaceJobs } from '@/lib/faceQueue'
import { parseAndVerifyUploadTicket, type VerifiedUploadTicket } from '@/lib/uploadTicket'

const FEED_LATEST_KEY = 'feed:latest_post_at'
const redisUrl = process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN
const feedRedis =
  redisUrl && redisToken ? new Redis({ url: redisUrl, token: redisToken }) : null

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const sinceParam = searchParams.get('since')
  const sinceDate = sinceParam ? new Date(sinceParam) : null
  const hasValidSince = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()))

  // Fast path for live-feed polling: verify session identity and check Upstash Redis
  // before touching Postgres or signing R2 URLs.
  if (hasValidSince && sinceDate && feedRedis) {
    const identity = await getOptionalSessionIdentity()
    if (!identity) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }
    try {
      const latestIso = await feedRedis.get<string>(FEED_LATEST_KEY)
      if (latestIso && Date.parse(latestIso) <= sinceDate.getTime()) {
        return NextResponse.json({ posts: [], nextCursor: null })
      }
    } catch {
      // Fall through to Postgres if Redis is momentarily unavailable
    }
  }

  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const postId = searchParams.get('postId')
  const event = searchParams.get('event')
  const kindParam = searchParams.get('kind')
  const sourceParam = searchParams.get('source')
  const takenByGuestId = searchParams.get('takenBy')
  const taggedParam = searchParams.get('tagged')
  const sortParam = searchParams.get('sort')
  const cursor = searchParams.get('cursor')
  const limit = Number.parseInt(searchParams.get('limit') || '24', 10)

  const validSorts: FeedSort[] = ['posted_desc', 'posted_asc', 'taken_desc', 'taken_asc']
  const sort: FeedSort = validSorts.includes(sortParam as FeedSort)
    ? (sortParam as FeedSort)
    : 'posted_desc'

  const taggedGuestIds = taggedParam
    ? taggedParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    : []

  const result = await loadFeedPosts({
    viewerFamilyId: session.family.id,
    viewerGuestId: session.guestId ?? session.family.guests[0]?.id ?? null,
    viewerIsAdmin: session.family.adminRole === 'FULL',
    postId,
    event,
    kind: kindParam === 'photo' || kindParam === 'video' ? kindParam : null,
    source: sourceParam === 'guest' || sourceParam === 'professional' ? sourceParam : null,
    takenByGuestId,
    taggedGuestIds,
    sort,
    since: hasValidSince ? sinceDate : null,
    cursor,
    limit: Number.isNaN(limit) ? 24 : limit,
  })

  // Seed Redis watermark on cold cache so subsequent idle polls skip Postgres
  if (hasValidSince && sinceDate && feedRedis) {
    const newestIso = result.posts[0]?.createdAt ?? sinceDate.toISOString()
    feedRedis.set(FEED_LATEST_KEY, newestIso).catch(() => {})
  }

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
  const caption =
    typeof body?.caption === 'string' && body.caption.trim()
      ? body.caption.trim().slice(0, 2000)
      : null

  if (rawMedia.length === 0 && !caption) {
    return NextResponse.json(
      { error: 'Add a photo, video, or note to post.' },
      { status: 400 }
    )
  }
  if (rawMedia.length > 1000) {
    return NextResponse.json({ error: 'Maximum 1000 items per post.' }, { status: 400 })
  }

  // Pick posting guest: explicit (must belong to family) → session.guestId → first guest in family
  const requestedGuestId = body?.postedByGuestId ?? session.guestId
  const postingGuest =
    session.family.guests.find((g) => g.id === requestedGuestId) ?? session.family.guests[0]

  if (!postingGuest) {
    return NextResponse.json({ error: 'No guest found for this family.' }, { status: 400 })
  }

  // Verify every media item carries a valid HMAC upload ticket minted by this family,
  // and derive kind, muxAssetId, and muxPlaybackId strictly from the verified ticket.
  const seenIds = new Set<string>()
  const seenKeys = new Set<string>()
  const verifiedTickets = new Map<string, VerifiedUploadTicket>()
  for (const m of rawMedia) {
    if (
      typeof m?.mediaId !== 'string' ||
      typeof m?.r2OriginalKey !== 'string' ||
      seenIds.has(m.mediaId) ||
      seenKeys.has(m.r2OriginalKey)
    ) {
      return NextResponse.json(
        { error: 'Invalid or duplicate media item in post.' },
        { status: 400 }
      )
    }
    const verified = parseAndVerifyUploadTicket(m.uploadTicket, {
      familyId: session.family.id,
      mediaId: m.mediaId,
      r2Key: m.r2OriginalKey,
    })
    if (!verified || (verified.kind !== 'photo' && verified.kind !== 'video')) {
      return NextResponse.json(
        { error: 'Invalid or expired upload authorization. Please re-upload your media.' },
        { status: 403 }
      )
    }
    seenIds.add(m.mediaId)
    seenKeys.add(m.r2OriginalKey)
    verifiedTickets.set(m.mediaId, verified)
  }

  // Prevent ticket replay or claiming an already-attached R2 key
  if (rawMedia.length > 0) {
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
        { error: 'One or more uploaded items were already posted.' },
        { status: 409 }
      )
    }
  }

  const firstTakenAt = rawMedia.find((m) => m.takenAt)?.takenAt ?? null
  const event = isWeddingEvent(body?.event)
    ? body.event
    : guessWeddingEvent(firstTakenAt)

  const post = await db.post.create({
    data: {
      postedByGuestId: postingGuest.id,
      caption,
      event,
      ...(rawMedia.length > 0
        ? {
            media: {
              create: rawMedia.map((m, idx) => {
                const ticket = verifiedTickets.get(m.mediaId)!
                const kind = ticket.kind as 'photo' | 'video'
                return {
                  id: ticket.mediaId,
                  kind,
                  r2OriginalKey: ticket.r2Key,
                  muxAssetId: kind === 'video' ? ticket.muxAssetId : null,
                  muxPlaybackId: kind === 'video' ? ticket.muxPlaybackId : null,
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
          }
        : {}),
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
    viewerIsAdmin: session.family.adminRole === 'FULL',
    postId: post.id,
    limit: 1,
  })
  const created = posts[0] ?? null

  if (feedRedis) {
    feedRedis.set(FEED_LATEST_KEY, created?.createdAt ?? new Date().toISOString()).catch(() => {})
  }

  return NextResponse.json({
    postId: post.id,
    mediaIds,
    post: created,
  })
}
