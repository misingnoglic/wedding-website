'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { reportFlightTimes, type ReportTimesInput } from '@/app/actions/flights'
import type { FlightEventInfo } from '@/lib/flightEvents'
import { formatDate, isValidDate, isValidTime } from '@/lib/itinerary'

const button =
    'px-3 py-1.5 rounded-sm text-xs font-sans uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
const primary = `${button} bg-black text-white hover:bg-sage`
const secondary = `${button} bg-zinc-100 text-zinc-700 hover:bg-zinc-200`
const input = 'w-full px-2 py-1.5 bg-white border border-zinc-200 rounded-sm text-sm text-black outline-none focus:border-sage'
const label = 'block text-[11px] font-sans uppercase tracking-wider text-zinc-500 mb-1'

/** "2026-12-09" -> "Wed, Dec 9" */
const shortDay = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

/**
 * A flight's status, questions and note, on the itinerary or (rsvp) under the RSVP form's flight
 * fields. readOnly: an admin previewing the family's itinerary
 */
export default function FlightPanel({ flight, readOnly = false, rsvp = false }: { flight: FlightEventInfo; readOnly?: boolean; rsvp?: boolean }) {
    const [editing, setEditing] = useState(false)
    const [error, setError] = useState<string>()
    const [pending, startTransition] = useTransition()

    const save = (times: ReportTimesInput) => {
        setError(undefined)
        startTransition(async () => {
            const result = await reportFlightTimes(flight.flightId, times)
            if (result.error) setError(result.error)
            else setEditing(false)
        })
    }

    const { status, main } = flight
    if (!main && status === 'ADMIN') return null
    const change = (
        <button type="button" disabled={readOnly} onClick={() => setEditing(!editing)} className="underline underline-offset-4 hover:text-sage cursor-pointer disabled:cursor-not-allowed">
            Change
        </button>
    )

    return (
        <div className="mt-2 space-y-2 font-karla text-sm text-zinc-600">
            {main && flight.notFound && (rsvp ? (
                <p className="text-amber-800">
                    We couldn&apos;t find {flight.flightNumber} on {shortDay(flight.date)}. Airlines sometimes change flight numbers, so
                    double-check your booking. If it&apos;s right, add your times.
                </p>
            ) : (
                <p className="text-amber-800">
                    We couldn&apos;t find {flight.flightNumber} on {formatDate(flight.date)}. Airlines sometimes change flight numbers, so please
                    check your booking and{' '}
                    <Link href="/rsvp" className="underline underline-offset-4 hover:text-sage">
                        update it on your RSVP
                    </Link>
                    .
                </p>
            ))}
            {main && status === 'ADMIN' && <p className="text-sage font-sans text-xs uppercase tracking-wider">✓ Confirmed</p>}
            {main && (status === 'CONFIRMED' || status === 'YOURS') && (
                <p>
                    <span className="text-sage">{status === 'CONFIRMED' ? '✓ You confirmed these times' : 'Your times'}</span> · {change}
                </p>
            )}
            {main && status === 'ASK' && !editing && (
                <div className="flex flex-wrap items-center gap-2">
                    {flight.confirmations > 0 && (
                        <span className="w-full text-xs text-sage">
                            ✓ {flight.confirmations} {flight.confirmations === 1 ? 'family' : 'families'} on this flight confirmed these times
                        </span>
                    )}
                    <span className="text-black">Are these your times?</span>
                    <button type="button" disabled={readOnly || pending} onClick={() => save(shownTimes(flight))} className={primary}>
                        {pending ? 'Saving…' : 'Yes'}
                    </button>
                    <button type="button" disabled={readOnly} onClick={() => setEditing(true)} className={secondary}>
                        Mine are different
                    </button>
                </div>
            )}
            {main && status === 'ADD' && !editing && (
                <button type="button" disabled={readOnly} onClick={() => setEditing(true)} className={secondary}>
                    Add your times
                </button>
            )}
            {editing && status !== 'ADMIN' && <TimesForm flight={flight} pending={pending} onSave={save} onCancel={() => setEditing(false)} />}
            {error && <p className="text-red-600 text-xs">{error}</p>}
            {!rsvp && status !== 'ADMIN' && (
                <p className="text-xs text-zinc-400 border-l-2 border-zinc-200 pl-2">
                    Times come from airline data and other guests. Please check them against your booking.
                </p>
            )}
        </div>
    )
}

const shownTimes = (f: FlightEventInfo): ReportTimesInput => ({
    departTime: f.departTime ?? '',
    arriveTime: f.arriveTime ?? '',
    arriveDate: f.arriveDate ?? '',
})

function TimesForm({
    flight,
    pending,
    onSave,
    onCancel,
}: {
    flight: FlightEventInfo
    pending: boolean
    onSave: (times: ReportTimesInput) => void
    onCancel: () => void
}) {
    const [times, setTimes] = useState(shownTimes(flight))
    const [otherDay, setOtherDay] = useState(!!times.arriveDate && times.arriveDate !== flight.departDate)
    const [invalid, setInvalid] = useState<string>()

    // Not a <form>: on the RSVP page this sits inside the RSVP form
    const submit = () => {
        const arriveDate = otherDay ? times.arriveDate : ''
        if (!isValidTime(times.departTime) || !isValidTime(times.arriveTime)) return setInvalid('Enter both times.')
        if (otherDay && !isValidDate(arriveDate)) return setInvalid('Enter the arrival date.')
        setInvalid(undefined)
        onSave({ ...times, arriveDate })
    }

    return (
        <div
            onChange={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
                e.preventDefault()
                submit()
            }}
            className="p-3 rounded-sm bg-zinc-50 border border-zinc-100 space-y-3"
        >
            <p className="text-xs text-zinc-500">Local times, as on your booking.</p>
            <div className="grid grid-cols-2 gap-3">
                <label>
                    <span className={label}>Departs {flight.from}</span>
                    <input type="time" value={times.departTime} onChange={(e) => setTimes({ ...times, departTime: e.target.value })} className={input} />
                </label>
                <label>
                    <span className={label}>Lands {flight.to}</span>
                    <input type="time" value={times.arriveTime} onChange={(e) => setTimes({ ...times, arriveTime: e.target.value })} className={input} />
                </label>
            </div>
            <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={otherDay} onChange={(e) => setOtherDay(e.target.checked)} className="accent-sage" />
                Lands on a different day than it takes off
            </label>
            {otherDay && (
                <label className="block max-w-48">
                    <span className={label}>Arrival date</span>
                    <input type="date" value={times.arriveDate} onChange={(e) => setTimes({ ...times, arriveDate: e.target.value })} className={input} />
                </label>
            )}
            {invalid && <p className="text-red-600 text-xs">{invalid}</p>}
            <div className="flex gap-2">
                <button type="button" disabled={pending} onClick={submit} className={primary}>
                    {pending ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={onCancel} className={secondary}>
                    Cancel
                </button>
            </div>
        </div>
    )
}
