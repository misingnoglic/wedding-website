// Links every guest to Flight rows from the flight numbers + dates they've entered, then optionally
// looks the flights up in the airline data (OAG, cross-checked with FlightAware). Safe to re-run.
//   npx tsx --env-file=.env scripts/backfill-flights.ts                    # dry run: shows what would be linked, writes nothing
//   npx tsx --env-file=.env scripts/backfill-flights.ts --apply            # links guests (no API calls)
//   npx tsx --env-file=.env scripts/backfill-flights.ts --apply --lookup   # ...and looks up flights never looked up
//   npx tsx --env-file=.env scripts/backfill-flights.ts --apply --lookup --all   # ...and re-checks every flight
// Uses DATABASE_URL like the app does. Flights the lookup can't find are usually typos in the
// guest's flight number or date.
import { db } from '../lib/db'
import { linkGuestFlights, refreshFlight } from '../lib/flightData'
import { flightTargets, type FlightTarget } from '../lib/flights'
import type { FlightDirection, LookupResult } from '../lib/flightLookup'

const APPLY = process.argv.includes('--apply')
const LOOKUP = process.argv.includes('--lookup')
const ALL = process.argv.includes('--all')

const keyOf = (t: FlightTarget, direction: FlightDirection) => `${direction} ${t.flightNumber} ${t.date}`
const LINKS = [
  ['ARRIVAL', 'arrivalFlightId'],
  ['DEPARTURE', 'departureFlightId'],
] as const

function describe(result: LookupResult) {
  const leg = result.leg
  const times = leg ? `${leg.origin} ${leg.departDate} ${leg.departTime} → ${leg.destination} ${leg.arriveDate} ${leg.arriveTime}` : ''
  const op = leg?.operatingFlightNumber ? ` (operated as ${leg.operatingFlightNumber})` : ''
  const check = result.crossCheck === 'SKIPPED' ? '' : ` FlightAware: ${result.crossCheck}`
  return `${result.status.padEnd(9)} ${times}${op}${check}${result.note ? `  [${result.note}]` : ''}`
}

async function main() {
  if ((LOOKUP || ALL) && !APPLY) throw new Error('--lookup and --all need --apply')

  const guests = await db.guest.findMany({
    select: {
      id: true,
      name: true,
      arrivalFlightNumber: true,
      arrivalDate: true,
      departureFlightNumber: true,
      departureDate: true,
      arrivalFlightId: true,
      departureFlightId: true,
    },
    orderBy: { name: 'asc' },
  })

  // What each guest's entries point at, and entries that can't be linked
  const flights = new Map<string, string[]>()
  const unusable: string[] = []
  for (const g of guests) {
    const targets = flightTargets(g)
    for (const [direction, number, date] of [
      ['ARRIVAL', g.arrivalFlightNumber, g.arrivalDate],
      ['DEPARTURE', g.departureFlightNumber, g.departureDate],
    ] as const) {
      const target = targets[direction]
      if (target) {
        const key = keyOf(target, direction)
        flights.set(key, [...(flights.get(key) ?? []), g.name])
      } else if (number?.trim() || date?.trim()) {
        unusable.push(`${g.name}: ${direction.toLowerCase()} "${number ?? ''}" on "${date ?? ''}"`)
      }
    }
  }

  console.log(`${flights.size} distinct flights across ${guests.length} guests${APPLY ? '' : ' (dry run)'}\n`)
  for (const [key, names] of [...flights].sort()) console.log(`${key.padEnd(32)} ${names.join(', ')}`)
  if (unusable.length) console.log(`\nCan't link (needs both a flight number and a date):\n  ${unusable.join('\n  ')}`)
  if (!APPLY) return

  // Only guests whose links don't point at the flights their entries name (missing, extra, or a
  // different flight, e.g. after a normalizing fix); re-runs skip everyone already done
  const existing = await db.flight.findMany({ select: { id: true, flightNumber: true, date: true, direction: true } })
  const keyById = new Map(existing.map((f) => [f.id, keyOf(f, f.direction as FlightDirection)]))
  const stale = guests.filter((g) => {
    const targets = flightTargets(g)
    return LINKS.some(([direction, column]) => {
      const want = targets[direction] ? keyOf(targets[direction], direction) : null
      const linkedId = g[column]
      return want !== (linkedId ? keyById.get(linkedId) ?? null : null)
    })
  })
  console.log(`\nLinking ${stale.length} guests (the other ${guests.length - stale.length} are already up to date)`)
  for (const [i, g] of stale.entries()) {
    await db.$transaction((tx) => linkGuestFlights(tx, g.id, g))
    process.stdout.write(`\r  ${i + 1}/${stale.length} ${g.name}`.padEnd(60))
  }
  if (stale.length) process.stdout.write('\n')
  const linked = await db.guest.count({ where: { OR: [{ arrivalFlightId: { not: null } }, { departureFlightId: { not: null } }] } })
  console.log(`\n${linked} of ${guests.length} guests are linked to at least one flight`)
  if (!LOOKUP) return

  const toLookUp = await db.flight.findMany({
    where: {
      ...(ALL ? {} : { apiStatus: 'PENDING' }),
      OR: [{ arrivalGuests: { some: {} } }, { departureGuests: { some: {} } }],
    },
    orderBy: [{ date: 'asc' }, { flightNumber: 'asc' }],
  })
  console.log(`\nLooking up ${toLookUp.length} flights (OAG, cross-checked with FlightAware; FlightAware is rate limited, so this is slow)\n`)
  const counts: Record<string, number> = {}
  for (const f of toLookUp) {
    const { result } = await refreshFlight(f.id)
    counts[result.status] = (counts[result.status] ?? 0) + 1
    const key = `${f.direction} ${f.flightNumber} ${f.date}`
    console.log(`${key.padEnd(32)} ${describe(result)}\n${' '.repeat(33)}${(flights.get(key) ?? []).join(', ')}`)
  }
  console.log(`\n${Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(', ') || 'Nothing to look up'}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
