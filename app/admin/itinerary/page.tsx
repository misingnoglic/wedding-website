import { Metadata } from 'next'
import { getAuthenticatedAdminViewer } from '@/lib/auth'
import { isFullAdmin } from '@/lib/adminRole'
import { db } from '@/lib/db'
import { byFirstGuestLastName, declinedEverything } from '@/lib/itinerary'
import { loadItinerary } from '@/lib/itineraryData'
import ReadOnlyBanner from '@/app/admin/components/ReadOnlyBanner'
import ItineraryAdmin from './ItineraryAdmin'

export const metadata: Metadata = {
  title: 'Itinerary Editor | Arya & Christa',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

export default async function ItineraryAdminPage() {
  const adminFamily = await getAuthenticatedAdminViewer()
  const canEdit = isFullAdmin(adminFamily.adminRole)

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

  return (
    <>
      {!canEdit && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <ReadOnlyBanner />
        </div>
      )}
      <ItineraryAdmin entries={entries} groups={groups} families={families} canEdit={canEdit} />
    </>
  )
}
