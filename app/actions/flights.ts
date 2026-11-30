'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getAuthenticatedAdmin } from '@/lib/auth'
import { logAuditEvent } from '@/lib/audit'
import { refreshFlightAndRecord } from '@/lib/flightData'
import { CABO_AIRPORT } from '@/lib/flightLookup'
import { flightLabel } from '@/lib/flights'
import { isValidDate, isValidTime } from '@/lib/itinerary'

type Result = { error?: string; message?: string }

export interface AdminTimesInput {
  departTime: string
  arriveTime: string
  arriveDate: string
  airport: string // The non-Cabo end, when the flight has no route yet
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
  const route = !airport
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
  revalidatePath('/admin')
  return {}
}

/** Looks the flight up again in OAG and FlightAware. FlightAware is rate limited, so this takes ~10 seconds */
export async function refreshFlightFromAirline(flightId: string): Promise<Result> {
  const admin = await getAuthenticatedAdmin()

  try {
    const { changes } = await refreshFlightAndRecord(flightId, { actorType: 'ADMIN', actorName: `${admin.name} (Admin)` })
    revalidatePath('/admin')
    return { message: changes ? `Changed: ${changes}` : 'No change' }
  } catch (error) {
    console.error('Flight refresh error:', error)
    return { error: 'Failed to refresh the flight.' }
  }
}
