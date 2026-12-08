import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getOptionalSession } from '@/lib/auth'
import { loadFeedPosts, loadGuestDirectory } from '@/lib/feedData'
import { countUnreadNotifications } from '@/lib/feedNotifications'
import FeedClient from './FeedClient'

export const metadata: Metadata = {
  title: 'Photo Feed | Arya & Christa',
  description: 'Private wedding photo and video feed for Arya & Christa’s guests.',
}

export default async function FeedPage() {
  const session = await getOptionalSession()
  if (!session) {
    redirect('/login?redirect=/feed')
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

  const [{ posts, nextCursor }, { posts: pinnedPosts }, guestDirectory, initialUnreadCount] =
    await Promise.all([
      loadFeedPosts({
        viewerFamilyId: session.family.id,
        viewerGuestId: activeGuestId ?? partyGuests[0]?.id ?? null,
        viewerIsAdmin: session.family.adminRole === 'FULL',
        limit: 24,
      }),
      loadFeedPosts({
        viewerFamilyId: session.family.id,
        viewerGuestId: activeGuestId ?? partyGuests[0]?.id ?? null,
        viewerIsAdmin: session.family.adminRole === 'FULL',
        pinnedOnly: true,
        limit: 3,
      }),
      loadGuestDirectory(),
      countUnreadNotifications(session.family.id, activeGuestId),
    ])

  return (
    <div className="w-full max-w-4xl px-4 py-8 md:py-12 mx-auto animate-fade-in">
      <div className="text-center mb-8">
        <h1 className="text-5xl md:text-7xl font-script mb-2">Photo Feed</h1>
        <p className="text-zinc-500 font-karla text-sm md:text-base">
          Private photo feed, guests only
        </p>
      </div>

      <FeedClient
        initialPosts={posts}
        initialNextCursor={nextCursor}
        pinnedPosts={pinnedPosts}
        partyGuests={partyGuests}
        initialActiveGuestId={activeGuestId}
        isAdmin={session.family.adminRole === 'FULL'}
        guestDirectory={guestDirectory}
        initialUnreadCount={initialUnreadCount}
      />
    </div>
  )
}
