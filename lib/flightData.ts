// Database side of flights: linking guests to Flight rows and storing airline lookups. Server only.
import { Prisma } from '@prisma/client'
import { after } from 'next/server'
import { logAuditEvent } from './audit'
import { db } from './db'
import { isCompleteFlightNumber } from './guestFields'
import { lookupFlight, type FlightDirection, type LookupResult } from './flightLookup'
import {
  airlineChanges,
  flightLabel,
  flightTargets,
  originUtcOffset,
  resolveFlightTimes,
  unusableFlightEntries,
  type GuestFlightFields,
} from './flights'

const LINK_COLUMNS = [
  ['ARRIVAL', 'arrivalFlightId'],
  ['DEPARTURE', 'departureFlightId'],
] as const

/**
 * Points a guest's arrival/departure links at the Flight for the number + date they entered,
 * creating the Flight if it's new, or clears a link when there's no usable entry. Pass the save's
 * transaction client so the link commits with the rest of the guest. When a link moves, the guest's
 * reported times for the old flight are deleted, since they no longer apply, and the old flight
 * itself goes if nobody else is on it (a guest fixing a number or clicking through dates would
 * otherwise leave a Flight behind for each one).
 * Returns the linked flights that have never been looked up and whose numbers are complete enough
 * to look up (an incomplete one still saves and links, but never reaches the airline APIs).
 */
export async function linkGuestFlights(tx: Prisma.TransactionClient, guestId: string, fields: GuestFlightFields) {
  const targets = flightTargets(fields)
  const current = await tx.guest.findUniqueOrThrow({
    where: { id: guestId },
    select: { arrivalFlightId: true, departureFlightId: true },
  })

  const links: Prisma.GuestUncheckedUpdateInput = {}
  const left: string[] = []
  const pending: string[] = []
  for (const [direction, column] of LINK_COLUMNS) {
    const target = targets[direction]
    const flight = target
      ? await tx.flight.upsert({
          where: { flightNumber_date_direction: { ...target, direction } },
          create: { ...target, direction },
          update: {},
          select: { id: true, apiStatus: true },
        })
      : null
    const previousId = current[column]
    if ((flight?.id ?? null) !== previousId) {
      links[column] = flight?.id ?? null
      if (previousId) {
        await tx.flightReport.deleteMany({ where: { guestId, flightId: previousId } })
        left.push(previousId)
      }
    }
    if (flight?.apiStatus === 'PENDING' && isCompleteFlightNumber(target?.flightNumber)) pending.push(flight.id)
  }

  if (Object.keys(links).length) await tx.guest.update({ where: { id: guestId }, data: links })
  if (left.length) await deleteUnusedFlights(tx, left)
  return pending
}

export const hasGuests: Prisma.FlightWhereInput = { OR: [{ arrivalGuests: { some: {} } }, { departureGuests: { some: {} } }] }

/** Deletes these flights if no guest is on them and the admin hasn't set times on them */
async function deleteUnusedFlights(tx: Prisma.TransactionClient, flightIds: string[]) {
  await tx.flight.deleteMany({
    where: {
      id: { in: flightIds },
      NOT: hasGuests,
      adminDepartTime: null,
      adminArriveTime: null,
    },
  })
}

/** The airline-data columns for a lookup result. Admin times are never part of it */
export function apiFields(result: LookupResult): Prisma.FlightUpdateInput {
  const leg = result.leg
  return {
    apiStatus: result.status,
    apiSource: result.source,
    apiCrossCheck: result.crossCheck,
    apiNote: result.note,
    apiCheckedAt: new Date(),
    apiDepartDate: leg?.departDate ?? null,
    apiDepartTime: leg?.departTime ?? null,
    apiArriveDate: leg?.arriveDate ?? null,
    apiArriveTime: leg?.arriveTime ?? null,
    operatingFlightNumber: leg?.operatingFlightNumber ?? null,
    apiRaw: leg ? (leg.raw as Prisma.InputJsonValue) : Prisma.DbNull,
    // The route only comes from the airline data when it found one, so an admin-typed route survives a miss
    ...(leg ? { origin: leg.origin, destination: leg.destination } : {}),
  }
}

/**
 * Looks a flight up again and stores the answer. A failed call (ERROR) keeps any times found
 * earlier rather than wiping them.
 */
export async function refreshFlight(flightId: string, options?: { crossCheck?: boolean }) {
  const flight = await db.flight.findUniqueOrThrow({ where: { id: flightId } })
  const result = await lookupFlight(flight.flightNumber, flight.date, flight.direction as FlightDirection, options)
  const data: Prisma.FlightUpdateInput =
    result.status === 'ERROR' && flight.apiDepartTime
      ? { apiNote: result.note, apiCheckedAt: new Date() }
      : apiFields(result)
  return { result, before: flight, flight: await db.flight.update({ where: { id: flightId }, data }) }
}

/**
 * For the admin: refreshes a flight with a FlightAware cross-check, and records an audit event when
 * the airline's times or the status changed (e.g. FOUND becoming NOT_FOUND after a renumbering).
 */
export async function refreshFlightAndRecord(flightId: string, actorName: string) {
  const { result, before, flight } = await refreshFlight(flightId, { crossCheck: true })
  const changes = airlineChanges(before, flight)
  if (changes) {
    await logAuditEvent({
      actorType: 'ADMIN',
      actorName,
      eventType: 'FLIGHT_CHANGED',
      description: `Airline data for ${flightLabel(flight)} changed: ${changes}.`,
      details: { flightId, apiNote: flight.apiNote },
    })
  }
  return { result, flight, changes }
}

/**
 * From a server action: looks up newly entered flights once the response has gone out, so saving
 * never waits on (or fails because of) the airline APIs. OAG only, with FlightAware as the fallback;
 * the backfill script does full cross-checks. Skipped without an OAG key (e.g. local dev).
 */
export function lookUpFlightsAfterResponse(flightIds: string[]) {
  if (flightIds.length === 0 || !process.env.OAG_FLIGHT_INFO_PRIMARY_KEY) return
  after(async () => {
    for (const id of new Set(flightIds)) {
      try {
        // A later autosave may have moved on from it (a corrected number, a date clicked past)
        const stillUsed = await db.flight.count({ where: { id, apiStatus: 'PENDING', ...hasGuests } })
        if (stillUsed) await refreshFlight(id, { crossCheck: false })
      } catch (e) {
        console.error(`Flight lookup failed for ${id}:`, e)
      }
    }
  })
}

/** Include for Flight.reports: resolveFlightTimes needs each report's family */
export const reportsWithFamily = { include: { guest: { select: { familyId: true } } } } as const
export const toReportRecord = <R extends { guest: { familyId: string } }>({ guest, ...r }: R) => ({ ...r, familyId: guest.familyId })

const boardGuest = { id: true, name: true, family: { select: { name: true } } } as const
const toBoardGuest = (g: { id: string; name: string; family: { name: string } }) => ({ id: g.id, name: g.name, familyName: g.family.name })
const notDeclined: Prisma.GuestWhereInput = { OR: [{ isAttendingWedding: null }, { isAttendingWedding: true }] }

/**
 * Every flight with a guest on it, split into arrivals and departures, each with its guests, their
 * reported times and the times everyone sees (no viewer); plus guests' flight entries that can't be
 * linked to a flight (a number without a valid date, or the other way round); plus the latest
 * airline changes. Guests who declined the wedding, and their reports, are left out; those who
 * haven't answered yet stay.
 */
export async function loadFlightBoard() {
  const [rows, entered, airlineChanges] = await Promise.all([
    db.flight.findMany({
      where: { OR: [{ arrivalGuests: { some: notDeclined } }, { departureGuests: { some: notDeclined } }] },
      omit: { apiRaw: true },
      include: {
        arrivalGuests: { where: notDeclined, select: boardGuest, orderBy: { name: 'asc' } },
        departureGuests: { where: notDeclined, select: boardGuest, orderBy: { name: 'asc' } },
        reports: { where: { guest: notDeclined }, ...reportsWithFamily },
      },
      orderBy: [{ date: 'asc' }, { flightNumber: 'asc' }],
    }),
    db.guest.findMany({
      where: {
        AND: [
          notDeclined,
          {
            OR: [
              { arrivalFlightNumber: { not: null } },
              { arrivalDate: { not: null } },
              { departureFlightNumber: { not: null } },
              { departureDate: { not: null } },
            ],
          },
        ],
      },
      select: { ...boardGuest, arrivalFlightNumber: true, arrivalDate: true, departureFlightNumber: true, departureDate: true },
      orderBy: { name: 'asc' },
    }),
    db.auditEvent.findMany({
      where: { eventType: 'FLIGHT_CHANGED' },
      select: { id: true, createdAt: true, description: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
  ])
  const flights = rows.map(({ arrivalGuests, departureGuests, ...f }) => {
    const reports = f.reports.map(toReportRecord)
    return {
      ...f,
      reports,
      guests: (f.direction === 'ARRIVAL' ? arrivalGuests : departureGuests).map(toBoardGuest),
      times: resolveFlightTimes(f, reports),
    }
  })
  return {
    arrivals: flights.filter((f) => f.direction === 'ARRIVAL'),
    departures: flights.filter((f) => f.direction === 'DEPARTURE'),
    unusable: entered.flatMap((g) => unusableFlightEntries(g).map((entry) => ({ ...entry, guest: toBoardGuest(g) }))),
    airlineChanges,
  }
}

export type FlightBoard = Awaited<ReturnType<typeof loadFlightBoard>>
export type FlightOnBoard = FlightBoard['arrivals'][number]

/** The flights these guests (one family) are on, with everyone's reports and which of these guests are on each */
export async function loadFamilyFlights(guestIds: string[]) {
  const ours = { where: { id: { in: guestIds } }, select: { id: true } }
  const rows = await db.flight.findMany({
    where: { OR: [{ arrivalGuests: { some: { id: { in: guestIds } } } }, { departureGuests: { some: { id: { in: guestIds } } } }] },
    include: { arrivalGuests: ours, departureGuests: ours, reports: reportsWithFamily },
  })
  return rows.map(({ arrivalGuests, departureGuests, apiRaw, ...f }) => {
    const onIt = new Set([...arrivalGuests, ...departureGuests].map((g) => g.id))
    return {
      ...f,
      reports: f.reports.map(toReportRecord),
      originUtcOffset: originUtcOffset({ ...f, apiRaw }),
      guestIds: guestIds.filter((id) => onIt.has(id)),
    }
  })
}
