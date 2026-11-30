// Daily re-check of flights in the next few days (vercel.json schedules it). Vercel Cron sends
// `Authorization: Bearer $CRON_SECRET`. Changes to the airline's times or status become audit events.
import { db } from '@/lib/db'
import { hasGuests, refreshFlightAndRecord } from '@/lib/flightData'
import { addDays, CABO_TZ, utcToLocal } from '@/lib/flightLookup'
import { flightLabel } from '@/lib/flights'

// Each refresh waits on FlightAware's rate limit (about 10 seconds), so give it Vercel Hobby's maximum
export const maxDuration = 300
// Leave time to answer rather than be cut off mid-flight
const STOP_STARTING_AFTER_MS = (maxDuration - 40) * 1000
const DAYS_AHEAD = 3

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  const started = Date.now()
  const today = utcToLocal(new Date().toISOString(), CABO_TZ).date
  const flights = await db.flight.findMany({
    where: { date: { gte: today, lte: addDays(today, DAYS_AHEAD) }, ...hasGuests },
    select: { id: true, flightNumber: true, direction: true, date: true },
    orderBy: [{ date: 'asc' }, { flightNumber: 'asc' }],
  })

  const changed: string[] = []
  const failed: string[] = []
  let checked = 0
  for (const f of flights) {
    if (Date.now() - started > STOP_STARTING_AFTER_MS) break
    try {
      const { changes } = await refreshFlightAndRecord(f.id, { actorType: 'SYSTEM', actorName: 'Daily flight check' })
      if (changes) changed.push(`${flightLabel(f)}: ${changes}`)
    } catch (e) {
      console.error(`Flight refresh failed for ${f.id}:`, e)
      failed.push(flightLabel(f))
    }
    checked++
  }

  return Response.json({ from: today, to: addDays(today, DAYS_AHEAD), flights: flights.length, checked, changed, failed })
}
