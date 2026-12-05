import Link from 'next/link'
import { getOptionalSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { loadFamilyFlights } from '@/lib/flightData'
import { flightEvents } from '@/lib/flightEvents'
import { addFlightsPrompt, copyFlightsPrompt, flightCopySources, hasNoFlights, missingFlights } from '@/lib/flights'
import {
    buildAdminItinerary,
    buildItinerary,
    byFirstGuestLastName,
    declinedEverything,
    itineraryPeople,
    parseCaboNow,
    PREVIEW_DECLINED,
    PREVIEW_LOGGED_OUT,
    Viewer,
} from '@/lib/itinerary'
import { loadItinerary } from '@/lib/itineraryData'
import LoginForm from '../rsvp/LoginForm'
import AppLinks from './AppLinks'
import CopyFlights from './CopyFlights'
import ItineraryTimeline from './ItineraryTimeline'
import ViewAsPicker from './ViewAsPicker'

export const dynamic = 'force-dynamic'

export default async function Itinerary({ searchParams }: { searchParams: Promise<{ as?: string; now?: string }> }) {
    const { as, now } = await searchParams
    // ?now=2026-12-12T15:50 (Cabo time) previews the live marker
    const nowOverride = parseCaboNow(now)
    const session = await getOptionalSession()
    const family = session?.family ?? null
    const { entries, groups, groupMembers } = await loadItinerary()

    const isAdmin = family?.adminRole === 'FULL'
    const previewing = isAdmin && !!as

    // Who the page is for: a family, a logged-out visitor (null), or admins seeing everything
    let viewer: Viewer | null = null
    let previewName = ''
    if (previewing && as === PREVIEW_LOGGED_OUT) {
        previewName = 'a logged-out visitor'
    } else if (previewing && as === PREVIEW_DECLINED) {
        previewName = 'a guest who declined everything'
        viewer = {
            guests: [{ id: 'declined', name: 'Guest', isAttendingWelcome: false, isAttendingRehearsalDinner: false, isAttendingWedding: false }],
            isRehearsalDinnerInvited: false,
            persianTime: false,
        }
    } else if (previewing) {
        const viewed = await db.family.findUnique({
            where: { id: as },
            include: { guests: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
        })
        if (viewed) {
            previewName = viewed.name
            viewer = { guests: viewed.guests, isRehearsalDinnerInvited: viewed.isRehearsalDinnerInvited, persianTime: viewed.persianTime }
        }
    } else if (family && !isAdmin) {
        viewer = { guests: family.guests, isRehearsalDinnerInvited: family.isRehearsalDinnerInvited, persianTime: family.persianTime }
    }

    // Families to preview, minus those where everyone declined, by the first guest's last name
    const families = isAdmin
        ? (
              await db.family.findMany({
                  select: {
                      id: true,
                      name: true,
                      isRehearsalDinnerInvited: true,
                      guests: {
                          select: { name: true, isAttendingWelcome: true, isAttendingRehearsalDinner: true, isAttendingWedding: true },
                          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                      },
                  },
              })
          )
              .filter((f) => !f.guests.every((g) => declinedEverything({ id: '', ...g }, f.isRehearsalDinnerInvited)))
              .sort(byFirstGuestLastName)
              .map((f) => ({ id: f.id, name: f.name }))
        : []

    const people = viewer ? itineraryPeople(entries, viewer, groupMembers) : []
    const firstName = (name: string) => name.split(' ')[0] || name
    // The family's own people on the schedule without flights (not in the admin's "view as")
    const missing = family && !isAdmin ? missingFlights(family.guests.filter((g) => people.some((p) => p.id === g.id))) : []
    // Family members whose flights the people with none can copy
    const copyTargets = missing.filter(hasNoFlights)
    const copySources = family && copyTargets.length ? flightCopySources(family.guests) : []
    let content
    if (isAdmin && !previewing) {
        const guestNames = new Map(
            (await db.guest.findMany({ select: { id: true, name: true } })).map((g) => [g.id, g.name]),
        )
        const groupNames = new Map(groups.map((g) => [g.id, g.name]))
        content = <ItineraryTimeline events={buildAdminItinerary(entries, groupNames, guestNames)} people={[]} nowOverride={nowOverride} />
    } else if (viewer && people.length) {
        const familyFlights = await loadFamilyFlights(people.map((g) => g.id))
        const flights = flightEvents(familyFlights, viewer.guests.map((g) => g.id))
        content = (
            <ItineraryTimeline
                events={buildItinerary(entries, viewer, groupMembers, flights)}
                people={people.map((g) => ({
                    id: g.id,
                    name: firstName(g.name),
                }))}
                nowOverride={nowOverride}
                readOnly={previewing}
            />
        )
    } else {
        // Logged out, or nothing on their schedule (everyone declined): the public schedule
        content = <ItineraryTimeline events={buildItinerary(entries, null, groupMembers)} people={[]} nowOverride={nowOverride} />
    }
    const showLogin = !family || as === PREVIEW_LOGGED_OUT

    return (
        <div className="w-full max-w-4xl px-4 py-8 md:py-12 animate-fade-in text-center flex flex-col items-center">
            <h1 className="text-5xl md:text-7xl font-script mb-10">Itinerary</h1>

            {isAdmin && (
                <div className="w-full max-w-2xl mb-10 p-4 rounded-sm border border-zinc-200 bg-zinc-50 text-left font-karla text-sm text-zinc-600 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                    <span>
                        {previewing ? (
                            <>Previewing the itinerary for <strong className="text-black">{previewName || 'an unknown family'}</strong>.</>
                        ) : (
                            <>Admin view: every entry, with who sees it.</>
                        )}{' '}
                        <Link href="/admin/itinerary" className="underline underline-offset-4 hover:text-sage">
                            Edit itinerary
                        </Link>
                    </span>
                    <ViewAsPicker families={families} current={as || ''} />
                </div>
            )}

            {showLogin && (
                <div className="w-full max-w-2xl mb-12">
                    <p className="font-karla text-zinc-600 mb-6">
                        Log in to see personalized details, like exact times and where to meet.
                    </p>
                    <LoginForm redirectUrl="/itinerary" title="Your Itinerary" subtitle="Enter your password to see your schedule." />
                </div>
            )}

            {missing.length > 0 && (
                <div className={`w-full max-w-2xl mb-10 p-4 rounded-sm border border-zinc-200 bg-zinc-50 text-left font-karla text-sm text-zinc-600 flex flex-col gap-3 justify-between ${copySources.length ? 'items-start' : 'sm:flex-row sm:items-center'}`}>
                    <span>{addFlightsPrompt(missing.map((g) => firstName(g.name)), missing.length === people.length)}</span>
                    {copySources.length > 0 && copyTargets.map((g) => {
                        const { question, buttons } = copyFlightsPrompt(firstName(g.name), copySources.map((s) => firstName(s.name)))
                        return <CopyFlights key={g.id} guestId={g.id} question={question} sources={copySources.map((s, i) => ({ id: s.id, label: buttons[i] }))} />
                    })}
                    <Link
                        href={`/rsvp#travel-${missing[0].id}`}
                        className="self-start sm:self-auto shrink-0 px-3 py-1.5 rounded-sm bg-black text-white text-xs font-sans uppercase tracking-wider hover:bg-sage transition-colors"
                    >
                        Add flights
                    </Link>
                </div>
            )}

            {content}

            {/* Guests only: an admin acting as a family would move their device's subscription to it */}
            {family && !isAdmin && !session?.impersonatedByFamilyId && <AppLinks />}
        </div>
    )
}
