import { db } from '@/lib/db'

export interface GuestPhotoStats {
  picsUploadedByGuest: Map<string, number>
  partyPicsUploadedByFamily: Map<string, number>
  picsTaggedByGuest: Map<string, number>
  partyPicsTaggedByFamily: Map<string, number>
}

export interface UploadedPostRow {
  postedByGuestId: string
  familyId: string
  mediaCount: number
}

export interface TaggedMediaRow {
  mediaId: string
  guestId: string
  familyId: string
}

const FEED_MEDIA_KINDS = ['photo', 'video']

/**
 * Pure aggregation of uploaded and tagged photo/video counts per guest and per party (family).
 * Tagged counts deduplicate by mediaId so a photo with multiple party members only counts once.
 */
export function aggregateGuestPhotoStats(
  posts: UploadedPostRow[],
  tags: TaggedMediaRow[]
): GuestPhotoStats {
  const picsUploadedByGuest = new Map<string, number>()
  const partyPicsUploadedByFamily = new Map<string, number>()

  for (const post of posts) {
    if (post.mediaCount <= 0) continue
    picsUploadedByGuest.set(
      post.postedByGuestId,
      (picsUploadedByGuest.get(post.postedByGuestId) ?? 0) + post.mediaCount
    )
    partyPicsUploadedByFamily.set(
      post.familyId,
      (partyPicsUploadedByFamily.get(post.familyId) ?? 0) + post.mediaCount
    )
  }

  const taggedMediaByGuest = new Map<string, Set<string>>()
  const taggedMediaByFamily = new Map<string, Set<string>>()

  for (const tag of tags) {
    let guestSet = taggedMediaByGuest.get(tag.guestId)
    if (!guestSet) {
      guestSet = new Set()
      taggedMediaByGuest.set(tag.guestId, guestSet)
    }
    guestSet.add(tag.mediaId)

    let familySet = taggedMediaByFamily.get(tag.familyId)
    if (!familySet) {
      familySet = new Set()
      taggedMediaByFamily.set(tag.familyId, familySet)
    }
    familySet.add(tag.mediaId)
  }

  const picsTaggedByGuest = new Map<string, number>()
  for (const [guestId, mediaIds] of taggedMediaByGuest) {
    picsTaggedByGuest.set(guestId, mediaIds.size)
  }

  const partyPicsTaggedByFamily = new Map<string, number>()
  for (const [familyId, mediaIds] of taggedMediaByFamily) {
    partyPicsTaggedByFamily.set(familyId, mediaIds.size)
  }

  return {
    picsUploadedByGuest,
    partyPicsUploadedByFamily,
    picsTaggedByGuest,
    partyPicsTaggedByFamily,
  }
}

/**
 * Loads visible feed photo/video upload and tag counts per guest and per party (family).
 * Pass familyIds to restrict queries to a specific batch of families.
 */
export async function loadGuestPhotoStats(options?: {
  familyIds?: string[]
}): Promise<GuestPhotoStats> {
  const familyIds = options?.familyIds
  if (familyIds && familyIds.length === 0) {
    return aggregateGuestPhotoStats([], [])
  }

  const [posts, tags] = await Promise.all([
    db.post.findMany({
      where: {
        hiddenAt: null,
        ...(familyIds ? { postedBy: { familyId: { in: familyIds } } } : {}),
      },
      select: {
        postedByGuestId: true,
        postedBy: { select: { familyId: true } },
        _count: {
          select: {
            media: { where: { kind: { in: FEED_MEDIA_KINDS } } },
          },
        },
      },
    }),
    db.tag.findMany({
      where: {
        media: {
          kind: { in: FEED_MEDIA_KINDS },
          post: { is: { hiddenAt: null } },
        },
        ...(familyIds ? { guest: { familyId: { in: familyIds } } } : {}),
      },
      select: {
        mediaId: true,
        guestId: true,
        guest: { select: { familyId: true } },
      },
    }),
  ])

  return aggregateGuestPhotoStats(
    posts.map((p) => ({
      postedByGuestId: p.postedByGuestId,
      familyId: p.postedBy.familyId,
      mediaCount: p._count.media,
    })),
    tags.map((t) => ({
      mediaId: t.mediaId,
      guestId: t.guestId,
      familyId: t.guest.familyId,
    }))
  )
}
