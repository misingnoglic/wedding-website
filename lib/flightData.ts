// Database side of flights: linking guests to Flight rows and storing airline lookups. Server only.
import { Prisma } from '@prisma/client'
import { after } from 'next/server'
import { db } from './db'
import { lookupFlight, type FlightDirection, type LookupResult } from './flightLookup'
import { flightTargets, type GuestFlightFields } from './flights'

const LINK_COLUMNS = [
  ['ARRIVAL', 'arrivalFlightId'],
  ['DEPARTURE', 'departureFlightId'],
] as const

/**
 * Points a guest's arrival/departure links at the Flight for the number + date they entered,
 * creating the Flight if it's new, or clears a link when there's no usable entry. Pass the save's
 * transaction client so the link commits with the rest of the guest. When a link moves, the guest's
 * reported times for the old flight are deleted, since they no longer apply, and the old flight
 * itself goes if nobody else is on it (the RSVP form autosaves mid-typing, which would otherwise
 * leave a Flight behind for every half-typed number or date).
 * Returns the linked flights that have never been looked up.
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
    if (flight?.apiStatus === 'PENDING') pending.push(flight.id)
  }

  if (Object.keys(links).length) await tx.guest.update({ where: { id: guestId }, data: links })
  if (left.length) await deleteUnusedFlights(tx, left)
  return pending
}

const hasGuests: Prisma.FlightWhereInput = { OR: [{ arrivalGuests: { some: {} } }, { departureGuests: { some: {} } }] }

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
  return { result, flight: await db.flight.update({ where: { id: flightId }, data }) }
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
        // A later autosave may have moved on from it (half-typed number, date clicked past)
        const stillUsed = await db.flight.count({ where: { id, apiStatus: 'PENDING', ...hasGuests } })
        if (stillUsed) await refreshFlight(id, { crossCheck: false })
      } catch (e) {
        console.error(`Flight lookup failed for ${id}:`, e)
      }
    }
  })
}
