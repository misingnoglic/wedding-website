import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { signR2ViewUrl } from '@/lib/r2'
import { signMuxToken } from '@/lib/mux'

export const attendingAnyEventWhere: Prisma.GuestWhereInput = {
  OR: [
    { isAttendingWedding: true },
    { isAttendingWelcome: true },
    {
      isAttendingRehearsalDinner: true,
      family: { isRehearsalDinnerInvited: true },
    },
  ],
}

export interface FeedTagItem {
  id: string
  guestId: string
  guestName: string
  faceId: string | null
  source: string
}

export interface FeedFaceItem {
  id: string
  boxX: number
  boxY: number
  boxW: number
  boxH: number
  state: string
  groupId: string | null
  groupGuestId: string | null
  groupGuestName: string | null
  groupConfirmedCount: number
}

export interface FeedMediaItem {
  id: string
  kind: string
  thumbUrl: string | null
  displayUrl: string | null
  fullUrl: string | null
  muxPlaybackId: string | null
  muxPlaybackToken: string | null
  muxThumbToken: string | null
  muxStatus: string | null
  takenAt: string | null
  width: number | null
  height: number | null
  durationSec: number | null
  wasShrunk: boolean
  faceStatus: string
  tags: FeedTagItem[]
  faces: FeedFaceItem[]
}

export interface FeedCommentItem {
  id: string
  guestId: string
  guestName: string
  body: string
  createdAt: string
  canDelete: boolean
}

export interface FeedPostItem {
  id: string
  postedByGuestId: string
  postedByName: string
  postedByProfileUrl: string | null
  caption: string | null
  event: string | null
  isProfessional: boolean
  photographerCredit: string | null
  pinnedAt: string | null
  createdAt: string
  canEdit: boolean
  likeCount: number
  likedByMe: boolean
  likedBy: Array<{ id: string; name: string }>
  media: FeedMediaItem[]
  comments: FeedCommentItem[]
}

export interface GuestDirectoryItem {
  id: string
  name: string
  profileThumbUrl: string | null
}

async function signOptionalUrl(
  key: string | null | undefined,
  downloadFilename?: string
): Promise<string | null> {
  if (!key) return null
  try {
    return await signR2ViewUrl(key, downloadFilename ? { downloadFilename } : undefined)
  } catch {
    return null
  }
}

export async function loadGuestDirectory(): Promise<GuestDirectoryItem[]> {
  const guests = await db.guest.findMany({
    where: attendingAnyEventWhere,
    select: {
      id: true,
      name: true,
      profileMedia: {
        select: { r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
      },
    },
    orderBy: { name: 'asc' },
  })

  return Promise.all(
    guests.map(async (g) => {
      const key =
        g.profileMedia?.r2ThumbKey ??
        g.profileMedia?.r2DisplayKey ??
        g.profileMedia?.r2OriginalKey ??
        null
      return {
        id: g.id,
        name: g.name,
        profileThumbUrl: await signOptionalUrl(key),
      }
    })
  )
}

export interface FeedFilterOptions {
  viewerFamilyId: string
  viewerGuestId: string | null
  viewerIsAdmin: boolean
  postId?: string | null
  event?: string | null
  kind?: 'photo' | 'video' | null
  source?: 'guest' | 'professional' | null
  takenByGuestId?: string | null
  taggedGuestIds?: string[]
  pinnedOnly?: boolean
  since?: Date | null
  limit?: number
  cursor?: string | null
}

export async function loadFeedPosts(options: FeedFilterOptions): Promise<{
  posts: FeedPostItem[]
  nextCursor: string | null
}> {
  const limit = Math.min(Math.max(options.limit ?? 24, 1), 60)

  const where: Record<string, unknown> = {
    hiddenAt: null,
  }

  if (options.postId) {
    where.id = options.postId
  }
  if (options.pinnedOnly) {
    where.pinnedAt = { not: null }
  }
  if (options.since && !Number.isNaN(options.since.getTime())) {
    where.createdAt = { gt: options.since }
  }
  if (options.event && options.event !== 'ALL') {
    where.event = options.event
  }
  if (options.source === 'professional') {
    where.isProfessional = true
  } else if (options.source === 'guest') {
    where.isProfessional = false
  }
  if (options.takenByGuestId) {
    where.postedByGuestId = options.takenByGuestId
  }

  const mediaFilters: Array<Record<string, unknown>> = []
  if (options.kind === 'photo' || options.kind === 'video') {
    mediaFilters.push({ kind: options.kind })
  }
  if (options.taggedGuestIds && options.taggedGuestIds.length > 0) {
    // Every selected person must appear in at least one media item of the post
    // (or in the same photo when filtering by multiple people).
    mediaFilters.push({
      AND: options.taggedGuestIds.map((gid) => ({
        tags: { some: { guestId: gid } },
      })),
    })
  }
  if (mediaFilters.length > 0) {
    where.media = { some: { AND: mediaFilters } }
  }

  const rows = await db.post.findMany({
    where,
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    orderBy: options.pinnedOnly
      ? [{ pinnedAt: 'desc' }, { createdAt: 'desc' }]
      : [{ createdAt: 'desc' }],
    include: {
      postedBy: {
        select: {
          id: true,
          name: true,
          familyId: true,
          profileMedia: {
            select: { r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
          },
        },
      },
      likes: {
        orderBy: { createdAt: 'desc' },
        select: {
          guestId: true,
          guest: { select: { id: true, name: true } },
        },
      },
      comments: {
        where: { hiddenAt: null },
        orderBy: { createdAt: 'asc' },
        include: {
          guest: { select: { id: true, name: true, familyId: true } },
        },
      },
      media: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          tags: {
            include: {
              guest: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
          faces: {
            where: { state: { not: 'dismissed' } },
            select: {
              id: true,
              boxX: true,
              boxY: true,
              boxW: true,
              boxH: true,
              state: true,
              groupId: true,
              group: {
                select: {
                  guestId: true,
                  confirmedCount: true,
                  guest: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
  })

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const nextCursor = hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null

  const posts: FeedPostItem[] = await Promise.all(
    pageRows.map(async (post) => {
      const profileKey =
        post.postedBy.profileMedia?.r2ThumbKey ??
        post.postedBy.profileMedia?.r2DisplayKey ??
        post.postedBy.profileMedia?.r2OriginalKey ??
        null

      const [postedByProfileUrl, media] = await Promise.all([
        signOptionalUrl(profileKey),
        Promise.all(
          post.media.map(async (m): Promise<FeedMediaItem> => {
            const isVideo = m.kind === 'video'
            const thumbKey = isVideo ? m.r2ThumbKey : (m.r2ThumbKey ?? m.r2DisplayKey ?? m.r2OriginalKey)
            const displayKey = isVideo ? m.r2DisplayKey : (m.r2DisplayKey ?? m.r2FullKey ?? m.r2OriginalKey)
            const fullKey = m.r2FullKey ?? m.r2OriginalKey
            const [thumbUrl, displayUrl, fullUrl] = await Promise.all([
              signOptionalUrl(thumbKey),
              signOptionalUrl(displayKey),
              signOptionalUrl(
                fullKey,
                m.originalFilename ?? `wedding-${m.id}.${isVideo ? 'mp4' : 'jpg'}`
              ),
            ])
            const muxPlaybackToken = m.muxPlaybackId
              ? signMuxToken(m.muxPlaybackId, 'v')
              : null
            const muxThumbToken = m.muxPlaybackId
              ? signMuxToken(m.muxPlaybackId, 't', 60 * 60 * 6, { width: 640 })
              : null
            // Signed Mux image URLs reject extra query params next to ?token=,
            // so width=640 is embedded inside muxThumbToken when signing is enabled.
            const videoPosterUrl =
              isVideo && m.muxPlaybackId
                ? muxThumbToken
                  ? `https://image.mux.com/${m.muxPlaybackId}/thumbnail.jpg?token=${muxThumbToken}`
                  : `https://image.mux.com/${m.muxPlaybackId}/thumbnail.jpg?width=640`
                : null

            return {
              id: m.id,
              kind: m.kind,
              thumbUrl: isVideo ? (videoPosterUrl ?? thumbUrl) : thumbUrl,
              displayUrl: isVideo ? (videoPosterUrl ?? displayUrl) : displayUrl,
              fullUrl,
              muxPlaybackId: m.muxPlaybackId,
              muxPlaybackToken,
              muxThumbToken,
              muxStatus: m.muxStatus,
              takenAt: m.takenAt ? m.takenAt.toISOString() : null,
              width: m.width,
              height: m.height,
              durationSec: m.durationSec,
              wasShrunk: m.wasShrunk,
              faceStatus: m.faceStatus,
              tags: m.tags.map((t) => ({
                id: t.id,
                guestId: t.guestId,
                guestName: t.guest.name,
                faceId: t.faceId,
                source: t.source,
              })),
              faces: m.faces.map((f) => ({
                id: f.id,
                boxX: f.boxX,
                boxY: f.boxY,
                boxW: f.boxW,
                boxH: f.boxH,
                state: f.state,
                groupId: f.groupId,
                groupGuestId: f.group?.guestId ?? null,
                groupGuestName: f.group?.guest?.name ?? null,
                groupConfirmedCount: f.group?.confirmedCount ?? 0,
              })),
            }
          })
        ),
      ])

      return {
        id: post.id,
        postedByGuestId: post.postedBy.id,
        postedByName: post.postedBy.name,
        postedByProfileUrl,
        caption: post.caption,
        event: post.event,
        isProfessional: post.isProfessional,
        photographerCredit: post.photographerCredit,
        pinnedAt: post.pinnedAt ? post.pinnedAt.toISOString() : null,
        createdAt: post.createdAt.toISOString(),
        canEdit: options.viewerIsAdmin || post.postedBy.familyId === options.viewerFamilyId,
        likeCount: post.likes.length,
        likedByMe: options.viewerGuestId
          ? post.likes.some((l) => l.guestId === options.viewerGuestId)
          : false,
        likedBy: post.likes.map((l) => ({ id: l.guest.id, name: l.guest.name })),
        media,
        comments: post.comments.map((c) => ({
          id: c.id,
          guestId: c.guest.id,
          guestName: c.guest.name,
          body: c.body,
          createdAt: c.createdAt.toISOString(),
          canDelete: options.viewerIsAdmin || c.guest.familyId === options.viewerFamilyId,
        })),
      }
    })
  )

  return { posts, nextCursor }
}
