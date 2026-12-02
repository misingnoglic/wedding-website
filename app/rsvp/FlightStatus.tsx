'use client'

import { useEffect, useState } from 'react'
import { getRsvpFlights } from '@/app/actions/flights'
import FlightPanel from '@/app/itinerary/FlightPanel'
import { flightSummary, type RsvpFlight } from '@/lib/flightEvents'
import { isCompleteFlightNumber, normalizeFlightNumber } from '@/lib/guestFields'

const POLL_MS = 2_000
const GIVE_UP_MS = 20_000
const hint = 'font-karla text-sm text-amber-800'

/**
 * The family's flights: from the page (which saves refresh), and polled while an airline lookup is
 * running. `waiting` holds the flights still being looked up (incomplete numbers never are); after
 * GIVE_UP_MS a flight drops out of it, since the lookup failed or never ran.
 */
export function useFlightLookups(fromPage: RsvpFlight[]) {
  const [flights, setFlights] = useState(fromPage)
  const [seen, setSeen] = useState(fromPage)
  const [gaveUp, setGaveUp] = useState<string[]>([])
  if (fromPage !== seen) {
    setSeen(fromPage)
    setFlights(fromPage)
  }

  const waiting = flights.filter((f) => f.apiStatus === 'PENDING' && isCompleteFlightNumber(f.flightNumber) && !gaveUp.includes(f.flightId)).map((f) => f.flightId)
  const key = waiting.join(' ')
  useEffect(() => {
    if (!key) return
    const started = Date.now()
    let cancelled = false
    const id = setInterval(async () => {
      if (Date.now() - started >= GIVE_UP_MS) return setGaveUp((ids) => [...ids, ...key.split(' ')])
      try {
        const latest = await getRsvpFlights()
        if (!cancelled) setFlights(latest)
      } catch {
        // The next poll tries again
      }
    }, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [key])

  return { flights, waiting }
}

/** Under a guest's flight fields: the flight they entered, once it's saved and looked up */
export default function FlightStatus({
  number,
  date,
  flight,
  waiting,
  saving,
}: {
  number: string
  date: string
  flight: RsvpFlight | undefined
  waiting: string[]
  saving: boolean
}) {
  const flightNumber = normalizeFlightNumber(number)
  if (!flightNumber) return null
  if (!isCompleteFlightNumber(flightNumber)) {
    return <p className={hint}>That doesn&apos;t look like a flight number. It should look like AS 1326.</p>
  }
  if (!date) return <p className={hint}>Add the date too so we can find your flight.</p>

  const current = flight?.flightNumber === flightNumber && flight.date === date ? flight : null
  const hasTimes = !!(current?.departTime || current?.arriveTime)
  if (!hasTimes && (current ? waiting.includes(current.flightId) : saving)) {
    return (
      <p className="flex items-center gap-2 font-karla text-sm text-zinc-500">
        <span className="w-3.5 h-3.5 rounded-full border-2 border-zinc-200 border-t-sage animate-spin" />
        Looking up your flight…
      </p>
    )
  }
  if (!current) return null
  if (!hasTimes && !current.notFound) {
    return (
      <p className="font-karla text-sm text-zinc-500">
        Your flight is saved, but we couldn&apos;t check the times just now. We&apos;ll look again later.
      </p>
    )
  }
  return (
    <div className="font-karla text-sm">
      {hasTimes && <p className="text-black">{flightSummary(current)}</p>}
      <FlightPanel flight={current} rsvp />
    </div>
  )
}
