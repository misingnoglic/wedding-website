'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { clearFlightAdminTimes, refreshFlightFromAirline, saveFlightAdminTimes, type AdminTimesInput } from '@/app/actions/flights'
import type { FlightOnBoard } from '@/lib/flightData'
import { CABO_AIRPORT } from '@/lib/cabo'
import { caboTime, sourceLabel } from '@/lib/flights'
import { formatTime } from '@/lib/itinerary'
import { FlatGuest } from '../../types'

interface FlightCardProps {
  flight: FlightOnBoard
  guestsById: Map<string, FlatGuest>
  canEdit: boolean
  onOpenEditGuest: (guest: FlatGuest) => void
  showDay?: boolean
  children?: ReactNode
}

const input =
  'w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm outline-none focus:border-sage focus:ring-1 focus:ring-sage'
const label = 'block text-[11px] font-sans uppercase tracking-wider text-zinc-500 mb-1'
const smallButton =
  'px-2.5 py-1 rounded-lg text-[11px] font-sans uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50'

/** "2026-12-08" -> "Dec 8" */
export const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function badgeClass(flight: FlightOnBoard) {
  const { source } = flight.times
  if (source === 'ADMIN') return 'bg-indigo-100 text-indigo-800 border-indigo-200'
  if (source === 'NONE') return 'bg-red-100 text-red-800 border-red-200'
  if (source === 'AIRLINE' && flight.apiCrossCheck !== 'AGREES') return 'bg-zinc-100 text-zinc-700 border-zinc-200'
  return 'bg-emerald-100 text-emerald-800 border-emerald-200'
}

export default function FlightCard({ flight, guestsById, canEdit, onOpenEditGuest, showDay, children }: FlightCardProps) {
  const arrival = flight.direction === 'ARRIVAL'
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<AdminTimesInput>({
    departTime: flight.adminDepartTime ?? '',
    arriveTime: flight.adminArriveTime ?? '',
    arriveDate: flight.adminArriveDate ?? '',
    airport: (arrival ? flight.origin : flight.destination) ?? '',
  })
  const [pending, startTransition] = useTransition()
  const [running, setRunning] = useState<'save' | 'clear' | 'refresh'>()
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>()

  const run = (kind: typeof running, action: () => Promise<{ error?: string; message?: string }>) => {
    setRunning(kind)
    setFeedback(undefined)
    startTransition(async () => {
      setFeedback(await action())
    })
  }

  const { times } = flight
  const day = caboTime(flight).date
  const from = flight.origin ?? (arrival ? null : CABO_AIRPORT)
  const to = flight.destination ?? (arrival ? CABO_AIRPORT : null)
  const departDate = arrival ? flight.apiDepartDate : flight.date
  const arriveDate = arrival ? day : times.arriveDate
  const at = (time: string | null, airport: string | null, date: string | null) =>
    `${time ? formatTime(time) : '?'} ${airport ?? '?'}${date && date !== day ? ` (${shortDate(date)})` : ''}`
  const hasAdminTimes = !!(flight.adminDepartTime || flight.adminArriveTime)
  const routeFromAirline = flight.apiStatus === 'FOUND' || flight.apiStatus === 'MISMATCH'

  return (
    <div className="p-3 rounded-xl border bg-white border-zinc-200 space-y-2 font-karla">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-sm text-black font-sans">{flight.flightNumber}</span>
        {flight.operatingFlightNumber && (
          <span className="text-xs text-zinc-500">operated as {flight.operatingFlightNumber}</span>
        )}
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${badgeClass(flight)}`}>
          {sourceLabel(flight, times)}
        </span>
        {showDay && (
          <span className="text-xs text-zinc-500">
            {arrival ? 'Arriving' : 'Leaving'} {shortDate(day)}
          </span>
        )}
      </div>

      <p className="text-sm text-zinc-800">
        {times.departTime || times.arriveTime
          ? `${at(times.departTime, from, departDate)} → ${at(times.arriveTime, to, arriveDate)}`
          : `${from ?? '?'} → ${to ?? '?'} · times unknown`}
      </p>

      {children}

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-600">
        {flight.guests.map((g) => {
          const guest = guestsById.get(g.id)
          if (!canEdit) {
            return (
              <span key={g.id} className="text-left">
                {g.name} <span className="text-zinc-400">({g.familyName})</span>
              </span>
            )
          }
          return (
            <button
              key={g.id}
              type="button"
              disabled={!guest}
              onClick={() => guest && onOpenEditGuest(guest)}
              className="hover:text-black cursor-pointer text-left"
            >
              {g.name} <span className="text-zinc-400">({g.familyName})</span>
            </button>
          )
        })}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            className={`${smallButton} bg-zinc-100 text-zinc-700 hover:bg-zinc-200`}
          >
            Edit times
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => run('refresh', () => refreshFlightFromAirline(flight.id))}
            className={`${smallButton} bg-zinc-100 text-zinc-700 hover:bg-zinc-200`}
          >
            {pending && running === 'refresh' ? 'Checking airlines…' : 'Refresh from airline data'}
          </button>
          {hasAdminTimes && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run('clear', () => clearFlightAdminTimes(flight.id))}
              className={`${smallButton} text-red-600 hover:bg-red-50`}
            >
              {pending && running === 'clear' ? 'Clearing…' : 'Clear admin times'}
            </button>
          )}
        </div>
      )}

      {feedback && (feedback.error || feedback.message) && (
        <p className={`text-xs ${feedback.error ? 'text-red-600' : 'text-emerald-700'}`}>{feedback.error || feedback.message}</p>
      )}

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            run('save', () => saveFlightAdminTimes(flight.id, form))
          }}
          className="space-y-3 p-3 rounded-xl bg-zinc-50 border border-zinc-100"
        >
          <p className="text-xs text-zinc-500">
            Your times are shown to everyone on this flight. Leave one blank to keep the airline&rsquo;s.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label>
              <span className={label}>Departs ({from ?? 'origin'})</span>
              <input
                type="time"
                value={form.departTime}
                onChange={(e) => setForm({ ...form, departTime: e.target.value })}
                className={input}
              />
            </label>
            <label>
              <span className={label}>Arrives ({to ?? 'destination'})</span>
              <input
                type="time"
                value={form.arriveTime}
                onChange={(e) => setForm({ ...form, arriveTime: e.target.value })}
                className={input}
              />
            </label>
            <label>
              <span className={label}>Arrival date (optional)</span>
              <input
                type="date"
                value={form.arriveDate}
                onChange={(e) => setForm({ ...form, arriveDate: e.target.value })}
                className={input}
              />
            </label>
            {!routeFromAirline && (
              <label>
                <span className={label}>{arrival ? 'From' : 'To'} (airport)</span>
                <input
                  value={form.airport}
                  onChange={(e) => setForm({ ...form, airport: e.target.value })}
                  placeholder="LAX"
                  maxLength={3}
                  className={`${input} uppercase`}
                />
              </label>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={pending}
              className="px-4 py-2 bg-black text-white rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-sage transition-colors disabled:opacity-50 cursor-pointer"
            >
              {pending && running === 'save' ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-2 bg-zinc-100 rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-zinc-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
