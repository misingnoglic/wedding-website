// Which times a flight shows. Each kind of source is stored separately on Flight / FlightReport and
// combined here when read, so no stored "current times" can drift out of sync.
import type { FlightDirection } from './flightLookup'
import { normalizeFlightDate, normalizeFlightNumber } from './guestFields'

export type TimesSource = 'ADMIN' | 'YOURS' | 'GUESTS' | 'AIRLINE' | 'NONE'

export interface FlightTimes {
  departTime: string | null // 'HH:MM' local at origin
  arriveDate: string | null // 'YYYY-MM-DD' local at destination
  arriveTime: string | null // 'HH:MM' local at destination
}

export interface FlightRecord {
  date: string
  direction: string
  apiStatus: string
  apiDepartDate: string | null
  apiDepartTime: string | null
  apiArriveDate: string | null
  apiArriveTime: string | null
  adminDepartTime: string | null
  adminArriveDate: string | null
  adminArriveTime: string | null
}

export interface ReportRecord {
  guestId: string
  familyId: string
  departTime: string
  arriveDate: string | null
  arriveTime: string
  updatedAt: Date
}

export interface ResolvedFlight extends FlightTimes {
  source: TimesSource
  confirmations: number // families whose latest report matches the times shown
  conflict: boolean // a family's latest report disagrees with the times shown
}

/** The date a flight takes off: the airline data knows it; otherwise ARRIVAL dates are landing dates */
export const departDateOf = (flight: Pick<FlightRecord, 'date' | 'apiDepartDate'>) => flight.apiDepartDate ?? flight.date

/** The date a flight lands with these times: without an arriveDate, the day it takes off */
export const landingDateOf = (flight: Pick<FlightRecord, 'date' | 'apiDepartDate'>, times: FlightTimes) =>
  times.arriveDate ?? departDateOf(flight)

const timesKey = (flight: FlightRecord, t: FlightTimes) => `${t.departTime}|${landingDateOf(flight, t)}|${t.arriveTime}`

const airlineTimes = (f: FlightRecord): FlightTimes | null =>
  f.apiStatus === 'FOUND' || f.apiStatus === 'MISMATCH'
    ? { departTime: f.apiDepartTime, arriveDate: f.apiArriveDate, arriveTime: f.apiArriveTime }
    : null

const NO_TIMES: FlightTimes = { departTime: null, arriveDate: null, arriveTime: null }

/** Whether two sets of times for this flight are the same, reading a missing arriveDate as the takeoff date */
export const sameFlightTimes = (flight: FlightRecord, a: FlightTimes, b: FlightTimes) => timesKey(flight, a) === timesKey(flight, b)

/** Each family's latest report, latest first */
function latestPerFamily<R extends ReportRecord>(reports: R[]) {
  const latestFirst = reports.toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  return latestFirst.filter((r, i) => latestFirst.findIndex((o) => o.familyId === r.familyId) === i)
}

/** The latest report of each family whose times disagree with the times shown */
export const conflictingReports = <R extends ReportRecord>(flight: FlightRecord, reports: R[], times: FlightTimes) =>
  latestPerFamily(reports).filter((r) => !sameFlightTimes(flight, r, times))

/**
 * The times a family of `viewerGuestIds` sees (or the admin, when there are none). Order: the
 * admin's times, the family's own latest report, then a vote between the airline data and the
 * families' reports, each family voting once with its latest report. The airline data counts as one
 * vote and wins ties, so one family who says "mine are different" changes only their own page until
 * a second family agrees with them.
 */
export function resolveFlightTimes(flight: FlightRecord, reports: ReportRecord[], viewerGuestIds: string[] = []): ResolvedFlight {
  const airline = airlineTimes(flight)
  const latestFirst = reports.toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  const votes = latestPerFamily(latestFirst)

  const finish = (times: FlightTimes, source: TimesSource): ResolvedFlight => {
    const key = timesKey(flight, times)
    const matching = votes.filter((r) => timesKey(flight, r) === key).length
    return { ...times, source, confirmations: matching, conflict: matching < votes.length }
  }

  if (flight.adminDepartTime || flight.adminArriveTime) {
    return finish(
      {
        departTime: flight.adminDepartTime ?? airline?.departTime ?? null,
        arriveDate: flight.adminArriveDate ?? airline?.arriveDate ?? null,
        arriveTime: flight.adminArriveTime ?? airline?.arriveTime ?? null,
      },
      'ADMIN'
    )
  }

  const own = latestFirst.find((r) => viewerGuestIds.includes(r.guestId))
  if (own) return finish(own, 'YOURS')

  // Vote: each distinct set of times the families reported, plus one vote for the airline data
  const tallies = new Map<string, { times: FlightTimes; votes: number; latest: number; airline: boolean }>()
  if (airline) tallies.set(timesKey(flight, airline), { times: airline, votes: 1, latest: 0, airline: true })
  for (const r of votes) {
    const key = timesKey(flight, r)
    const tally = tallies.get(key) ?? { times: r, votes: 0, latest: 0, airline: false }
    tally.votes++
    tally.latest = Math.max(tally.latest, r.updatedAt.getTime())
    tallies.set(key, tally)
  }
  const winner = [...tallies.values()].sort(
    (a, b) => b.votes - a.votes || Number(b.airline) - Number(a.airline) || b.latest - a.latest
  )[0]
  if (!winner) return finish(NO_TIMES, 'NONE')
  return finish(winner.times, winner.airline && winner.votes === 1 ? 'AIRLINE' : 'GUESTS')
}

/**
 * How many minutes the origin's clock is ahead of UTC at takeoff, from the UTC time the airline data
 * also holds (OAG's departure.date/time.utc, FlightAware's scheduled_out); null without airline data
 */
export function originUtcOffset(flight: { apiDepartDate: string | null; apiDepartTime: string | null; apiRaw: unknown }) {
  const raw = flight.apiRaw as { departure?: { date?: { utc?: string }; time?: { utc?: string } }; scheduled_out?: string } | null
  const oag = raw?.departure?.date?.utc && raw.departure.time?.utc && `${raw.departure.date.utc}T${raw.departure.time.utc}:00Z`
  const utc = raw?.scheduled_out ?? oag
  if (!utc || !flight.apiDepartDate || !flight.apiDepartTime) return null
  const offset = (Date.parse(`${flight.apiDepartDate}T${flight.apiDepartTime}:00Z`) - Date.parse(utc)) / 60_000
  return Number.isNaN(offset) ? null : offset
}

export interface GuestFlightFields {
  arrivalFlightNumber: string | null
  arrivalDate: string | null
  departureFlightNumber: string | null
  departureDate: string | null
}

export interface FlightTarget {
  flightNumber: string
  date: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function target(number: string | null, date: string | null): FlightTarget | null {
  const flightNumber = normalizeFlightNumber(number) // older rows predate normalizing on save
  return flightNumber && date && DATE_RE.test(date) ? { flightNumber, date } : null
}

/** Which Flight each of a guest's links should point at, from the number + date they entered (null: no link) */
export function flightTargets(guest: GuestFlightFields): Record<FlightDirection, FlightTarget | null> {
  return {
    ARRIVAL: target(guest.arrivalFlightNumber, guest.arrivalDate),
    DEPARTURE: target(guest.departureFlightNumber, guest.departureDate),
  }
}

const sameTarget = (a: FlightTarget | null, b: FlightTarget | null) =>
  a?.flightNumber === b?.flightNumber && a?.date === b?.date

/**
 * Whether saving `next` needs linkGuestFlights: the flight entries changed, or a link doesn't match
 * them yet (guests saved before links existed). Lets autosaves that don't touch flights skip it.
 */
export function flightLinksStale(
  prev: GuestFlightFields & { arrivalFlightId: string | null; departureFlightId: string | null },
  next: GuestFlightFields
) {
  const before = flightTargets(prev)
  const after = flightTargets(next)
  return (
    !sameTarget(before.ARRIVAL, after.ARRIVAL) ||
    !sameTarget(before.DEPARTURE, after.DEPARTURE) ||
    !after.ARRIVAL !== !prev.arrivalFlightId ||
    !after.DEPARTURE !== !prev.departureFlightId
  )
}

// --- Admin travel board --------------------------------------------------------------------------

/** A flight entry that can't be linked: a number without a valid date, or a date without a number */
export interface UnusableEntry {
  direction: FlightDirection
  flightNumber: string | null
  date: string | null
}

export function unusableFlightEntries(guest: GuestFlightFields): UnusableEntry[] {
  const targets = flightTargets(guest)
  const entries = [
    ['ARRIVAL', guest.arrivalFlightNumber, guest.arrivalDate],
    ['DEPARTURE', guest.departureFlightNumber, guest.departureDate],
  ] as const
  return entries.flatMap(([direction, flightNumber, date]) =>
    !targets[direction] && (flightNumber?.trim() || date?.trim()) ? [{ direction, flightNumber, date }] : []
  )
}

export type Attention = 'CONFLICT' | 'NOT_FOUND' | 'ERROR' | 'MISMATCH' | 'PENDING'

/**
 * Why the admin should look at a flight: a family's report disagrees with the times shown, or the
 * airline data is missing or doubtful. Admin times settle the latter.
 */
export function attentionReasons(flight: FlightRecord, times: ResolvedFlight): Attention[] {
  const reasons: Attention[] = []
  if (times.conflict) reasons.push('CONFLICT')
  if (times.source !== 'ADMIN' && ['NOT_FOUND', 'ERROR', 'MISMATCH', 'PENDING'].includes(flight.apiStatus)) {
    reasons.push(flight.apiStatus as Attention)
  }
  return reasons
}

/** What the admin sees as the source of a flight's times */
export function sourceLabel(flight: { apiStatus: string; apiCrossCheck: string | null }, times: ResolvedFlight) {
  if (times.source === 'ADMIN') return 'Admin'
  if (times.source === 'GUESTS') return `${times.confirmations} ${times.confirmations === 1 ? 'family' : 'families'} confirmed`
  if (times.source === 'AIRLINE') return flight.apiCrossCheck === 'AGREES' ? '✓ FlightAware agrees' : 'Airline'
  return { NOT_FOUND: 'Not found', PENDING: 'Not looked up yet', ERROR: 'Lookup failed' }[flight.apiStatus] ?? 'No times'
}

export interface BoardFlight extends Pick<FlightRecord, 'date' | 'apiDepartDate'> {
  direction: string
  times: FlightTimes
  guests: unknown[]
}

/** When a flight is at SJD, in Cabo time: landing for arrivals, takeoff for departures */
export const caboTime = (f: BoardFlight) =>
  f.direction === 'ARRIVAL' ? { date: landingDateOf(f, f.times), time: f.times.arriveTime } : { date: f.date, time: f.times.departTime }

export const GROUP_GAP_MINUTES = 45

/** Flights at SJD at most GROUP_GAP_MINUTES apart, from start to end; start null holds flights with no known time */
export interface TimeGroup<T> {
  start: string | null
  end: string | null
  flights: T[]
  headcount: number
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** Flights by Cabo day, then by SJD time, starting a new group after a gap of more than GROUP_GAP_MINUTES */
export function timeGroups<T extends BoardFlight>(flights: T[]): { date: string; groups: TimeGroup<T>[] }[] {
  const days = new Map<string, T[]>()
  for (const f of flights) {
    const { date } = caboTime(f)
    days.set(date, [...(days.get(date) ?? []), f])
  }
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => {
      const groups: Omit<TimeGroup<T>, 'headcount'>[] = []
      const timed = list.filter((f) => caboTime(f).time).sort((a, b) => caboTime(a).time!.localeCompare(caboTime(b).time!))
      for (const f of timed) {
        const time = caboTime(f).time!
        const last = groups.at(-1)
        if (last && minutes(time) - minutes(last.end!) <= GROUP_GAP_MINUTES) {
          last.flights.push(f)
          last.end = time
        } else {
          groups.push({ start: time, end: time, flights: [f] })
        }
      }
      const unknown = list.filter((f) => !caboTime(f).time)
      if (unknown.length) groups.push({ start: null, end: null, flights: unknown })
      return { date, groups: groups.map((g) => ({ ...g, headcount: g.flights.reduce((n, f) => n + f.guests.length, 0) })) }
    })
}

export const flightLabel = (f: { flightNumber: string; direction: string; date: string }) =>
  `${f.flightNumber} (${f.direction === 'ARRIVAL' ? 'arriving' : 'leaving'} ${f.date})`

type AirlineFields = Pick<FlightRecord, 'apiStatus' | 'apiDepartDate' | 'apiDepartTime' | 'apiArriveDate' | 'apiArriveTime'>

const AIRLINE_FIELDS: [keyof AirlineFields, string][] = [
  ['apiStatus', 'status'],
  ['apiDepartDate', 'departure date'],
  ['apiDepartTime', 'departure time'],
  ['apiArriveDate', 'arrival date'],
  ['apiArriveTime', 'arrival time'],
]

/**
 * What a lookup changed in the airline data, e.g. "arrival time 10:53 → 11:15"; null when nothing
 * did. Times that went away are covered by the status change that wiped them.
 */
export function airlineChanges(before: AirlineFields, after: AirlineFields): string | null {
  const changes = AIRLINE_FIELDS.filter(([key]) => before[key] !== after[key] && (key === 'apiStatus' || after[key])).map(
    ([key, label]) => `${label} ${before[key] ?? 'none'} → ${after[key] ?? 'none'}`
  )
  return changes.length ? changes.join(', ') : null
}

// --- Itinerary -----------------------------------------------------------------------------------

/** The guests who haven't entered an arrival or a departure flight number */
export const missingFlights = <G extends Pick<GuestFlightFields, 'arrivalFlightNumber' | 'departureFlightNumber'>>(guests: G[]) =>
  guests.filter((g) => !g.arrivalFlightNumber?.trim() || !g.departureFlightNumber?.trim())

/** Whether a guest has entered neither flight number, so copying someone's flights loses nothing */
export const hasNoFlights = (g: Pick<GuestFlightFields, 'arrivalFlightNumber' | 'departureFlightNumber'>) =>
  !g.arrivalFlightNumber?.trim() && !g.departureFlightNumber?.trim()

/** The itinerary's ask for missing flights: for everyone on it, or for some of them by first name */
export const addFlightsPrompt = (firstNames: string[], everyone: boolean) =>
  everyone
    ? "Add your flights and they'll show up here."
    : `Add flights for ${new Intl.ListFormat('en').format(firstNames)} and they'll show up here.`

/** A guest's flights as saved: numbers normalized, each date kept only with its number */
export function flightFields(g: GuestFlightFields): GuestFlightFields {
  const arrivalFlightNumber = normalizeFlightNumber(g.arrivalFlightNumber)
  const departureFlightNumber = normalizeFlightNumber(g.departureFlightNumber)
  return {
    arrivalFlightNumber,
    arrivalDate: normalizeFlightDate(g.arrivalDate, arrivalFlightNumber),
    departureFlightNumber,
    departureDate: normalizeFlightDate(g.departureDate, departureFlightNumber),
  }
}

/** Whether a guest has entered both flights, each with a number and a date, so they can be copied */
export function hasBothFlights(guest: GuestFlightFields) {
  const targets = flightTargets(guest)
  return !!(targets.ARRIVAL && targets.DEPARTURE)
}

/** The guests with both flights entered, minus any with the same flights as one before them */
export function flightCopySources<G extends GuestFlightFields>(guests: G[]) {
  const key = (g: G) => JSON.stringify(flightFields(g))
  const sources = guests.filter(hasBothFlights)
  return sources.filter((g, i) => sources.findIndex((o) => key(o) === key(g)) === i)
}

/** The itinerary's offer to copy flights to someone missing them, by first name: the question and a button per source */
export const copyFlightsPrompt = (firstName: string, sourceNames: string[]) => ({
  question: `${firstName}, same flights as ${new Intl.ListFormat('en', { type: 'disjunction' }).format(sourceNames)}?`,
  buttons: sourceNames.map((name) => (sourceNames.length === 1 ? `Copy ${name}'s flights` : `Copy ${name}'s`)),
})
