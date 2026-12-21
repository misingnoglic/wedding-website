import { Metadata } from 'next'
import { getAuthenticatedAdminViewer } from '@/lib/auth'
import { isFullAdmin } from '@/lib/adminRole'
import { db } from '@/lib/db'
import { loadFlightBoard } from '@/lib/flightData'
import { getInboxThreads } from '@/lib/inbox'
import { resolveItineraryGroups } from '@/lib/itinerary'
import { getPhoneKey } from '@/lib/phone'
import { getPhoneProblems } from '@/lib/sms'
import { loadGuestPhotoStats } from '@/lib/smsPhotoStats'
import { endpointFromColumns } from '@/lib/seating'
import AdminDashboard from './AdminDashboard'

export const metadata: Metadata = {
  title: 'RSVP Master Dashboard | Arya & Christa',
  description: 'Admin overview of all wedding guest RSVPs, dietary needs, and travel arrangements.',
  robots: {
    index: false,
    follow: false,
  },
}

export const dynamic = 'force-dynamic'
export const revalidate = 0
// Refreshing a flight from the Travel tab waits on FlightAware's rate limit
export const maxDuration = 60

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; phone?: string; group?: string }> }) {
  const { tab, phone, group } = await searchParams
  // Secret access: If not logged in as admin (FULL or READ_ONLY), triggers Next.js notFound() (404)
  const adminFamily = await getAuthenticatedAdminViewer()
  const canEdit = isFullAdmin(adminFamily.adminRole)

  // Fetch all families and their guests
  const familyRows = await db.family.findMany({
    include: {
      guests: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: { name: 'asc' },
  })

  // Flag guests whose number keeps failing so we know to ask for a new one
  // Redact passwords of FULL admin families when viewed by a READ_ONLY admin
  const [phoneProblems, photoStats] = await Promise.all([getPhoneProblems(), loadGuestPhotoStats()])
  const families = familyRows.map((f) => ({
    ...f,
    password: !canEdit && f.adminRole === 'FULL' ? '' : f.password,
    guests: f.guests.map((g) => ({
      ...g,
      phoneProblem: (g.phoneNumber && phoneProblems.get(getPhoneKey(g.phoneNumber))) || null,
      picsUploaded: photoStats.picsUploadedByGuest.get(g.id) ?? 0,
      partyPicsUploaded: photoStats.partyPicsUploadedByFamily.get(f.id) ?? 0,
      picsTagged: photoStats.picsTaggedByGuest.get(g.id) ?? 0,
      partyPicsTagged: photoStats.partyPicsTaggedByFamily.get(f.id) ?? 0,
    })),
  }))

  // Fetch recent activity audit logs
  const auditEvents = await db.auditEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      family: {
        select: { id: true, name: true },
      },
    },
  })

  const inboxThreads = await getInboxThreads()
  const flights = await loadFlightBoard()

  const [seatingGroups, linkRows, relationships, itineraryGroupRows] = await Promise.all([
    db.seatingGroup.findMany({
      include: { members: { select: { guestId: true } } },
      orderBy: { name: 'asc' },
    }),
    db.seatingLink.findMany(),
    db.guestRelationship.findMany({
      select: { guestAId: true, guestBId: true, affinity: true, constraint: true, note: true },
    }),
    db.itineraryGroup.findMany({
      include: { members: { select: { guestId: true } } },
      orderBy: { name: 'asc' },
    }),
  ])
  const allGuestRows = familyRows.flatMap((f) =>
    f.guests.map((g) => ({ ...g, isRehearsalDinnerInvited: f.isRehearsalDinnerInvited }))
  )
  const itineraryGroups = resolveItineraryGroups(itineraryGroupRows, allGuestRows).map(({ id, name, allMemberIds }) => ({
    id,
    name,
    memberIds: allMemberIds,
  }))
  const seating = {
    groups: seatingGroups.map(({ members, ...g }) => ({ ...g, memberIds: members.map((m) => m.guestId) })),
    links: linkRows.flatMap((l) => {
      const a = endpointFromColumns(l.aGroupId, l.aFamilyId, l.aGuestId)
      const b = endpointFromColumns(l.bGroupId, l.bFamilyId, l.bGuestId)
      return a && b ? [{ a, b, affinity: l.affinity }] : []
    }),
    relationships,
  }

  return (
    <div className="w-full flex-grow flex flex-col animate-fade-in">
      <AdminDashboard
        initialFamilies={families}
        currentAdmin={adminFamily}
        initialAuditEvents={auditEvents}
        initialThreads={inboxThreads}
        seating={seating}
        flights={flights}
        itineraryGroups={itineraryGroups}
        initialTab={tab === 'messages' || tab === 'seating' ? tab : undefined}
        initialPhone={phone}
        initialGroupId={group}
      />
    </div>
  )
}
