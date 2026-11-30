import { Metadata } from 'next'
import { getAuthenticatedAdmin } from '@/lib/auth'
import { db } from '@/lib/db'
import { byFirstGuestLastName, declinedEverything } from '@/lib/itinerary'
import { loadItinerary } from '@/lib/itineraryData'
import ItineraryAdmin from './ItineraryAdmin'

export const metadata: Metadata = {
  title: 'Itinerary Editor | Arya & Christa',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

export default async function ItineraryAdminPage() {
  await getAuthenticatedAdmin()

  const [{ entries, groups }, familyRows] = await Promise.all([
    loadItinerary(),
    db.family.findMany({
      select: {
        id: true,
        name: true,
        persianTime: true,
        isRehearsalDinnerInvited: true,
        guests: {
          select: { id: true, name: true, isAttendingWelcome: true, isAttendingRehearsalDinner: true, isAttendingWedding: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    }),
  ])

  const families = familyRows
    .map((f) => ({
      id: f.id,
      name: f.name,
      persianTime: f.persianTime,
      guests: f.guests.map((g) => ({ id: g.id, name: g.name, declined: declinedEverything(g, f.isRehearsalDinnerInvited) })),
    }))
    .sort(byFirstGuestLastName)

  return <ItineraryAdmin entries={entries} groups={groups} families={families} />
}
