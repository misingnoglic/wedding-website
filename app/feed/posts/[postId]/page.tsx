import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, Bell } from 'lucide-react'
import { getOptionalSession } from '@/lib/auth'
import { loadFeedPosts, loadGuestDirectory } from '@/lib/feedData'
import { countUnreadNotifications } from '@/lib/feedNotifications'
import SinglePostClient from './SinglePostClient'

export const metadata: Metadata = {
  title: 'Post | Photo Feed | Arya & Christa',
  description: 'Private wedding photo and video feed for Arya & Christa’s guests.',
}

export default async function SinglePostPage(props: {
  params: Promise<{ postId: string }>
}) {
  const { postId } = await props.params
  const session = await getOptionalSession()
  if (!session) {
    redirect(`/login?redirect=${encodeURIComponent(`/feed/posts/${postId}`)}`)
  }

  const partyGuests = session.family.guests.map((g) => ({
    id: g.id,
    name: g.name,
  }))

  const activeGuestId =
    session.guestId && partyGuests.some((g) => g.id === session.guestId)
      ? session.guestId
      : partyGuests.length === 1
        ? partyGuests[0].id
        : null

  const viewerGuestId = activeGuestId ?? partyGuests[0]?.id ?? null

  const [{ posts }, guestDirectory, unreadCount] = await Promise.all([
    loadFeedPosts({
      viewerFamilyId: session.family.id,
      viewerGuestId,
      viewerIsAdmin: session.family.adminRole === 'FULL',
      postId,
      limit: 1,
    }),
    loadGuestDirectory(),
    countUnreadNotifications(session.family.id, activeGuestId),
  ])

  const post = posts[0]
  if (!post) {
    notFound()
  }

  const activeGuest =
    partyGuests.find((g) => g.id === viewerGuestId) ?? partyGuests[0] ?? null

  return (
    <div className="w-full max-w-2xl px-4 py-8 md:py-12 mx-auto animate-fade-in">
      <div className="flex items-center justify-between gap-3 mb-6">
        <Link
          href="/feed"
          className="inline-flex items-center gap-1.5 text-sm font-karla text-zinc-500 hover:text-black transition-colors"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          <span>Back to Photo Feed</span>
        </Link>

        <Link
          href="/feed/activity"
          aria-label={unreadCount > 0 ? `Activity (${unreadCount} unread)` : 'Activity'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-xs font-karla text-zinc-700 hover:text-black transition-colors"
        >
          <Bell className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>Activity</span>
          {unreadCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-sage text-white text-[10px] font-semibold leading-none">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>
      </div>

      <SinglePostClient
        initialPost={post}
        activeGuest={activeGuest}
        guestDirectory={guestDirectory}
      />
    </div>
  )
}
