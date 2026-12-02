// A family's flights as itinerary events (generated, not ItineraryEntry rows). Pure, so the page and
// the tests share it.
import { departDateOf, landingDateOf, resolveFlightTimes, sameFlightTimes, type FlightRecord, type ReportRecord } from './flights'
import { formatTime, type VisibleEvent } from './itinerary'

export interface ViewerFlight extends FlightRecord {
  id: string
  flightNumber: string
  origin: string | null
  destination: string | null
  originUtcOffset: number | null // see originUtcOffset in lib/flights.ts
  reports: ReportRecord[] // everyone's
  guestIds: string[] // the viewing family's guests on it
}

/** Where a flight's times stand for the viewing family */
export type FlightStatus =
  | 'ASK' // airline data or other guests' times: "Are these your times?"
  | 'ADD' // no times: "Add your times"
  | 'CONFIRMED' // the family reported the times everyone else sees
  | 'YOURS' // the family reported other times
  | 'ADMIN' // set by the couple

export interface FlightEventInfo {
  flightId: string
  /** Shown instead of startTime: the time on `zone`'s clock (Cabo when null); null when unknown */
  time: string | null
  zone: string | null
  status: FlightStatus
  /** The flight's last event, which carries its status and the questions */
  main: boolean
  confirmations: number // families whose reports match the times shown
  notFound: boolean // the airline data doesn't know the flight and nobody has given times
  flightNumber: string
  date: string // as the guest entered it: the landing date for arrivals, the takeoff date for departures
  from: string | null // null when the airline data doesn't know the airport
  to: string | null
  departDate: string
  departTime: string | null
  arriveDate: string | null
  arriveTime: string | null
}

const CABO_UTC_OFFSET = -7 * 60
const MINUTE = 60_000

/** A wall-clock time at a place `utcOffset` minutes ahead of UTC, as Cabo date and time */
function inCabo(date: string, time: string, utcOffset: number) {
  const iso = new Date(Date.parse(`${date}T${time}:00Z`) + (CABO_UTC_OFFSET - utcOffset) * MINUTE).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}

/** "2026-12-08" -> "Dec 8" */
export const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function statusFor(flight: ViewerFlight, familyGuestIds: string[]) {
  const times = resolveFlightTimes(flight, flight.reports, familyGuestIds)
  if (times.source !== 'YOURS') {
    const status: FlightStatus = times.source === 'ADMIN' ? 'ADMIN' : times.source === 'NONE' ? 'ADD' : 'ASK'
    return { times, status }
  }
  const others = resolveFlightTimes(flight, flight.reports.filter((r) => !familyGuestIds.includes(r.guestId)))
  const agrees = others.source !== 'NONE' && sameFlightTimes(flight, others, times)
  return { times, status: agrees ? ('CONFIRMED' as const) : ('YOURS' as const) }
}

/** Where a flight stands for the family: its times and status, without its place on the itinerary */
export function flightInfo(flight: ViewerFlight, familyGuestIds: string[]): FlightEventInfo {
  const { times, status } = statusFor(flight, familyGuestIds)
  const arrival = flight.direction === 'ARRIVAL'
  return {
    flightId: flight.id,
    time: null,
    zone: null,
    status,
    main: false,
    confirmations: times.confirmations,
    notFound: flight.apiStatus === 'NOT_FOUND' && times.source === 'NONE',
    flightNumber: flight.flightNumber,
    date: flight.date,
    from: flight.origin ?? (arrival ? null : 'SJD'),
    to: flight.destination ?? (arrival ? 'SJD' : null),
    departDate: departDateOf(flight),
    departTime: times.departTime,
    arriveDate: times.arriveDate,
    arriveTime: times.arriveTime,
  }
}

/**
 * Events for each flight the family is on: an arrival departs its origin (on the origin's clock) and
 * lands in Cabo; a departure leaves Cabo. startTime is in Cabo time for sorting. A takeoff elsewhere
 * is converted with the origin's UTC offset when the airline data gives one, and otherwise sorts
 * just before the landing on the same day.
 */
export function flightEvents(flights: ViewerFlight[], familyGuestIds: string[]): VisibleEvent[] {
  return flights.flatMap((flight) => {
    const info = flightInfo(flight, familyGuestIds)
    const arrival = flight.direction === 'ARRIVAL'
    const { departDate } = info
    const from = flight.origin ?? (arrival ? null : 'SJD')
    const to = flight.destination ?? (arrival ? 'SJD' : null)
    const event = (key: string, title: string, description: string, date: string, time: string | null, more: Partial<FlightEventInfo> = {}): VisibleEvent => ({
      id: `flight-${flight.id}-${key}`,
      title,
      description,
      location: null,
      locationUrl: null,
      dressCode: null,
      startTime: time ?? '00:00',
      // Without a time it lasts the whole day, so it isn't shown as past until the day is over
      endTime: time ? null : '23:59',
      realStartTime: null,
      guestIds: flight.guestIds,
      date,
      children: [],
      flight: { ...info, time, ...more },
    })

    if (!arrival) {
      const landing = info.arriveTime
        ? `, landing ${formatTime(info.arriveTime)} ${to ?? 'local'} time${info.arriveDate && info.arriveDate !== departDate ? ` on ${shortDate(info.arriveDate)}` : ''}`
        : ''
      return [event('leave', '✈ Leave Cabo', `${flight.flightNumber}${to ? ` to ${to}` : ''}${landing}`, flight.date, info.departTime, { main: true })]
    }

    const landDate = landingDateOf(flight, info)
    const land = event('land', 'Land in Cabo (SJD)', `${flight.flightNumber}${from ? ` from ${from}` : ''}`, landDate, info.arriveTime, { main: true })
    if (!info.departTime) return [land]

    const at =
      flight.originUtcOffset !== null
        ? inCabo(departDate, info.departTime, flight.originUtcOffset)
        : { date: departDate, time: departDate === landDate && info.arriveTime ? info.arriveTime : info.departTime }
    const zone = `${from ?? 'local'} time${at.date !== departDate ? `, ${shortDate(departDate)}` : ''}`
    const depart = event('depart', `✈ Depart ${from ?? 'for Cabo'}`, `${flight.flightNumber} to Cabo (SJD)`, at.date, at.time, { time: info.departTime, zone })
    return [depart, land]
  })
}

/** A flight as the RSVP form shows it under a guest's flight fields */
export interface RsvpFlight extends FlightEventInfo {
  direction: string
  apiStatus: string
  guestIds: string[]
}

export const rsvpFlight = (flight: ViewerFlight, familyGuestIds: string[]): RsvpFlight => ({
  ...flightInfo(flight, familyGuestIds),
  main: true,
  direction: flight.direction,
  apiStatus: flight.apiStatus,
  guestIds: flight.guestIds,
})

/**
 * "AS 1326 · Leaves LAX 8:00 AM, lands in Cabo 11:31 AM", naming the day of a takeoff or landing
 * that isn't on the date the guest entered
 */
export function flightSummary(f: RsvpFlight) {
  const arrival = f.direction === 'ARRIVAL'
  const on = (date: string) => (date === f.date ? '' : ` on ${shortDate(date)}`)
  const at = (place: string | null) => (place ? `${place} ` : '')
  const leaves = f.departTime && `leaves ${at(arrival ? f.from : 'Cabo')}${formatTime(f.departTime)}${on(f.departDate)}`
  const lands = f.arriveTime && `lands ${at(arrival ? 'in Cabo' : f.to && `in ${f.to}`)}${formatTime(f.arriveTime)}${on(f.arriveDate ?? f.departDate)}`
  const times = [leaves, lands].filter(Boolean).join(', ')
  return `${f.flightNumber} · ${times.charAt(0).toUpperCase()}${times.slice(1)}`
}
