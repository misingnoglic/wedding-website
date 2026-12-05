// Itinerary visibility, Persian Time and formatting. Pure functions so the page, the admin views
// and the tests share one set of rules.
import type { FlightEventInfo } from './flightEvents'

// Special "View as" values on the itinerary page, besides family ids
export const PREVIEW_LOGGED_OUT = 'logged-out'
export const PREVIEW_DECLINED = 'declined'

export const AUDIENCES = ['PUBLIC', 'GUESTS', 'SELECTED'] as const
export type Audience = (typeof AUDIENCES)[number]

export const AUDIENCE_LABELS: Record<Audience, string> = {
  PUBLIC: 'Everyone (even logged out)',
  GUESTS: 'All logged-in guests',
  SELECTED: 'Selected people',
}

export const RSVP_EVENTS = ['WELCOME', 'REHEARSAL', 'WEDDING'] as const
export type RsvpEvent = (typeof RSVP_EVENTS)[number]

export const RSVP_EVENT_LABELS: Record<RsvpEvent, string> = {
  WELCOME: 'Welcome party',
  REHEARSAL: 'Rehearsal dinner',
  WEDDING: 'Wedding',
}

export interface EntryData {
  id: string
  parentId: string | null
  date: string | null
  startTime: string
  endTime: string | null
  title: string
  description: string | null
  location: string | null
  locationUrl: string | null
  dressCode: string | null
  audience: string
  rsvpEvent: string | null
  persianTimeMinutes: number
  sortOrder: number
  groupIds: string[]
  guestIds: string[]
}

export interface ViewerGuest {
  id: string
  name: string
  isAttendingWelcome: boolean | null
  isAttendingRehearsalDinner: boolean | null
  isAttendingWedding: boolean | null
}

export interface Viewer {
  guests: ViewerGuest[]
  isRehearsalDinnerInvited: boolean
  persianTime: boolean
}

// groupId -> member guest ids
export type GroupMembers = Map<string, Set<string>>

export interface VisibleItem {
  id: string
  title: string
  description: string | null
  location: string | null
  locationUrl: string | null
  dressCode: string | null
  /** What this viewer is shown (shifted for Persian Time) */
  startTime: string
  endTime: string | null
  /** The real start time, when it differs from startTime */
  realStartTime: string | null
  /** Guests in the family it applies to; null means everyone on the family's schedule (or logged out) */
  guestIds: string[] | null
}

export interface VisibleEvent extends VisibleItem {
  date: string
  children: VisibleItem[]
  flight?: FlightEventInfo
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const isValidTime = (t: string) => TIME_RE.test(t)
export const isValidDate = (d: string) => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const fromMinutes = (m: number) => {
  const wrapped = ((m % 1440) + 1440) % 1440
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`
}

export const shiftTime = (t: string, minutes: number) => fromMinutes(toMinutes(t) + minutes)

/** "16:00" -> "4:00 PM" */
export function formatTime(t: string) {
  const m = toMinutes(t)
  const h = Math.floor(m / 60)
  const suffix = h < 12 ? 'AM' : 'PM'
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${suffix}`
}

export const formatTimeRange = (start: string, end: string | null) =>
  end ? `${formatTime(start)} – ${formatTime(end)}` : formatTime(start)

/** "2026-12-10" -> "Thursday, December 10" */
export function formatDate(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

export const compareEntries = (a: EntryData, b: EntryData) =>
  (a.date || '').localeCompare(b.date || '') ||
  a.startTime.localeCompare(b.startTime) ||
  a.sortOrder - b.sortOrder ||
  a.title.localeCompare(b.title)

/** Every guest id an entry names, directly or through a group (SELECTED entries only) */
export function selectedGuestIds(entry: Pick<EntryData, 'groupIds' | 'guestIds'>, groupMembers: GroupMembers) {
  const ids = new Set(entry.guestIds)
  for (const groupId of entry.groupIds) for (const id of groupMembers.get(groupId) || []) ids.add(id)
  return ids
}

/** Whether this guest's RSVP lets them see an entry tied to that event */
export function passesRsvp(rsvpEvent: string | null, guest: ViewerGuest, isRehearsalDinnerInvited: boolean) {
  switch (rsvpEvent) {
    case 'WELCOME':
      return guest.isAttendingWelcome !== false
    case 'REHEARSAL':
      return isRehearsalDinnerInvited && guest.isAttendingRehearsalDinner !== false
    case 'WEDDING':
      return guest.isAttendingWedding !== false
    default:
      return true
  }
}

/** Whether this guest RSVP'd yes to the event (pending doesn't count) */
export function saidYes(rsvpEvent: string | null, guest: ViewerGuest, isRehearsalDinnerInvited: boolean) {
  switch (rsvpEvent) {
    case 'WELCOME':
      return guest.isAttendingWelcome === true
    case 'REHEARSAL':
      return isRehearsalDinnerInvited && guest.isAttendingRehearsalDinner === true
    case 'WEDDING':
      return guest.isAttendingWedding === true
    default:
      return false
  }
}

/** Resolves each itinerary group's manual + RSVP-auto-included member IDs */
export function resolveItineraryGroups<
  G extends { id: string; name: string; rsvpEvent: string | null; members: { guestId: string }[] },
>(groups: G[], guests: (ViewerGuest & { isRehearsalDinnerInvited: boolean })[]) {
  return groups.map((g) => {
    const memberIds = g.members.map((m) => m.guestId)
    const autoMemberIds = g.rsvpEvent
      ? guests.filter((x) => saidYes(g.rsvpEvent, x, x.isRehearsalDinnerInvited)).map((x) => x.id)
      : []
    return {
      id: g.id,
      name: g.name,
      rsvpEvent: g.rsvpEvent,
      memberIds,
      autoMemberIds,
      allMemberIds: [...new Set([...memberIds, ...autoMemberIds])],
    }
  })
}

/** Guests in the viewer's family who see this entry (ignoring its parent) */
export function guestsForEntry(entry: EntryData, viewer: Viewer, groupMembers: GroupMembers) {
  const selected = entry.audience === 'SELECTED' ? selectedGuestIds(entry, groupMembers) : null
  return viewer.guests.filter(
    (g) => (!selected || selected.has(g.id)) && passesRsvp(entry.rsvpEvent, g, viewer.isRehearsalDinnerInvited),
  )
}

function toItem(entry: EntryData, guestIds: string[] | null, persianTime: boolean): VisibleItem {
  const shifted = persianTime && entry.persianTimeMinutes > 0
  return {
    id: entry.id,
    title: entry.title,
    description: entry.description,
    location: entry.location,
    locationUrl: entry.locationUrl,
    dressCode: entry.dressCode,
    startTime: shifted ? shiftTime(entry.startTime, -entry.persianTimeMinutes) : entry.startTime,
    endTime: entry.endTime,
    realStartTime: shifted ? entry.startTime : null,
    guestIds,
  }
}

/**
 * The itinerary as one family (or a logged-out visitor, viewer null) sees it, with its flight events
 * (lib/flightEvents.ts) slotted in by Cabo time. An event with steps is hidden when none of its steps
 * are visible, unless the event itself is public. Items name the people they're for unless they're
 * for everyone on the family's schedule.
 */
export function buildItinerary(
  entries: EntryData[],
  viewer: Viewer | null,
  groupMembers: GroupMembers,
  flights: VisibleEvent[] = [],
): VisibleEvent[] {
  const events = buildForEveryGuest(entries, viewer, groupMembers)
  const everyone = scheduledGuestIds(events)
  // Only name people when it's not everyone on the schedule
  const label = (ids: string[] | null) => (!ids || ids.length === everyone.length ? null : ids)
  // By the time shown; at the same time entries keep their order and flights go after them
  const at = (e: VisibleEvent) => `${e.date} ${e.startTime}`
  return [...events, ...flights].sort((a, b) => at(a).localeCompare(at(b))).map((e) => ({
    ...e,
    guestIds: label(e.guestIds),
    children: e.children.map((c) => ({ ...c, guestIds: label(c.guestIds) })),
  }))
}

/** The family members who have anything on their schedule (not those who declined everything) */
export function itineraryPeople(entries: EntryData[], viewer: Viewer, groupMembers: GroupMembers) {
  const ids = new Set(scheduledGuestIds(buildForEveryGuest(entries, viewer, groupMembers)))
  return viewer.guests.filter((g) => ids.has(g.id))
}

function scheduledGuestIds(events: VisibleEvent[]) {
  const ids = new Set<string>()
  for (const e of events) for (const item of [e, ...e.children]) for (const id of item.guestIds || []) ids.add(id)
  return [...ids]
}

// Like buildItinerary, but every item lists all of its guests
function buildForEveryGuest(entries: EntryData[], viewer: Viewer | null, groupMembers: GroupMembers): VisibleEvent[] {
  const sorted = [...entries].sort(compareEntries)
  const childrenOf = new Map<string, EntryData[]>()
  for (const e of sorted) if (e.parentId) childrenOf.set(e.parentId, [...(childrenOf.get(e.parentId) || []), e])

  const everyone = viewer?.guests.map((g) => g.id) || []

  const events: VisibleEvent[] = []
  for (const event of sorted) {
    if (event.parentId || !event.date) continue
    const children = childrenOf.get(event.id) || []

    if (!viewer) {
      if (event.audience !== 'PUBLIC') continue
      events.push({
        ...toItem(event, null, false),
        date: event.date,
        children: children.filter((c) => c.audience === 'PUBLIC').map((c) => toItem(c, null, false)),
      })
      continue
    }

    const eventGuests = new Set(guestsForEntry(event, viewer, groupMembers).map((g) => g.id))
    if (eventGuests.size === 0) continue

    const visibleChildren: { entry: EntryData; ids: string[] }[] = []
    for (const child of children) {
      const ids = guestsForEntry(child, viewer, groupMembers)
        .map((g) => g.id)
        .filter((id) => eventGuests.has(id))
      if (ids.length) visibleChildren.push({ entry: child, ids })
    }
    if (children.length && !visibleChildren.length && event.audience !== 'PUBLIC') continue

    // With steps, the event belongs to whoever has a step in it
    const eventIds = visibleChildren.length
      ? everyone.filter((id) => visibleChildren.some((c) => c.ids.includes(id)))
      : everyone.filter((id) => eventGuests.has(id))

    events.push({
      ...toItem(event, eventIds, viewer.persianTime),
      date: event.date,
      children: visibleChildren.map((c) => toItem(c.entry, c.ids, viewer.persianTime)),
    })
  }
  return events
}

/** Splits a description into paragraphs and bullet lists ("- " lines) */
export type DescriptionBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'label'; text: string } // "# Hebrew": a small heading
  | { type: 'read'; text: string; hebrew: boolean } // "| line": large text to read aloud

export const isHebrew = (text: string) => /[\u0590-\u05FF]/.test(text)

export function parseDescription(text: string | null) {
  const blocks: DescriptionBlock[] = []
  for (const raw of (text || '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const bullet = line.match(/^[-*•]\s+(.*)$/)
    const label = line.match(/^#\s+(.*)$/)
    const read = line.match(/^\|\s+(.*)$/)
    const last = blocks[blocks.length - 1]
    if (label) {
      blocks.push({ type: 'label', text: label[1] })
    } else if (read) {
      blocks.push({ type: 'read', text: read[1], hebrew: isHebrew(read[1]) })
    } else if (bullet) {
      if (last?.type === 'ul') last.items.push(bullet[1])
      else blocks.push({ type: 'ul', items: [bullet[1]] })
    } else {
      blocks.push({ type: 'p', text: line })
    }
  }
  return blocks
}

/** One line saying who sees an entry, for admins */
export function describeAudience(entry: EntryData, groupNames: Map<string, string>, guestNames: Map<string, string>) {
  const parts: string[] = []
  if (entry.audience === 'SELECTED') {
    const names = [
      ...entry.groupIds.map((id) => `${groupNames.get(id) || 'Deleted group'} (group)`),
      ...entry.guestIds.map((id) => guestNames.get(id) || 'Deleted guest'),
    ]
    parts.push(names.length ? names.join(', ') : 'Nobody selected yet')
  } else {
    parts.push(AUDIENCE_LABELS[entry.audience as Audience] || entry.audience)
  }
  if (entry.rsvpEvent) parts.push(`not if declined ${RSVP_EVENT_LABELS[entry.rsvpEvent as RsvpEvent] || entry.rsvpEvent}`)
  if (entry.persianTimeMinutes > 0) {
    parts.push(`Persian Time: ${formatTime(shiftTime(entry.startTime, -entry.persianTimeMinutes))}`)
  }
  return parts.join(' · ')
}

/** Every entry with a note on who sees it, for the admin preview */
export function buildAdminItinerary(
  entries: EntryData[],
  groupNames: Map<string, string>,
  guestNames: Map<string, string>,
): (VisibleEvent & { note: string; children: (VisibleItem & { note: string })[] })[] {
  const sorted = [...entries].sort(compareEntries)
  const item = (e: EntryData) => ({ ...toItem(e, null, false), note: describeAudience(e, groupNames, guestNames) })
  return sorted
    .filter((e) => !e.parentId && e.date)
    .map((e) => ({
      ...item(e),
      date: e.date as string,
      children: sorted.filter((c) => c.parentId === e.id).map(item),
    }))
}

// Baja California Sur stays on UTC-7 all year (no daylight saving since 2022)
const CABO_UTC_OFFSET = '-07:00'

/** The moment a Cabo date + time happens, in ms since epoch */
export const caboInstant = (date: string, time: string) => Date.parse(`${date}T${time}:00${CABO_UTC_OFFSET}`)

/** Parses a "2026-12-12T15:50" Cabo-time override (for previewing the live marker); null if invalid */
export function parseCaboNow(value: string | undefined) {
  const m = value?.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/)
  if (!m || !isValidDate(m[1]) || !isValidTime(m[2])) return null
  return caboInstant(m[1], m[2])
}

/** Splits text on [label](link) markers; links must be https:// or a site path */
export function parseInlineLinks(text: string) {
  const parts: ({ type: 'text'; text: string } | { type: 'link'; text: string; href: string })[] = []
  const re = /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push({ type: 'text', text: text.slice(last, m.index) })
    parts.push({ type: 'link', text: m[1], href: m[2] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) })
  return parts
}

/** A dress code's first line is its name; the rest describes it */
export function parseDressCode(text: string | null) {
  const lines = (text || '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (!lines.length || (lines.length === 1 && lines[0].toUpperCase() === 'TBD')) return null
  return { name: lines[0], details: lines.slice(1) }
}

/** Said no to everything they were invited to */
export const declinedEverything = (guest: ViewerGuest, isRehearsalDinnerInvited: boolean) =>
  guest.isAttendingWedding === false &&
  guest.isAttendingWelcome === false &&
  (!isRehearsalDinnerInvited || guest.isAttendingRehearsalDinner !== true)

const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])

/** Sort key for a person: last name, then the full name */
export function lastNameKey(name: string) {
  const words = name.trim().toLowerCase().replace(/[.,]/g, '').split(/\s+/)
  while (words.length > 1 && NAME_SUFFIXES.has(words[words.length - 1])) words.pop()
  return `${words[words.length - 1] || ''} ${words.join(' ')}`
}

/** Orders families by the last name of their first guest */
export const byFirstGuestLastName = <F extends { name: string; guests: { name: string }[] }>(a: F, b: F) =>
  lastNameKey(a.guests[0]?.name || a.name).localeCompare(lastNameKey(b.guests[0]?.name || b.name))
