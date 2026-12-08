export interface NotificationActor {
  id: string | null
  name: string
  profileThumbUrl: string | null
}

export interface RawNotificationRecord {
  id: string
  kind: string
  postId: string | null
  mediaId: string | null
  commentId: string | null
  actor: NotificationActor | null
  recipientGuestId: string | null
  recipientGuestName: string | null
  message: string | null
  postCaption: string | null
  postHasMedia: boolean
  postThumbUrl: string | null
  isUnread: boolean
  createdAt: string
}

export interface GroupedNotificationItem {
  key: string
  ids: string[]
  kind: string
  postId: string | null
  actors: NotificationActor[]
  count: number
  recipientGuestName: string | null
  commentPreview: string | null
  postCaption: string | null
  postHasMedia: boolean
  postThumbUrl: string | null
  isUnread: boolean
  latestAt: string
}

export function formatActorSummary(actors: NotificationActor[]): string {
  if (actors.length === 0) return 'Someone'
  if (actors.length === 1) return actors[0].name
  if (actors.length === 2) return `${actors[0].name} and ${actors[1].name}`
  const rest = actors.length - 2
  return `${actors[0].name}, ${actors[1].name}, and ${rest} ${rest === 1 ? 'other' : 'others'}`
}

function utcDayKey(iso: string): string {
  return iso.slice(0, 10)
}

/**
 * Pure read-time aggregation:
 * - Likes on the same post collapse into one row (split by unread vs. read day).
 * - Tags on the same post collapse into one row (split by unread vs. read day).
 * - Comments stay individual so each comment preview is visible.
 * Expects input in any order; returns groups ordered newest-first.
 */
export function groupNotifications(
  records: RawNotificationRecord[]
): GroupedNotificationItem[] {
  const sorted = [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const groups = new Map<string, GroupedNotificationItem>()

  for (const rec of sorted) {
    let key: string
    if (rec.kind === 'like' && rec.postId) {
      key = rec.isUnread
        ? `like:${rec.postId}:new`
        : `like:${rec.postId}:read:${utcDayKey(rec.createdAt)}`
    } else if (rec.kind === 'tagged' && rec.postId) {
      key = rec.isUnread
        ? `tagged:${rec.postId}:new`
        : `tagged:${rec.postId}:read:${utcDayKey(rec.createdAt)}`
    } else {
      key = `${rec.kind}:${rec.id}`
    }

    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, {
        key,
        ids: [rec.id],
        kind: rec.kind,
        postId: rec.postId,
        actors: rec.actor ? [rec.actor] : [],
        count: 1,
        recipientGuestName: rec.recipientGuestName,
        commentPreview: rec.kind === 'comment' ? rec.message : null,
        postCaption: rec.postCaption,
        postHasMedia: rec.postHasMedia,
        postThumbUrl: rec.postThumbUrl,
        isUnread: rec.isUnread,
        latestAt: rec.createdAt,
      })
      continue
    }

    existing.ids.push(rec.id)
    existing.count += 1
    if (rec.actor) {
      const actorKey = rec.actor.id ?? rec.actor.name
      const alreadyIncluded = existing.actors.some(
        (a) => (a.id ?? a.name) === actorKey
      )
      if (!alreadyIncluded) {
        existing.actors.push(rec.actor)
      }
    }
    if (!existing.postThumbUrl && rec.postThumbUrl) {
      existing.postThumbUrl = rec.postThumbUrl
    }
  }

  return Array.from(groups.values()).sort((a, b) =>
    b.latestAt.localeCompare(a.latestAt)
  )
}
