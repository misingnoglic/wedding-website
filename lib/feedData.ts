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
  declinedGuestIds: string[]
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

export type FeedSort = 'posted_desc' | 'posted_asc' | 'taken_desc' | 'taken_asc'
export type GridSort =
  | 'posted_desc'
  | 'posted_asc'
  | 'taken_desc'
  | 'taken_asc'
  | 'people_desc'
  | 'people_asc'

export interface GridMediaItem {
  postId: string
  postedByName: string
  postCaption: string | null
  postEvent: string | null
  postCreatedAt: string
  peopleCount: number
  media: FeedMediaItem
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
  sort?: FeedSort
  pinnedOnly?: boolean
  since?: Date | null
  limit?: number
  cursor?: string | null
}

export interface GridFilterOptions {
  event?: string | null
  kind?: 'photo' | 'video' | null
  source?: 'guest' | 'professional' | null
  takenByGuestId?: string | null
  taggedGuestIds?: string[]
  sort?: GridSort
  limit?: number
  cursor?: string | null
}

const mediaInclude = {
  tags: {
    include: {
      guest: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'asc' as const },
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
          kind: true,
          guestId: true,
          confirmedCount: true,
          guest: { select: { name: true } },
        },
      },
      declines: {
        select: { guestId: true },
      },
    },
  },
}

type RawMediaWithRelations = Prisma.MediaGetPayload<{ include: typeof mediaInclude }>

async function hydrateMediaItem(m: RawMediaWithRelations): Promise<FeedMediaItem> {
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
  const muxPlaybackToken = m.muxPlaybackId ? signMuxToken(m.muxPlaybackId, 'v') : null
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
    faces: m.faces.map((f) => {
      const isPersonGroup = f.group?.kind === 'person'
      return {
        id: f.id,
        boxX: f.boxX,
        boxY: f.boxY,
        boxW: f.boxW,
        boxH: f.boxH,
        state: f.state,
        groupId: f.groupId,
        groupGuestId: isPersonGroup ? (f.group?.guestId ?? null) : null,
        groupGuestName: isPersonGroup ? (f.group?.guest?.name ?? null) : null,
        groupConfirmedCount: isPersonGroup ? (f.group?.confirmedCount ?? 0) : 0,
        declinedGuestIds: f.declines.map((d) => d.guestId),
      }
    }),
  }
}

const postInclude = {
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
    orderBy: { createdAt: 'desc' as const },
    select: {
      guestId: true,
      guest: { select: { id: true, name: true } },
    },
  },
  comments: {
    where: { hiddenAt: null },
    orderBy: { createdAt: 'asc' as const },
    include: {
      guest: { select: { id: true, name: true, familyId: true } },
    },
  },
  media: {
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
    include: mediaInclude,
  },
}

export async function loadFeedPosts(options: FeedFilterOptions): Promise<{
  posts: FeedPostItem[]
  nextCursor: string | null
}> {
  const limit = Math.min(Math.max(options.limit ?? 24, 1), 60)
  const sort: FeedSort = options.sort ?? 'posted_desc'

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

  let pageRows: Array<Prisma.PostGetPayload<{ include: typeof postInclude }>>
  let nextCursor: string | null = null

  if (!options.pinnedOnly && !options.postId && (sort === 'taken_desc' || sort === 'taken_asc')) {
    const offset = options.cursor ? Math.max(0, Number.parseInt(options.cursor, 10) || 0) : 0
    const candidates = await db.post.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        media: { select: { takenAt: true } },
      },
    })

    const withKey = candidates.map((p) => {
      const takenTimes = p.media
        .map((m) => m.takenAt?.getTime())
        .filter((t): t is number => typeof t === 'number' && !Number.isNaN(t))
      const createdMs = p.createdAt.getTime()
      const effectiveTakenMs =
        takenTimes.length === 0
          ? createdMs
          : sort === 'taken_desc'
            ? Math.max(...takenTimes)
            : Math.min(...takenTimes)
      return { id: p.id, createdMs, effectiveTakenMs }
    })

    withKey.sort((a, b) => {
      const diff =
        sort === 'taken_desc'
          ? b.effectiveTakenMs - a.effectiveTakenMs
          : a.effectiveTakenMs - b.effectiveTakenMs
      if (diff !== 0) return diff
      const createdDiff =
        sort === 'taken_desc' ? b.createdMs - a.createdMs : a.createdMs - b.createdMs
      if (createdDiff !== 0) return createdDiff
      return sort === 'taken_desc' ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id)
    })

    const slice = withKey.slice(offset, offset + limit + 1)
    const hasMore = slice.length > limit
    const pageIds = (hasMore ? slice.slice(0, limit) : slice).map((item) => item.id)
    nextCursor = hasMore ? String(offset + limit) : null

    if (pageIds.length === 0) {
      pageRows = []
    } else {
      const unordered = await db.post.findMany({
        where: { id: { in: pageIds } },
        include: postInclude,
      })
      const byId = new Map(unordered.map((p) => [p.id, p]))
      pageRows = pageIds
        .map((id) => byId.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
    }
  } else {
    const orderBy = options.pinnedOnly
      ? [{ pinnedAt: 'desc' as const }, { createdAt: 'desc' as const }]
      : sort === 'posted_asc'
        ? [{ createdAt: 'asc' as const }, { id: 'asc' as const }]
        : [{ createdAt: 'desc' as const }]

    const rows = await db.post.findMany({
      where,
      take: limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      orderBy,
      include: postInclude,
    })

    const hasMore = rows.length > limit
    pageRows = hasMore ? rows.slice(0, limit) : rows
    nextCursor = hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null
  }

  const posts: FeedPostItem[] = await Promise.all(
    pageRows.map(async (post) => {
      const profileKey =
        post.postedBy.profileMedia?.r2ThumbKey ??
        post.postedBy.profileMedia?.r2DisplayKey ??
        post.postedBy.profileMedia?.r2OriginalKey ??
        null

      const [postedByProfileUrl, media] = await Promise.all([
        signOptionalUrl(profileKey),
        Promise.all(post.media.map(hydrateMediaItem)),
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

export async function loadGridMedia(options: GridFilterOptions): Promise<{
  items: GridMediaItem[]
  nextCursor: string | null
  totalCount: number
}> {
  const limit = Math.min(Math.max(options.limit ?? 48, 1), 96)
  const sort: GridSort = options.sort ?? 'posted_desc'
  const offset = options.cursor ? Math.max(0, Number.parseInt(options.cursor, 10) || 0) : 0

  const postWhere: Prisma.PostWhereInput = {
    hiddenAt: null,
  }
  if (options.event && options.event !== 'ALL') {
    postWhere.event = options.event
  }
  if (options.source === 'professional') {
    postWhere.isProfessional = true
  } else if (options.source === 'guest') {
    postWhere.isProfessional = false
  }
  if (options.takenByGuestId) {
    postWhere.postedByGuestId = options.takenByGuestId
  }

  const where: Prisma.MediaWhereInput = {
    post: { is: postWhere },
  }
  if (options.kind === 'photo' || options.kind === 'video') {
    where.kind = options.kind
  }
  if (options.taggedGuestIds && options.taggedGuestIds.length > 0) {
    where.AND = options.taggedGuestIds.map((gid) => ({
      tags: { some: { guestId: gid } },
    }))
  }

  const candidates = await db.media.findMany({
    where,
    select: {
      id: true,
      takenAt: true,
      createdAt: true,
      sortOrder: true,
      post: { select: { createdAt: true } },
      _count: {
        select: {
          tags: true,
          faces: { where: { state: { not: 'dismissed' } } },
        },
      },
    },
  })

  const totalCount = candidates.length
  const withKeys = candidates.map((m) => {
    const postCreatedAt = m.post?.createdAt ?? m.createdAt
    const postedMs = postCreatedAt.getTime()
    const takenMs = (m.takenAt ?? postCreatedAt).getTime()
    const peopleCount = Math.max(m._count.faces, m._count.tags)
    return {
      id: m.id,
      postedMs,
      takenMs,
      peopleCount,
      sortOrder: m.sortOrder,
      createdMs: m.createdAt.getTime(),
    }
  })

  withKeys.sort((a, b) => {
    let diff = 0
    if (sort === 'posted_desc') {
      diff = b.postedMs - a.postedMs
      if (diff === 0) diff = a.sortOrder - b.sortOrder
      if (diff === 0) diff = a.createdMs - b.createdMs
    } else if (sort === 'posted_asc') {
      diff = a.postedMs - b.postedMs
      if (diff === 0) diff = a.sortOrder - b.sortOrder
      if (diff === 0) diff = a.createdMs - b.createdMs
    } else if (sort === 'taken_desc') {
      diff = b.takenMs - a.takenMs
      if (diff === 0) diff = b.postedMs - a.postedMs
    } else if (sort === 'taken_asc') {
      diff = a.takenMs - b.takenMs
      if (diff === 0) diff = a.postedMs - b.postedMs
    } else if (sort === 'people_desc') {
      diff = b.peopleCount - a.peopleCount
      if (diff === 0) diff = b.postedMs - a.postedMs
    } else if (sort === 'people_asc') {
      diff = a.peopleCount - b.peopleCount
      if (diff === 0) diff = b.postedMs - a.postedMs
    }
    if (diff !== 0) return diff
    return b.id.localeCompare(a.id)
  })

  const slice = withKeys.slice(offset, offset + limit + 1)
  const hasMore = slice.length > limit
  const pageSlice = hasMore ? slice.slice(0, limit) : slice
  const pageIds = pageSlice.map((item) => item.id)
  const nextCursor = hasMore ? String(offset + limit) : null

  if (pageIds.length === 0) {
    return { items: [], nextCursor: null, totalCount }
  }

  const rows = await db.media.findMany({
    where: { id: { in: pageIds } },
    include: {
      ...mediaInclude,
      post: {
        select: {
          id: true,
          caption: true,
          event: true,
          createdAt: true,
          isProfessional: true,
          photographerCredit: true,
          postedBy: { select: { name: true } },
        },
      },
    },
  })

  const byId = new Map(rows.map((r) => [r.id, r]))
  const peopleById = new Map(pageSlice.map((item) => [item.id, item.peopleCount]))

  const orderedRows = pageIds
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))

  const items: GridMediaItem[] = await Promise.all(
    orderedRows.map(async (row) => {
      const media = await hydrateMediaItem(row)
      const post = row.post
      const postedByName =
        post?.isProfessional && post.photographerCredit
          ? post.photographerCredit
          : post?.postedBy.name ?? 'Guest'
      return {
        postId: post?.id ?? '',
        postedByName,
        postCaption: post?.caption ?? null,
        postEvent: post?.event ?? null,
        postCreatedAt: (post?.createdAt ?? row.createdAt).toISOString(),
        peopleCount: peopleById.get(row.id) ?? Math.max(media.faces.length, media.tags.length),
        media,
      }
    })
  )

  return { items, nextCursor, totalCount }
}
