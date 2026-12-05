'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getAuthenticatedAdmin, getOptionalAuthenticatedFamily } from '@/lib/auth'
import { logAuditEvent } from '@/lib/audit'
import { linkGuestFlights, loadFamilyFlights, lookUpFlightsAfterResponse, refreshFlightAndRecord, reportsWithFamily, toReportRecord } from '@/lib/flightData'
import { rsvpFlight, type RsvpFlight } from '@/lib/flightEvents'
import { CABO_AIRPORT } from '@/lib/cabo'
import { addDays } from '@/lib/flightLookup'
import { departDateOf, flightFields, flightLabel, hasBothFlights, hasNoFlights, resolveFlightTimes, sameFlightTimes } from '@/lib/flights'
import { isValidDate, isValidTime } from '@/lib/itinerary'

type Result = { error?: string; message?: string }

export interface AdminTimesInput {
  departTime: string
  arriveTime: string
  arriveDate: string
  airport: string // The non-Cabo end, when the route didn't come from the airline data
}

async function log(adminName: string, description: string) {
  await logAuditEvent({ actorType: 'ADMIN', actorName: `${adminName} (Admin)`, eventType: 'FLIGHT_UPDATED', description })
}

export async function saveFlightAdminTimes(flightId: string, input: AdminTimesInput): Promise<Result> {
  const admin = await getAuthenticatedAdmin()

  const departTime = input.departTime.trim() || null
  const arriveTime = input.arriveTime.trim() || null
  const arriveDate = input.arriveDate.trim() || null
  const airport = input.airport.trim().toUpperCase()
  if (!departTime && !arriveTime) return { error: 'Enter a departure or arrival time.' }
  if ((departTime && !isValidTime(departTime)) || (arriveTime && !isValidTime(arriveTime))) {
    return { error: 'Times must look like 14:05.' }
  }
  if (arriveDate && !isValidDate(arriveDate)) return { error: 'The arrival date must look like 2026-12-09.' }
  if (airport && !/^[A-Z]{3}$/.test(airport)) return { error: 'Airport codes are three letters, like LAX.' }

  const flight = await db.flight.findUnique({ where: { id: flightId } })
  if (!flight) return { error: 'That flight no longer exists.' }
  const currentAirport = flight.direction === 'ARRIVAL' ? flight.origin : flight.destination
  const route = !airport || airport === currentAirport
    ? null
    : flight.direction === 'ARRIVAL'
      ? { origin: airport, destination: CABO_AIRPORT }
      : { origin: CABO_AIRPORT, destination: airport }

  await db.flight.update({
    where: { id: flightId },
    data: { adminDepartTime: departTime, adminArriveTime: arriveTime, adminArriveDate: arriveDate, adminUpdatedAt: new Date(), ...route },
  })
  const changes = [
    departTime && `departs ${departTime}`,
    arriveTime && `arrives ${arriveDate ? `${arriveDate} ` : ''}${arriveTime}`,
    route && `route ${route.origin} → ${route.destination}`,
  ]
  await log(admin.name, `Set times for ${flightLabel(flight)}: ${changes.filter(Boolean).join(', ')}.`)
  revalidatePath('/itinerary')
  revalidatePath('/admin')
  return {}
}

export async function clearFlightAdminTimes(flightId: string): Promise<Result> {
  const admin = await getAuthenticatedAdmin()

  const flight = await db.flight.findUnique({ where: { id: flightId } })
  if (!flight) return { error: 'That flight no longer exists.' }
  await db.flight.update({
    where: { id: flightId },
    data: { adminDepartTime: null, adminArriveTime: null, adminArriveDate: null, adminUpdatedAt: null },
  })
  await log(admin.name, `Cleared the admin times for ${flightLabel(flight)}.`)
  revalidatePath('/itinerary')
  revalidatePath('/admin')
  return {}
}

/** Looks the flight up again in OAG and FlightAware. FlightAware is rate limited, so this takes ~10 seconds */
export async function refreshFlightFromAirline(flightId: string): Promise<Result> {
  const admin = await getAuthenticatedAdmin()

  try {
    const { result, changes } = await refreshFlightAndRecord(flightId, `${admin.name} (Admin)`)
    revalidatePath('/itinerary')
    revalidatePath('/admin')
    if (result.status === 'ERROR') return { error: result.note || 'The airline lookup failed.' }
    return { message: changes ? `Changed: ${changes}` : 'No change' }
  } catch (error) {
    console.error('Flight refresh error:', error)
    return { error: 'Failed to refresh the flight.' }
  }
}

export interface ReportTimesInput {
  departTime: string
  arriveTime: string
  arriveDate: string // Empty when it lands the day it takes off
}

/**
 * A family says these are their times for a flight, from the itinerary: saved as a report for each
 * of the family's guests on it. An admin impersonating the family can do it too, as on the RSVP form.
 */
export async function reportFlightTimes(flightId: string, input: ReportTimesInput): Promise<Result> {
  const family = await getOptionalAuthenticatedFamily()
  if (!family) return { error: 'Please log in again.' }

  const flight = await db.flight.findUnique({ where: { id: flightId }, include: { reports: reportsWithFamily } })
  const column = flight?.direction === 'ARRIVAL' ? 'arrivalFlightId' : 'departureFlightId'
  const guests = family.guests.filter((g) => g[column] === flightId)
  if (!flight || !guests.length) return { error: 'That flight is no longer on your RSVP.' }
  if (flight.adminDepartTime || flight.adminArriveTime) {
    revalidatePath('/itinerary')
    revalidatePath('/rsvp')
    return { error: "The hosts have already confirmed this flight's times." }
  }

  const { departTime, arriveTime } = input
  if (!isValidTime(departTime) || !isValidTime(arriveTime)) return { error: 'Enter both times.' }
  const departDate = departDateOf(flight)
  const arriveDate = input.arriveDate && input.arriveDate !== departDate ? input.arriveDate : null
  if (arriveDate && (!isValidDate(arriveDate) || ![addDays(departDate, -1), addDays(departDate, 1)].includes(arriveDate))) {
    return { error: 'The arrival date must be within a day of the departure.' }
  }

  const times = { departTime, arriveDate, arriveTime }
  const guestIds = guests.map((g) => g.id)
  const others = resolveFlightTimes(flight, flight.reports.map(toReportRecord).filter((r) => !guestIds.includes(r.guestId)))
  const verb = others.source !== 'NONE' && sameFlightTimes(flight, others, times) ? 'confirmed' : 'reported'
  await db.$transaction(
    guestIds.map((guestId) =>
      db.flightReport.upsert({
        where: { flightId_guestId: { flightId, guestId } },
        create: { flightId, guestId, ...times },
        update: times,
      })
    )
  )
  await logAuditEvent({
    familyId: family.id,
    actorType: 'GUEST',
    actorName: family.name,
    eventType: 'FLIGHT_UPDATED',
    description: `${guests.map((g) => g.name).join(', ')} ${verb} times for ${flightLabel(flight)}: departs ${departTime}, arrives ${arriveDate ? `${arriveDate} ` : ''}${arriveTime}.`,
    details: { flightId, guestIds, ...times },
  })
  revalidatePath('/itinerary')
  revalidatePath('/rsvp')
  revalidatePath('/admin')
  return {}
}

/**
 * Copies one guest's flights (not their hotel) to another guest of the family, from the itinerary.
 * An admin impersonating the family can do it too, as on the RSVP form.
 */
export async function copyGuestFlights(sourceGuestId: string, targetGuestId: string): Promise<Result> {
  const family = await getOptionalAuthenticatedFamily()
  if (!family) return { error: 'Please log in again.' }

  const source = family.guests.find((g) => g.id === sourceGuestId)
  const target = family.guests.find((g) => g.id === targetGuestId)
  if (!source || !target || source === target) return { error: 'That guest is no longer on your RSVP.' }
  if (!hasNoFlights(target)) return { error: `${target.name} already has a flight. Change it on your RSVP.` }
  if (!hasBothFlights(source)) return { error: `${source.name} hasn't added both flights yet.` }
  const flights = flightFields(source)

  const flightsToLookUp = await db.$transaction(async (tx) => {
    await tx.guest.update({ where: { id: target.id }, data: flights })
    return linkGuestFlights(tx, target.id, flights)
  })
  lookUpFlightsAfterResponse(flightsToLookUp)

  const change = `${target.name} (arrival: ${flights.arrivalFlightNumber} (${flights.arrivalDate}), departure: ${flights.departureFlightNumber} (${flights.departureDate}), copied from ${source.name})`
  await logAuditEvent({
    familyId: family.id,
    actorType: family.adminRole === 'FULL' ? 'ADMIN' : 'GUEST',
    actorName: family.name,
    eventType: 'RSVP_UPDATED',
    description: `${family.name}: ${change}`,
    details: JSON.stringify({ changes: [change], updatedAt: new Date().toISOString() }),
  })
  revalidatePath('/itinerary')
  revalidatePath('/rsvp')
  revalidatePath('/admin')
  return {}
}

/** The family's flights for the RSVP form, which polls this while a lookup is running */
export async function getRsvpFlights(): Promise<RsvpFlight[]> {
  const family = await getOptionalAuthenticatedFamily()
  if (!family) return []
  const guestIds = family.guests.map((g) => g.id)
  return (await loadFamilyFlights(guestIds)).map((f) => rsvpFlight(f, guestIds))
}
