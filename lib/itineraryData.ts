import { db } from '@/lib/db'
import { EntryData, GroupMembers, resolveItineraryGroups } from '@/lib/itinerary'

export async function loadItinerary() {
  const [rows, groups, guests] = await Promise.all([
    db.itineraryEntry.findMany({
      include: { groups: { select: { groupId: true } }, guests: { select: { guestId: true } } },
    }),
    db.itineraryGroup.findMany({
      include: { members: { select: { guestId: true } } },
      orderBy: { name: 'asc' },
    }),
    db.guest.findMany({
      select: {
        id: true,
        name: true,
        isAttendingWelcome: true,
        isAttendingRehearsalDinner: true,
        isAttendingWedding: true,
        family: { select: { isRehearsalDinnerInvited: true } },
      },
    }),
  ])

  // Plain objects only: these are passed to client components
  const entries: EntryData[] = rows.map((e) => ({
    id: e.id,
    parentId: e.parentId,
    date: e.date,
    startTime: e.startTime,
    endTime: e.endTime,
    title: e.title,
    description: e.description,
    location: e.location,
    locationUrl: e.locationUrl,
    dressCode: e.dressCode,
    audience: e.audience,
    rsvpEvent: e.rsvpEvent,
    persianTimeMinutes: e.persianTimeMinutes,
    sortOrder: e.sortOrder,
    groupIds: e.groups.map((g) => g.groupId),
    guestIds: e.guests.map((g) => g.guestId),
  }))
  const resolvedGroups = resolveItineraryGroups(
    groups,
    guests.map((x) => ({ ...x, isRehearsalDinnerInvited: x.family.isRehearsalDinnerInvited })),
  )
  const groupList = resolvedGroups.map(({ id, name, rsvpEvent, memberIds, autoMemberIds }) => ({
    id,
    name,
    rsvpEvent,
    memberIds, // Added by hand
    autoMemberIds, // Everyone who RSVP'd yes, when the group is tied to an event
  }))
  const groupMembers: GroupMembers = new Map(resolvedGroups.map((g) => [g.id, new Set(g.allMemberIds)]))

  return { entries, groups: groupList, groupMembers }
}
