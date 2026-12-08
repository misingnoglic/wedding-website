import { NextResponse } from 'next/server'
import { getOptionalSession } from '@/lib/auth'
import { countUnreadNotifications } from '@/lib/feedNotifications'

export async function GET() {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const partyGuests = session.family.guests
  const activeGuestId =
    session.guestId && partyGuests.some((g) => g.id === session.guestId)
      ? session.guestId
      : partyGuests.length === 1
        ? partyGuests[0].id
        : null

  const unreadCount = await countUnreadNotifications(session.family.id, activeGuestId)
  return NextResponse.json({ unreadCount })
}
