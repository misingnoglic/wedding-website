// Which times a flight shows. Each kind of source is stored separately on Flight / FlightReport and
// combined here when read, so no stored "current times" can drift out of sync.
import type { FlightDirection } from './flightLookup'
import { normalizeFlightNumber } from './guestFields'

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
  departTime: string
  arriveDate: string | null
  arriveTime: string
  updatedAt: Date
}

export interface ResolvedFlight extends FlightTimes {
  source: TimesSource
  confirmations: number // reports that match the times shown
  conflict: boolean // a report, or FlightAware, disagrees with the times shown
}

/** The date a flight takes off: the airline data knows it; otherwise ARRIVAL dates are landing dates */
const departDateOf = (flight: FlightRecord) => flight.apiDepartDate ?? flight.date

/** Reports leave arriveDate out when it's the takeoff date, so compare with that filled in */
const timesKey = (t: FlightTimes, departDate: string) => `${t.departTime}|${t.arriveDate ?? departDate}|${t.arriveTime}`

const airlineTimes = (f: FlightRecord): FlightTimes | null =>
  f.apiStatus === 'FOUND' || f.apiStatus === 'MISMATCH'
    ? { departTime: f.apiDepartTime, arriveDate: f.apiArriveDate, arriveTime: f.apiArriveTime }
    : null

const NO_TIMES: FlightTimes = { departTime: null, arriveDate: null, arriveTime: null }

/**
 * The times `viewerGuestId` sees (or the admin, when omitted). Order: the admin's times, the viewer's
 * own report, then a vote between the airline data and guests' reports. The airline data counts as
 * one vote and wins ties, so one guest who says "mine are different" changes only their own page
 * until a second guest agrees with them.
 */
export function resolveFlightTimes(flight: FlightRecord, reports: ReportRecord[], viewerGuestId?: string): ResolvedFlight {
  const departDate = departDateOf(flight)
  const airline = airlineTimes(flight)

  const finish = (times: FlightTimes, source: TimesSource): ResolvedFlight => {
    const key = timesKey(times, departDate)
    const matching = reports.filter((r) => timesKey(r, departDate) === key).length
    return {
      ...times,
      source,
      confirmations: matching,
      conflict: matching < reports.length || flight.apiStatus === 'MISMATCH',
    }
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

  const own = viewerGuestId ? reports.find((r) => r.guestId === viewerGuestId) : undefined
  if (own) return finish(own, 'YOURS')

  // Vote: each distinct set of reported times, plus one vote for the airline data
  const tallies = new Map<string, { times: FlightTimes; votes: number; latest: number; airline: boolean }>()
  if (airline) tallies.set(timesKey(airline, departDate), { times: airline, votes: 1, latest: 0, airline: true })
  for (const r of reports) {
    const key = timesKey(r, departDate)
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
