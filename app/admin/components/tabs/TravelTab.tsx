'use client'

import { useMemo, type ReactNode } from 'react'
import type { FlightBoard, FlightOnBoard } from '@/lib/flightData'
import { CABO_TZ, utcToLocal } from '@/lib/flightLookup'
import { attentionReasons, caboTime, conflictingReports, timeGroups, type Attention } from '@/lib/flights'
import { formatDate, formatTime, formatTimeRange } from '@/lib/itinerary'
import { AuditEventItem, FlatGuest } from '../../types'
import FlightCard, { shortDate } from '../travel/FlightCard'

interface TravelTabProps {
  guests: FlatGuest[]
  flights: FlightBoard
  airlineChanges: AuditEventItem[] // From "Refresh from airline data"
  onOpenEditGuest: (guest: FlatGuest) => void
}

const ATTENTION: Record<Attention, string> = {
  CONFLICT: 'A family reported different times',
  NOT_FOUND: 'Not found in the airline data. Airlines sometimes renumber flights. Ask the guests to check their booking.',
  ERROR: 'The airline lookup failed',
  MISMATCH: 'FlightAware disagrees with OAG',
  PENDING: 'Not looked up yet',
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const card = 'bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-4 sm:p-6 space-y-4'

export default function TravelTab({ guests, flights, airlineChanges, onOpenEditGuest }: TravelTabProps) {
  const guestsById = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests])
  const attending = guests.filter((g) => g.isAttendingWedding === true)

  const hotelGroups: Record<string, FlatGuest[]> = {}
  attending.forEach((g) => {
    const hotel = g.hotelName ? g.hotelName.trim() : 'Not Specified Yet'
    if (!hotelGroups[hotel]) hotelGroups[hotel] = []
    hotelGroups[hotel].push(g)
  })

  const needsAttention = [...flights.arrivals, ...flights.departures]
    .map((flight) => ({ flight, reasons: attentionReasons(flight, flight.times) }))
    .filter((a) => a.reasons.length)
    .sort((a, b) => caboTime(a.flight).date.localeCompare(caboTime(b.flight).date))
  const recentChanges = airlineChanges.slice(0, 5)

  // Keyed on adminUpdatedAt so a card's edit form starts over once its admin times change
  const flightCard = (flight: FlightOnBoard, extra?: { showDay: true; children: ReactNode }) => (
    <FlightCard
      key={`${flight.id}:${flight.adminUpdatedAt}`}
      flight={flight}
      guestsById={guestsById}
      onOpenEditGuest={onOpenEditGuest}
      {...extra}
    />
  )

  const schedule = (title: string, caption: string, list: FlightOnBoard[]) => (
    <div className={card}>
      <div className="border-b border-zinc-100 pb-3">
        <h3 className="text-lg font-sans text-black">{title}</h3>
        <p className="text-xs font-karla text-zinc-500">
          {caption} · {plural(list.reduce((n, f) => n + f.guests.length, 0), 'guest')} on {plural(list.length, 'flight')}
        </p>
      </div>
      {list.length === 0 && <p className="text-xs font-karla text-zinc-400 py-4 text-center">No flights entered yet.</p>}
      {timeGroups(list).map((day) => (
        <section key={day.date} className="space-y-3">
          <h4 className="text-sm font-semibold font-sans text-black">
            {formatDate(day.date)}{' '}
            <span className="font-normal text-zinc-500">· {plural(day.groups.reduce((n, g) => n + g.headcount, 0), 'guest')}</span>
          </h4>
          {day.groups.map((g) => (
            <div key={g.start ?? 'unknown'} className="rounded-xl bg-zinc-50/70 border border-zinc-200/80 p-2 sm:p-3 space-y-2">
              <div className="flex justify-between items-baseline px-1">
                <span className="text-xs font-sans uppercase tracking-wider text-zinc-700">
                  {g.start && g.end ? formatTimeRange(g.start, g.end === g.start ? null : g.end) : 'Time unknown'}
                </span>
                <span className="text-xs font-bold font-sans text-sky-900 bg-sky-100 px-2 py-0.5 rounded-full">
                  {plural(g.headcount, 'guest')}
                </span>
              </div>
              {g.flights.map((f) => flightCard(f))}
            </div>
          ))}
        </section>
      ))}
    </div>
  )

  return (
    <div className="space-y-6">
      {(needsAttention.length > 0 || flights.unusable.length > 0 || recentChanges.length > 0) && (
        <div className={`${card} border-amber-300/80`}>
          <div className="border-b border-zinc-100 pb-3">
            <h3 className="text-lg font-sans text-black">Needs attention</h3>
            <p className="text-xs font-karla text-zinc-500">
              Flights without trustworthy times, and flight entries that can&rsquo;t be looked up
            </p>
          </div>

          {needsAttention.map(({ flight, reasons }) =>
            flightCard(flight, {
              showDay: true,
              children: (
                <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-2 space-y-1">
                  {reasons.map((r) => (
                    <li key={r}>{ATTENTION[r]}</li>
                  ))}
                  {flight.apiNote && <li className="text-amber-800/80">{flight.apiNote}</li>}
                  {reasons.includes('CONFLICT') &&
                    conflictingReports(flight, flight.reports, flight.times).map((r) => (
                      <li key={r.familyId}>
                        {flight.guests.find((g) => g.id === r.guestId)?.familyName ?? 'A family'} reported {formatTime(r.departTime)} →{' '}
                        {formatTime(r.arriveTime)}
                        {r.arriveDate ? ` (${shortDate(r.arriveDate)})` : ''}
                      </li>
                    ))}
                </ul>
              ),
            })
          )}

          {flights.unusable.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-sm font-semibold font-sans text-black">Entries without both a flight number and a date</h4>
              {flights.unusable.map((e) => {
                const guest = guestsById.get(e.guest.id)
                return (
                  <div key={`${e.guest.id}-${e.direction}`} className="flex justify-between items-center gap-2 text-xs font-karla text-zinc-700 py-0.5">
                    <span>
                      {e.guest.name} <span className="text-zinc-400">({e.guest.familyName})</span>:{' '}
                      {e.direction === 'ARRIVAL' ? 'arrival' : 'departure'} &ldquo;{e.flightNumber ?? ''}&rdquo; on &ldquo;{e.date ?? ''}&rdquo;
                    </span>
                    {guest && (
                      <button
                        type="button"
                        onClick={() => onOpenEditGuest(guest)}
                        className="text-[10px] text-zinc-400 hover:text-black cursor-pointer transition-colors"
                      >
                        edit
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {recentChanges.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-sm font-semibold font-sans text-black">Recent airline changes</h4>
              {recentChanges.map((e) => (
                <p key={e.id} className="text-xs font-karla text-zinc-700">
                  <span className="text-zinc-400">{shortDate(utcToLocal(new Date(e.createdAt).toISOString(), CABO_TZ).date)}:</span> {e.description}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {schedule('Arrivals', 'Grouped by landing time in Cabo', flights.arrivals)}
        {schedule('Departures', 'Grouped by takeoff time in Cabo', flights.departures)}
      </div>

      {/* Hotel Accommodations */}
      <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-6 space-y-4">
        <div className="border-b border-zinc-100 pb-3">
          <h3 className="text-lg font-sans text-black">Hotel Accommodations</h3>
          <p className="text-xs font-karla text-zinc-500">
            Where attending guests are staying during the wedding weekend
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Object.entries(hotelGroups).map(([hotel, list]) => (
            <div
              key={hotel}
              className={`p-4 rounded-xl border ${
                hotel === 'Not Specified Yet'
                  ? 'bg-zinc-50 border-zinc-200'
                  : 'bg-sky-50/40 border-sky-200/60'
              }`}
            >
              <div className="flex justify-between items-baseline mb-2">
                <h4 className="font-semibold text-sm text-black truncate">{hotel}</h4>
                <span className="text-xs font-bold font-sans text-sky-900 bg-sky-100 px-2 py-0.5 rounded-full ml-2">
                  {list.length}
                </span>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto pr-1 text-xs font-karla text-zinc-600">
                {list.map((g) => (
                  <div key={g.id} className="flex justify-between items-center py-0.5">
                    <span className="truncate">{g.name}</span>
                    <button
                      type="button"
                      onClick={() => onOpenEditGuest(g)}
                      className="text-[10px] text-zinc-400 hover:text-black cursor-pointer ml-1 transition-colors"
                    >
                      edit
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

    </div>
  )
}
