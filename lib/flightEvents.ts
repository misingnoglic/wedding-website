// A family's flights as itinerary events (generated, not ItineraryEntry rows). Pure, so the page and
// the tests share it.
import { departDateOf, landingDateOf, resolveFlightTimes, sameFlightTimes, type FlightRecord, type ReportRecord } from './flights'
import { formatDate, formatTime, type VisibleEvent } from './itinerary'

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
  notFound: string | null
  from: string
  to: string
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
const shortDate = (d: string) =>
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

/**
 * Events for each flight the family is on: an arrival departs its origin (on the origin's clock) and
 * lands in Cabo; a departure leaves Cabo. startTime is in Cabo time for sorting. A takeoff elsewhere
 * is converted with the origin's UTC offset when the airline data gives one, and otherwise sorts
 * just before the landing on the same day.
 */
export function flightEvents(flights: ViewerFlight[], familyGuestIds: string[]): VisibleEvent[] {
  return flights.flatMap((flight) => {
    const { times, status } = statusFor(flight, familyGuestIds)
    const arrival = flight.direction === 'ARRIVAL'
    const departDate = departDateOf(flight)
    const from = flight.origin ?? (arrival ? null : 'SJD')
    const to = flight.destination ?? (arrival ? 'SJD' : null)
    const info: FlightEventInfo = {
      flightId: flight.id,
      time: null,
      zone: null,
      status,
      main: false,
      confirmations: times.confirmations,
      notFound:
        flight.apiStatus === 'NOT_FOUND' && times.source === 'NONE'
          ? `We couldn't find ${flight.flightNumber} on ${formatDate(flight.date)}.`
          : null,
      from: from ?? 'origin',
      to: to ?? 'destination',
      departDate,
      departTime: times.departTime,
      arriveDate: times.arriveDate,
      arriveTime: times.arriveTime,
    }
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
      const landing = times.arriveTime
        ? `, landing ${formatTime(times.arriveTime)} ${to ?? 'local'} time${times.arriveDate && times.arriveDate !== departDate ? ` on ${shortDate(times.arriveDate)}` : ''}`
        : ''
      return [event('leave', '✈ Leave Cabo', `${flight.flightNumber}${to ? ` to ${to}` : ''}${landing}`, flight.date, times.departTime, { main: true })]
    }

    const landDate = landingDateOf(flight, times)
    const land = event('land', 'Land in Cabo (SJD)', `${flight.flightNumber}${from ? ` from ${from}` : ''}`, landDate, times.arriveTime, { main: true })
    if (!times.departTime) return [land]

    const at =
      flight.originUtcOffset !== null
        ? inCabo(departDate, times.departTime, flight.originUtcOffset)
        : { date: departDate, time: departDate === landDate && times.arriveTime ? times.arriveTime : times.departTime }
    const zone = `${from ?? 'local'} time${at.date !== departDate ? `, ${shortDate(departDate)}` : ''}`
    const depart = event('depart', `✈ Depart ${from ?? 'for Cabo'}`, `${flight.flightNumber} to Cabo (SJD)`, at.date, at.time, { time: times.departTime, zone })
    return [depart, land]
  })
}
