'use client'

import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
    caboInstant,
    formatDate,
    formatTime,
    parseDescription,
    parseDressCode,
    parseInlineLinks,
    VisibleEvent,
    VisibleItem,
} from '@/lib/itinerary'
import FlightPanel from './FlightPanel'

type Item = VisibleItem & { note?: string }
type Event = VisibleEvent & { note?: string; children: Item[] }

interface Props {
    events: Event[]
    /** The logged-in family's guests, for name labels; empty for logged-out and admin views */
    people: { id: string; name: string }[]
    /** Pretend it's this moment (ms), to preview the "now" marker */
    nowOverride?: number | null
    /** An admin previewing a family: flight questions are shown but can't be answered */
    readOnly?: boolean
}

interface Row {
    key: string
    kind: 'event' | 'step'
    item: Item
    start: number
    end: number
    dressCode?: string | null
    flight?: VisibleEvent['flight']
}

const TICK_MS = 30_000
const HOUR = 3_600_000

// A clock that ticks every 30 seconds; null while server rendering
const subscribeClock = (onTick: () => void) => {
    const id = setInterval(onTick, TICK_MS)
    return () => clearInterval(id)
}
const readClock = () => Math.floor(Date.now() / TICK_MS) * TICK_MS

const joinNames = (names: string[]) =>
    names.length <= 2 ? names.join(' & ') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`

const caboClock = (ms: number) =>
    new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Mazatlan', hour: 'numeric', minute: '2-digit' })

/** Start and end instants for an item on a given day; ends and steps before the event's start roll past midnight when far earlier */
function instants(date: string, item: Item, eventStart: number) {
    let start = caboInstant(date, item.startTime)
    if (start < eventStart - 12 * HOUR) start += 24 * HOUR
    let end = item.endTime ? caboInstant(date, item.endTime) : start
    if (end < start) end += 24 * HOUR
    return { start, end }
}

export default function ItineraryTimeline({ events, people, nowOverride, readOnly = false }: Props) {
    const [person, setPerson] = useState<string | null>(null)
    const clock = useSyncExternalStore(subscribeClock, readClock, () => null)
    const now = nowOverride ?? clock
    const names = new Map(people.map((p) => [p.id, p.name]))

    // Only offer per-person schedules when the family's schedules differ
    const differs = events.some((e) => e.guestIds || e.children.some((c) => c.guestIds))
    const forPerson = (item: Item) => !person || !item.guestIds || item.guestIds.includes(person)
    // Name tags are redundant once one person's schedule is picked
    const tag = (ids: string[] | null) => (!person && ids ? joinNames(ids.map((id) => names.get(id) || 'Guest')) : null)

    // Flatten into one ordered list of rows per day
    const days: { date: string; rows: Row[] }[] = []
    for (const event of events.filter(forPerson)) {
        const eventStart = caboInstant(event.date, event.startTime)
        const steps = event.children.filter(forPerson).map((c) => ({ item: c, ...instants(event.date, c, eventStart) }))
        const own = instants(event.date, event, eventStart)
        const rows: Row[] = [
            {
                key: event.id,
                kind: 'event',
                item: event,
                start: own.start,
                // An event is over once it and all its steps are
                end: Math.max(own.end, ...steps.map((s) => s.end)),
                dressCode: event.dressCode,
                flight: event.flight,
            },
            ...steps.map((s) => ({ key: s.item.id, kind: 'step' as const, item: s.item, start: s.start, end: s.end })),
        ]
        const day = days[days.length - 1]
        if (day?.date === event.date) day.rows.push(...rows)
        else days.push({ date: event.date, rows })
    }

    // The live marker goes before the first row that hasn't started, but only around the wedding week
    const allRows = days.flatMap((d) => d.rows)
    let markerBefore: string | null = null
    let markerAtEnd = false
    if (now !== null && allRows.length) {
        const first = Math.min(...allRows.map((r) => r.start))
        const last = Math.max(...allRows.map((r) => r.end))
        if (now >= first - 12 * HOUR && now <= last + 2 * HOUR) {
            const next = allRows.find((r) => r.start > now)
            if (next) markerBefore = next.key
            else markerAtEnd = true
        }
    }

    // Bring the marker into view once, when it first appears
    const markerRef = useRef<HTMLLIElement>(null)
    const scrolled = useRef(false)
    const hasMarker = markerBefore !== null || markerAtEnd
    useEffect(() => {
        if (!hasMarker || scrolled.current || !markerRef.current) return
        scrolled.current = true
        markerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, [hasMarker])

    if (!events.length) {
        return <p className="font-karla text-zinc-500">The schedule is coming soon.</p>
    }

    const marker = now !== null && (
        <li ref={markerRef} className="relative grid grid-cols-[4.5rem_2rem_1fr] md:grid-cols-[6rem_2.5rem_1fr] items-center py-2 scroll-mt-24">
            <span className="text-right text-xs font-sans font-semibold uppercase tracking-wider text-sage">
                Now
                <span className="block font-normal normal-case tracking-normal">{caboClock(now)}</span>
            </span>
            <span className="relative flex justify-center">
                <span className="absolute w-4 h-4 rounded-full bg-sage/40 animate-ping" />
                <span className="relative w-3 h-3 rounded-full bg-sage ring-4 ring-white" />
            </span>
            <span className="h-px bg-sage/60" />
        </li>
    )

    return (
        <div className="w-full max-w-2xl text-left">
            {differs && people.length > 1 && (
                <div className="mb-10 flex flex-col items-center gap-2">
                    <span className="text-xs font-sans uppercase tracking-widest text-zinc-500">Whose schedule</span>
                    <div className="inline-flex flex-wrap justify-center gap-1 p-1 bg-zinc-100 rounded-sm">
                        {[{ id: null, name: 'Everyone' }, ...people].map((p) => (
                            <button
                                key={p.id ?? 'all'}
                                type="button"
                                onClick={() => setPerson(p.id)}
                                className={`px-4 py-1.5 rounded-sm text-sm font-sans transition-colors cursor-pointer ${
                                    person === p.id ? 'bg-white text-black shadow-sm' : 'text-zinc-500 hover:text-black'
                                }`}
                            >
                                {p.name}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {days.map((day, dayIndex) => (
                <section key={day.date} className="mb-14 last:mb-0">
                    <h2 className="text-center font-script text-3xl md:text-5xl mb-6">{formatDate(day.date)}</h2>
                    <ol className="relative">
                        {/* The rail */}
                        <span
                            aria-hidden
                            className="absolute top-3 bottom-3 left-[calc(4.5rem+1rem)] md:left-[calc(6rem+1.25rem)] w-px -translate-x-1/2 bg-zinc-200"
                        />
                        {day.rows.map((row, rowIndex) => {
                            const past = now !== null && row.end < now && !(row.kind === 'event' && row.start > now)
                            const isEvent = row.kind === 'event'
                            return (
                                <Fragment key={row.key}>
                                    {markerBefore === row.key && marker}
                                    <li
                                        className={`relative grid grid-cols-[4.5rem_2rem_1fr] md:grid-cols-[6rem_2.5rem_1fr] transition-opacity ${
                                            isEvent ? (rowIndex === 0 ? 'pb-2' : 'pt-6 pb-2') : 'py-2'
                                        } ${past ? 'opacity-45' : ''}`}
                                    >
                                        <span
                                            className={`text-right font-sans ${
                                                isEvent ? 'text-sm text-sage pt-1' : 'text-xs text-zinc-500 pt-1'
                                            }`}
                                        >
                                            {row.flight ? (
                                                row.flight.time && (
                                                    <>
                                                        {formatTime(row.flight.time)}
                                                        {row.flight.zone && <span className="block text-[11px] text-zinc-400">{row.flight.zone}</span>}
                                                    </>
                                                )
                                            ) : (
                                                <>
                                                    {formatTime(row.item.startTime)}
                                                    {row.item.endTime && (
                                                        <span className="block text-[11px] text-zinc-400">to {formatTime(row.item.endTime)}</span>
                                                    )}
                                                </>
                                            )}
                                        </span>
                                        <span className="flex justify-center pt-1.5">
                                            <span
                                                className={`relative rounded-full ring-4 ring-white ${
                                                    isEvent ? 'w-3 h-3' : 'w-2 h-2 mt-0.5'
                                                } ${past ? 'bg-zinc-300' : isEvent ? 'bg-sage' : 'bg-zinc-400'}`}
                                            />
                                        </span>
                                        <div className="min-w-0 pb-1">
                                            <h3 className={isEvent ? 'text-xl md:text-2xl font-sans text-black' : 'font-sans text-black'}>
                                                {row.item.title}
                                            </h3>
                                            <PersonTag text={tag(row.item.guestIds)} />
                                            <Details item={row.item} small={!isEvent} />
                                            <DressCode text={row.dressCode} />
                                            {row.flight && <FlightPanel flight={row.flight} readOnly={readOnly} />}
                                        </div>
                                    </li>
                                </Fragment>
                            )
                        })}
                        {markerAtEnd && dayIndex === days.length - 1 && marker}
                    </ol>
                </section>
            ))}
        </div>
    )
}

function PersonTag({ text }: { text: string | null }) {
    if (!text) return null
    return (
        <span className="mt-1 inline-block px-2 py-0.5 rounded-full bg-sage/15 text-sage text-xs font-sans tracking-wide">
            {text}
        </span>
    )
}

function Details({ item, small }: { item: Item; small?: boolean }) {
    const blocks = parseDescription(item.description)
    return (
        <div className={`font-karla text-zinc-600 space-y-2 mt-1 ${small ? 'text-sm' : ''}`}>
            {blocks.map((b, i) =>
                b.type === 'p' ? (
                    <p key={i}>
                        <Inline text={b.text} />
                    </p>
                ) : b.type === 'label' ? (
                    <p key={i} className="pt-2 text-[11px] font-sans uppercase tracking-widest text-zinc-500">
                        {b.text}
                    </p>
                ) : b.type === 'read' ? (
                    // Big enough to read from a phone at the ceremony
                    <p
                        key={i}
                        dir={b.hebrew ? 'rtl' : 'ltr'}
                        lang={b.hebrew ? 'he' : undefined}
                        className={`text-black leading-relaxed ${
                            b.hebrew ? 'text-3xl md:text-4xl text-right font-serif leading-[1.7]' : 'text-xl md:text-2xl font-karla'
                        }`}
                    >
                        {b.text}
                    </p>
                ) : (
                    <ul key={i} className="list-disc pl-5 space-y-0.5">
                        {b.items.map((li, j) => (
                            <li key={j}>
                                <Inline text={li} />
                            </li>
                        ))}
                    </ul>
                ),
            )}
            {(item.location || item.locationUrl) &&
                (item.locationUrl ? (
                    <a
                        href={item.locationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs font-sans tracking-wide uppercase text-black hover:text-sage underline underline-offset-4 transition-colors"
                    >
                        {item.location || 'Open map'}
                    </a>
                ) : (
                    <p className="text-xs font-sans tracking-wide uppercase text-black">{item.location}</p>
                ))}
            {item.realStartTime && item.note && (
                <p className="text-xs text-amber-700">Real time: {formatTime(item.realStartTime)}</p>
            )}
            {item.note && <p className="text-xs font-sans text-zinc-400 border-l-2 border-zinc-200 pl-2">{item.note}</p>}
        </div>
    )
}

function Inline({ text }: { text: string }) {
    return (
        <>
            {parseInlineLinks(text).map((part, i) =>
                part.type === 'text' ? (
                    <Fragment key={i}>{part.text}</Fragment>
                ) : (
                    <a
                        key={i}
                        href={part.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-black underline underline-offset-4 hover:text-sage transition-colors"
                    >
                        {part.text}
                    </a>
                ),
            )}
        </>
    )
}

function DressCode({ text }: { text?: string | null }) {
    const code = parseDressCode(text ?? null)
    if (!code) return null
    return (
        <div className="mt-3 p-3 rounded-sm bg-zinc-50 border border-zinc-100 font-karla text-sm text-zinc-600 space-y-1">
            <p>
                <span className="text-xs font-sans uppercase tracking-wider text-zinc-500">Dress code</span>
                <span className="block font-sans text-black text-base">{code.name}</span>
            </p>
            {code.details.map((line, i) => (
                <p key={i}>{line}</p>
            ))}
        </div>
    )
}
