import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { signR2ViewUrl } from '@/lib/r2'
import { signMuxToken } from '@/lib/mux'
import {
  groupNotifications,
  type GroupedNotificationItem,
  type NotificationActor,
  type RawNotificationRecord,
} from '@/lib/feedNotificationGrouping'

export {
  formatActorSummary,
  groupNotifications,
  type GroupedNotificationItem,
  type NotificationActor,
  type RawNotificationRecord,
} from '@/lib/feedNotificationGrouping'

export function buildNotificationScopeWhere(
  familyId: string,
  activeGuestId: string | null
): Prisma.NotificationQueueWhereInput {
  const andClauses: Prisma.NotificationQueueWhereInput[] = [
    { OR: [{ postId: null }, { post: { hiddenAt: null } }] },
    { OR: [{ commentId: null }, { comment: { hiddenAt: null } }] },
  ]

  if (activeGuestId) {
    andClauses.push({
      OR: [{ recipientGuestId: activeGuestId }, { recipientGuestId: null }],
    })
    andClauses.push({
      OR: [{ actorGuestId: null }, { actorGuestId: { not: activeGuestId } }],
    })
  }

  return {
    familyId,
    AND: andClauses,
  }
}

export async function countUnreadNotifications(
  familyId: string,
  activeGuestId: string | null
): Promise<number> {
  return db.notificationQueue.count({
    where: {
      ...buildNotificationScopeWhere(familyId, activeGuestId),
      readAt: null,
    },
  })
}

export async function markNotificationsRead(
  familyId: string,
  activeGuestId: string | null,
  ids?: string[]
): Promise<number> {
  const where: Prisma.NotificationQueueWhereInput = {
    ...buildNotificationScopeWhere(familyId, activeGuestId),
    readAt: null,
    ...(ids && ids.length > 0 ? { id: { in: ids } } : {}),
  }
  const result = await db.notificationQueue.updateMany({
    where,
    data: { readAt: new Date() },
  })
  return result.count
}

export async function loadGroupedNotifications(
  familyId: string,
  activeGuestId: string | null,
  limit = 120
): Promise<{
  items: GroupedNotificationItem[]
  unreadRowIds: string[]
}> {
  const rows = await db.notificationQueue.findMany({
    where: buildNotificationScopeWhere(familyId, activeGuestId),
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      actorGuest: {
        select: {
          id: true,
          name: true,
          profileMedia: {
            select: { r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
          },
        },
      },
      recipientGuest: {
        select: {
          id: true,
          name: true,
        },
      },
      comment: {
        select: {
          id: true,
          body: true,
        },
      },
      post: {
        select: {
          id: true,
          caption: true,
          media: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            take: 1,
            select: {
              id: true,
              kind: true,
              r2ThumbKey: true,
              r2DisplayKey: true,
              r2OriginalKey: true,
              muxPlaybackId: true,
            },
          },
        },
      },
    },
  })

  // Cache signed URLs per R2 key so repeated avatars/thumbnails sign once
  const signedUrlCache = new Map<string, Promise<string | null>>()
  const signKey = (key: string | null | undefined): Promise<string | null> => {
    if (!key) return Promise.resolve(null)
    let pending = signedUrlCache.get(key)
    if (!pending) {
      pending = signR2ViewUrl(key).catch(() => null)
      signedUrlCache.set(key, pending)
    }
    return pending
  }

  const rawRecords: RawNotificationRecord[] = await Promise.all(
    rows.map(async (row) => {
      const actorProfileKey =
        row.actorGuest?.profileMedia?.r2ThumbKey ??
        row.actorGuest?.profileMedia?.r2DisplayKey ??
        row.actorGuest?.profileMedia?.r2OriginalKey ??
        null

      const firstMedia = row.post?.media[0] ?? null
      let postThumbUrl: string | null = null
      if (firstMedia) {
        if (firstMedia.kind === 'video' && firstMedia.muxPlaybackId) {
          const muxThumbToken = signMuxToken(
            firstMedia.muxPlaybackId,
            't',
            60 * 60 * 6,
            { width: 320 }
          )
          postThumbUrl = muxThumbToken
            ? `https://image.mux.com/${firstMedia.muxPlaybackId}/thumbnail.jpg?token=${muxThumbToken}`
            : `https://image.mux.com/${firstMedia.muxPlaybackId}/thumbnail.jpg?width=320`
        } else {
          const thumbKey =
            firstMedia.r2ThumbKey ??
            firstMedia.r2DisplayKey ??
            firstMedia.r2OriginalKey ??
            null
          postThumbUrl = await signKey(thumbKey)
        }
      }

      const actorThumbUrl = await signKey(actorProfileKey)

      const actor: NotificationActor | null = row.actorGuest
        ? {
            id: row.actorGuest.id,
            name: row.actorGuest.name,
            profileThumbUrl: actorThumbUrl,
          }
        : row.guestName && row.kind !== 'tagged'
          ? {
              id: null,
              name: row.guestName,
              profileThumbUrl: null,
            }
          : null

      return {
        id: row.id,
        kind: row.kind,
        postId: row.postId,
        mediaId: row.mediaId,
        commentId: row.commentId,
        actor,
        recipientGuestId: row.recipientGuestId,
        recipientGuestName: row.recipientGuest?.name ?? null,
        message: row.comment?.body ?? row.message ?? null,
        postCaption: row.post?.caption ?? null,
        postHasMedia: Boolean(firstMedia),
        postThumbUrl,
        isUnread: row.readAt === null,
        createdAt: row.createdAt.toISOString(),
      }
    })
  )

  const unreadRowIds = rows.filter((r) => r.readAt === null).map((r) => r.id)
  return {
    items: groupNotifications(rawRecords),
    unreadRowIds,
  }
}

export async function recordLikeNotification(params: {
  postId: string
  postAuthorGuestId: string
  postAuthorFamilyId: string
  actorGuestId: string
  actorGuestName: string
}): Promise<void> {
  if (params.actorGuestId === params.postAuthorGuestId) return

  const existing = await db.notificationQueue.findFirst({
    where: {
      postId: params.postId,
      kind: 'like',
      actorGuestId: params.actorGuestId,
      recipientGuestId: params.postAuthorGuestId,
    },
    select: { id: true },
  })
  if (existing) return

  await db.notificationQueue.create({
    data: {
      familyId: params.postAuthorFamilyId,
      recipientGuestId: params.postAuthorGuestId,
      actorGuestId: params.actorGuestId,
      kind: 'like',
      postId: params.postId,
      guestName: params.actorGuestName,
    },
  })
}

export async function removeLikeNotification(params: {
  postId: string
  actorGuestId: string
}): Promise<void> {
  await db.notificationQueue.deleteMany({
    where: {
      postId: params.postId,
      kind: 'like',
      actorGuestId: params.actorGuestId,
    },
  })
}

export async function recordCommentNotification(params: {
  postId: string
  commentId: string
  commentBody: string
  postAuthorGuestId: string
  postAuthorFamilyId: string
  actorGuestId: string
  actorGuestName: string
}): Promise<void> {
  if (params.actorGuestId === params.postAuthorGuestId) return

  await db.notificationQueue.create({
    data: {
      familyId: params.postAuthorFamilyId,
      recipientGuestId: params.postAuthorGuestId,
      actorGuestId: params.actorGuestId,
      kind: 'comment',
      postId: params.postId,
      commentId: params.commentId,
      guestName: params.actorGuestName,
      message: params.commentBody.slice(0, 240),
    },
  })
}

export async function recordTagNotification(params: {
  postId: string | null
  mediaId: string
  targetGuestId: string
  targetFamilyId: string
  actorGuestId: string | null
  actorGuestName: string | null
}): Promise<void> {
  if (params.actorGuestId && params.actorGuestId === params.targetGuestId) return

  await db.notificationQueue.create({
    data: {
      familyId: params.targetFamilyId,
      recipientGuestId: params.targetGuestId,
      actorGuestId: params.actorGuestId,
      kind: 'tagged',
      postId: params.postId,
      mediaId: params.mediaId,
      guestName: params.actorGuestName,
    },
  })
}
