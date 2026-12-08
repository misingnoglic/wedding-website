'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { Bell, Heart, MessageCircle, Tag, FileText } from 'lucide-react'
import {
  formatActorSummary,
  type GroupedNotificationItem,
  type NotificationActor,
} from '@/lib/feedNotificationGrouping'

interface ActivityClientProps {
  items: GroupedNotificationItem[]
  unreadRowIds: string[]
  showRecipientLabel: boolean
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso)
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay === 1) return 'Yesterday'
  if (diffDay < 7) return `${diffDay}d ago`
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(date)
  } catch {
    return ''
  }
}

function ActorAvatars({
  actors,
  kind,
}: {
  actors: NotificationActor[]
  kind: string
}) {
  const shown = actors.slice(0, 2)
  const iconBadge =
    kind === 'like' ? (
      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center ring-2 ring-white">
        <Heart className="w-2.5 h-2.5 fill-current" strokeWidth={2} />
      </span>
    ) : kind === 'comment' ? (
      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-sage text-white flex items-center justify-center ring-2 ring-white">
        <MessageCircle className="w-2.5 h-2.5" strokeWidth={2.25} />
      </span>
    ) : kind === 'tagged' ? (
      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-black text-white flex items-center justify-center ring-2 ring-white">
        <Tag className="w-2.5 h-2.5" strokeWidth={2.25} />
      </span>
    ) : (
      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-zinc-700 text-white flex items-center justify-center ring-2 ring-white">
        <Bell className="w-2.5 h-2.5" strokeWidth={2.25} />
      </span>
    )

  if (shown.length === 0) {
    return (
      <div className="relative w-11 h-11 shrink-0">
        <div className="w-11 h-11 rounded-full bg-sage/15 text-sage flex items-center justify-center">
          <Bell className="w-5 h-5" strokeWidth={1.75} />
        </div>
        {iconBadge}
      </div>
    )
  }

  if (shown.length === 1) {
    const actor = shown[0]
    return (
      <div className="relative w-11 h-11 shrink-0">
        {actor.profileThumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={actor.profileThumbUrl}
            alt={actor.name}
            className="w-11 h-11 rounded-full object-cover bg-zinc-100"
          />
        ) : (
          <div className="w-11 h-11 rounded-full bg-sage/15 text-sage font-sans text-sm font-medium flex items-center justify-center">
            {actor.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        {iconBadge}
      </div>
    )
  }

  return (
    <div className="relative w-11 h-11 shrink-0">
      {shown[1].profileThumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shown[1].profileThumbUrl}
          alt={shown[1].name}
          className="w-8 h-8 rounded-full object-cover bg-zinc-100 absolute top-0 left-0 ring-2 ring-white"
        />
      ) : (
        <div className="w-8 h-8 rounded-full bg-zinc-200 text-zinc-700 font-sans text-xs font-medium flex items-center justify-center absolute top-0 left-0 ring-2 ring-white">
          {shown[1].name.slice(0, 1).toUpperCase()}
        </div>
      )}
      {shown[0].profileThumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shown[0].profileThumbUrl}
          alt={shown[0].name}
          className="w-8 h-8 rounded-full object-cover bg-zinc-100 absolute bottom-0 right-0 ring-2 ring-white"
        />
      ) : (
        <div className="w-8 h-8 rounded-full bg-sage/20 text-sage font-sans text-xs font-medium flex items-center justify-center absolute bottom-0 right-0 ring-2 ring-white">
          {shown[0].name.slice(0, 1).toUpperCase()}
        </div>
      )}
      {iconBadge}
    </div>
  )
}

function NotificationRow({
  item,
  showRecipientLabel,
}: {
  item: GroupedNotificationItem
  showRecipientLabel: boolean
}) {
  const actorText = formatActorSummary(item.actors)
  const targetNoun = item.postHasMedia ? 'photo' : 'note'

  let actionCopy: React.ReactNode
  if (item.kind === 'like') {
    actionCopy = (
      <>
        <strong className="font-semibold text-black">{actorText}</strong>{' '}
        liked your {targetNoun}
      </>
    )
  } else if (item.kind === 'comment') {
    actionCopy = (
      <>
        <strong className="font-semibold text-black">{actorText}</strong>{' '}
        commented on your {targetNoun}
      </>
    )
  } else if (item.kind === 'tagged') {
    const photoPhrase =
      item.count > 1 ? `${item.count} photos` : 'a photo'
    actionCopy =
      item.actors.length > 0 ? (
        <>
          <strong className="font-semibold text-black">{actorText}</strong>{' '}
          tagged you in {photoPhrase}
        </>
      ) : (
        <>You were tagged in {photoPhrase}</>
      )
  } else {
    actionCopy = (
      <>
        <strong className="font-semibold text-black">{actorText}</strong>{' '}
        {item.commentPreview || 'shared an update'}
      </>
    )
  }

  const href = item.postId ? `/feed/posts/${item.postId}` : '/feed'

  return (
    <Link
      href={href}
      className={`flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-zinc-50/90 ${
        item.isUnread ? 'bg-sage/[0.06]' : 'bg-white'
      }`}
    >
      <ActorAvatars actors={item.actors} kind={item.kind} />

      <div className="min-w-0 flex-1">
        <p className="font-karla text-sm text-zinc-700 leading-snug">
          {actionCopy}
          {showRecipientLabel && item.recipientGuestName && (
            <span className="text-zinc-400"> · for {item.recipientGuestName}</span>
          )}
        </p>

        {item.kind === 'comment' && item.commentPreview && (
          <p className="font-karla text-sm text-zinc-600 line-clamp-2 mt-1 pl-2.5 border-l-2 border-sage/40">
            {item.commentPreview}
          </p>
        )}

        <p className="font-karla text-xs text-zinc-400 mt-1 flex items-center gap-1.5">
          {item.isUnread && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-sage inline-block"
              aria-label="New"
            />
          )}
          <span>{formatRelativeTime(item.latestAt)}</span>
        </p>
      </div>

      {item.postThumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.postThumbUrl}
          alt={item.postCaption || 'Post thumbnail'}
          className="w-12 h-12 rounded-xl object-cover bg-zinc-100 shrink-0 border border-zinc-200/70"
        />
      ) : item.postId ? (
        <div className="w-12 h-12 rounded-xl bg-zinc-50 border border-zinc-200/70 shrink-0 flex items-center justify-center text-zinc-400">
          <FileText className="w-4 h-4" strokeWidth={1.75} />
        </div>
      ) : null}
    </Link>
  )
}

export default function ActivityClient({
  items,
  unreadRowIds,
  showRecipientLabel,
}: ActivityClientProps) {
  const markedRef = useRef(false)

  useEffect(() => {
    if (markedRef.current || unreadRowIds.length === 0) return
    markedRef.current = true
    fetch('/api/feed/notifications/mark-read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: unreadRowIds }),
    }).catch(() => {})
  }, [unreadRowIds])

  if (items.length === 0) {
    return (
      <div className="text-center py-16 px-6 bg-white/80 rounded-2xl border border-zinc-200/80 shadow-sm">
        <div className="w-12 h-12 rounded-full bg-sage/10 text-sage flex items-center justify-center mx-auto mb-3">
          <Bell className="w-5 h-5" strokeWidth={1.75} />
        </div>
        <p className="font-sans text-xl text-black mb-1">No activity yet</p>
        <p className="font-karla text-sm text-zinc-500 max-w-sm mx-auto">
          When guests like or comment on your posts—or tag you in a photo—you&rsquo;ll see it here.
        </p>
      </div>
    )
  }

  const newItems = items.filter((i) => i.isUnread)
  const earlierItems = items.filter((i) => !i.isUnread)

  return (
    <div className="space-y-6">
      {newItems.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-sans uppercase tracking-widest text-sage px-1">
            New
          </h2>
          <div className="bg-white/95 rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden divide-y divide-zinc-100">
            {newItems.map((item) => (
              <NotificationRow
                key={item.key}
                item={item}
                showRecipientLabel={showRecipientLabel}
              />
            ))}
          </div>
        </section>
      )}

      {earlierItems.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-sans uppercase tracking-widest text-zinc-400 px-1">
            Earlier
          </h2>
          <div className="bg-white/95 rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden divide-y divide-zinc-100">
            {earlierItems.map((item) => (
              <NotificationRow
                key={item.key}
                item={item}
                showRecipientLabel={showRecipientLabel}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
