import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getOptionalSession } from '@/lib/auth'
import { loadGroupedNotifications } from '@/lib/feedNotifications'
import ActivityClient from './ActivityClient'

export const metadata: Metadata = {
  title: 'Activity | Photo Feed | Arya & Christa',
  description: 'Likes, comments, and photo tags on your wedding posts.',
}

export default async function FeedActivityPage() {
  const session = await getOptionalSession()
  if (!session) {
    redirect('/login?redirect=/feed/activity')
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

  const activeGuestName =
    partyGuests.find((g) => g.id === activeGuestId)?.name ?? null

  const { items, unreadRowIds } = await loadGroupedNotifications(
    session.family.id,
    activeGuestId,
    150
  )

  return (
    <div className="w-full max-w-2xl px-4 py-8 md:py-12 mx-auto animate-fade-in">
      <div className="mb-6">
        <Link
          href="/feed"
          className="inline-flex items-center gap-1.5 text-sm font-karla text-zinc-500 hover:text-black transition-colors"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          <span>Back to Photo Feed</span>
        </Link>
      </div>

      <div className="text-center mb-8">
        <h1 className="text-5xl md:text-6xl font-script mb-2">Activity</h1>
        <p className="text-zinc-500 font-karla text-sm">
          {activeGuestName
            ? `Likes, comments, and tags for ${activeGuestName}`
            : 'Likes, comments, and tags for your party'}
        </p>
      </div>

      <ActivityClient
        items={items}
        unreadRowIds={unreadRowIds}
        showRecipientLabel={!activeGuestId && partyGuests.length > 1}
      />
    </div>
  )
}
