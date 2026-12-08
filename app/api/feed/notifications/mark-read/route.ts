import { NextResponse } from 'next/server'
import { getOptionalSession } from '@/lib/auth'
import { markNotificationsRead } from '@/lib/feedNotifications'

export async function POST(req: Request) {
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

  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : undefined

  const updated = await markNotificationsRead(session.family.id, activeGuestId, ids)
  return NextResponse.json({ updated })
}
