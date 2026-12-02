import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addFlightsPrompt,
  airlineChanges,
  attentionReasons,
  BoardFlight,
  conflictingReports,
  copyFlightsPrompt,
  flightCopySources,
  flightLinksStale,
  missingFlights,
  flightTargets,
  hasNoFlights,
  FlightRecord,
  originUtcOffset,
  ReportRecord,
  resolveFlightTimes,
  sourceLabel,
  timeGroups,
  unusableFlightEntries,
} from './flights'

const flight = (over: Partial<FlightRecord> = {}): FlightRecord => ({
  date: '2026-12-09',
  direction: 'ARRIVAL',
  apiStatus: 'FOUND',
  apiDepartDate: '2026-12-09',
  apiDepartTime: '08:50',
  apiArriveDate: '2026-12-09',
  apiArriveTime: '10:53',
  adminDepartTime: null,
  adminArriveDate: null,
  adminArriveTime: null,
  ...over,
})

let clock = 0
/** Each guest is their own family unless `familyId` says otherwise */
const report = (guestId: string, departTime = '08:50', arriveTime = '10:53', { arriveDate = null as string | null, familyId = guestId } = {}): ReportRecord => ({
  guestId,
  familyId,
  departTime,
  arriveDate,
  arriveTime,
  updatedAt: new Date(++clock * 1000),
})

const times = (r: { departTime: string | null; arriveTime: string | null }) => `${r.departTime}-${r.arriveTime}`

test('airline data alone', () => {
  const r = resolveFlightTimes(flight(), [])
  assert.deepEqual([r.source, times(r), r.confirmations, r.conflict], ['AIRLINE', '08:50-10:53', 0, false])
})

test('nothing known', () => {
  const r = resolveFlightTimes(flight({ apiStatus: 'NOT_FOUND', apiDepartTime: null, apiArriveTime: null }), [])
  assert.deepEqual([r.source, r.departTime, r.arriveTime], ['NONE', null, null])
})

test('a guest confirming the airline data', () => {
  const r = resolveFlightTimes(flight(), [report('a')])
  assert.deepEqual([r.source, r.confirmations, r.conflict], ['GUESTS', 1, false])
})

test('a report without arriveDate matches a same-day landing', () => {
  assert.equal(resolveFlightTimes(flight(), [report('a', '08:50', '10:53', { arriveDate: '2026-12-09' })]).confirmations, 1)
})

test('one dissenting family changes only their own page', () => {
  const reports = [report('a', '09:00', '11:05')]
  const others = resolveFlightTimes(flight(), reports, ['b'])
  assert.deepEqual([others.source, times(others), others.conflict], ['AIRLINE', '08:50-10:53', true])
  const own = resolveFlightTimes(flight(), reports, ['a'])
  assert.deepEqual([own.source, times(own)], ['YOURS', '09:00-11:05'])
})

test('two families agreeing outvote the airline data', () => {
  const r = resolveFlightTimes(flight(), [report('a', '09:00', '11:05'), report('b', '09:00', '11:05')], ['c'])
  assert.deepEqual([r.source, times(r), r.confirmations, r.conflict], ['GUESTS', '09:00-11:05', 2, false])
})

test('a family of two dissenting counts once, so the airline data still wins', () => {
  const family = { familyId: 'smiths' }
  const r = resolveFlightTimes(flight(), [report('a', '09:00', '11:05', family), report('b', '09:00', '11:05', family)], ['c'])
  assert.deepEqual([r.source, times(r), r.confirmations, r.conflict], ['AIRLINE', '08:50-10:53', 0, true])
})

test('confirmations count families, not guests', () => {
  const family = { familyId: 'smiths' }
  const r = resolveFlightTimes(flight(), [report('a', '08:50', '10:53', family), report('b', '08:50', '10:53', family), report('c')])
  assert.deepEqual([r.source, r.confirmations, r.conflict], ['GUESTS', 2, false])
})

test('a family votes with its latest report', () => {
  const family = { familyId: 'smiths' }
  const reports = [report('a', '09:00', '11:05', family), report('c', '09:00', '11:05'), report('b', '08:50', '10:53', family)]
  const r = resolveFlightTimes(flight(), reports, ['d'])
  assert.deepEqual([r.source, times(r), r.confirmations, r.conflict], ['GUESTS', '08:50-10:53', 1, true])
})

test('with no airline data the first guest’s times are shared for others to confirm', () => {
  const none = flight({ apiStatus: 'NOT_FOUND', apiDepartTime: null, apiArriveTime: null, apiArriveDate: null, apiDepartDate: null })
  const r = resolveFlightTimes(none, [report('a', '07:00', '09:30')], ['b'])
  assert.deepEqual([r.source, times(r), r.confirmations], ['GUESTS', '07:00-09:30', 1])
})

test('any guest in the viewing family makes the times theirs, the latest report winning', () => {
  const reports = [report('a', '09:00', '11:05'), report('b', '09:10', '11:15'), report('c', '09:20', '11:25')]
  const r = resolveFlightTimes(flight(), reports, ['b', 'a'])
  assert.deepEqual([r.source, times(r)], ['YOURS', '09:10-11:15'])
})

test('originUtcOffset reads the UTC takeoff from OAG and FlightAware data', () => {
  const oag = { departure: { date: { local: '2026-12-09', utc: '2026-12-09' }, time: { local: '08:50', utc: '14:50' } } }
  assert.equal(originUtcOffset({ apiDepartDate: '2026-12-09', apiDepartTime: '08:50', apiRaw: oag }), -360)
  const redEye = { scheduled_out: '2026-12-09T05:55:00Z' }
  assert.equal(originUtcOffset({ apiDepartDate: '2026-12-08', apiDepartTime: '21:55', apiRaw: redEye }), -480)
  assert.equal(originUtcOffset({ apiDepartDate: '2026-12-08', apiDepartTime: '21:55', apiRaw: null }), null)
  assert.equal(originUtcOffset({ apiDepartDate: null, apiDepartTime: null, apiRaw: redEye }), null)
})

test('admin times beat everything, including the viewer’s own report', () => {
  const r = resolveFlightTimes(flight({ adminDepartTime: '08:45', adminArriveTime: '10:40' }), [report('a')], ['a'])
  assert.deepEqual([r.source, times(r), r.conflict], ['ADMIN', '08:45-10:40', true])
})

test('admin can set one time and keep the airline’s other one', () => {
  const r = resolveFlightTimes(flight({ adminArriveTime: '11:15' }), [])
  assert.deepEqual([r.source, times(r)], ['ADMIN', '08:50-11:15'])
})

test('flightTargets normalizes numbers and handles each direction on its own', () => {
  assert.deepEqual(
    flightTargets({ arrivalFlightNumber: 'american 1304', arrivalDate: '2026-12-09', departureFlightNumber: 'UA607', departureDate: '2026-12-13' }),
    { ARRIVAL: { flightNumber: 'AA 1304', date: '2026-12-09' }, DEPARTURE: { flightNumber: 'UA 607', date: '2026-12-13' } }
  )
  assert.deepEqual(
    flightTargets({ arrivalFlightNumber: 'AA 1304', arrivalDate: null, departureFlightNumber: 'DL 1848', departureDate: '2026-12-13' }),
    { ARRIVAL: null, DEPARTURE: { flightNumber: 'DL 1848', date: '2026-12-13' } }
  )
})

test('flightTargets: no link without both a number and a YYYY-MM-DD date', () => {
  const none = { ARRIVAL: null, DEPARTURE: null }
  assert.deepEqual(flightTargets({ arrivalFlightNumber: null, arrivalDate: '2026-12-09', departureFlightNumber: '  ', departureDate: '2026-12-13' }), none)
  assert.deepEqual(flightTargets({ arrivalFlightNumber: 'AA 1304', arrivalDate: 'Dec 9', departureFlightNumber: 'UA 607', departureDate: '' }), none)
})

test('flightLinksStale', () => {
  const entered = { arrivalFlightNumber: 'AA 1304', arrivalDate: '2026-12-09', departureFlightNumber: null, departureDate: null }
  const linked = { ...entered, arrivalFlightId: 'f1', departureFlightId: null }
  assert.equal(flightLinksStale(linked, entered), false) // autosave of some other field
  assert.equal(flightLinksStale(linked, { ...entered, arrivalFlightNumber: 'aa1304' }), false) // same flight, typed differently
  assert.equal(flightLinksStale(linked, { ...entered, arrivalDate: '2026-12-10' }), true)
  assert.equal(flightLinksStale(linked, { ...entered, departureFlightNumber: 'UA 607', departureDate: '2026-12-13' }), true)
  assert.equal(flightLinksStale(linked, { ...entered, arrivalFlightNumber: null }), true)
  assert.equal(flightLinksStale({ ...linked, arrivalFlightId: null }, entered), true) // saved before links existed
  assert.equal(flightLinksStale({ ...linked, departureFlightId: 'stale' }, entered), true) // link with no entry behind it
})

test('unusableFlightEntries: a number without a valid date, or a date without a number', () => {
  assert.deepEqual(
    unusableFlightEntries({ arrivalFlightNumber: 'AA 1304', arrivalDate: 'Dec 9', departureFlightNumber: null, departureDate: '2026-12-13' }),
    [
      { direction: 'ARRIVAL', flightNumber: 'AA 1304', date: 'Dec 9' },
      { direction: 'DEPARTURE', flightNumber: null, date: '2026-12-13' },
    ]
  )
  assert.deepEqual(
    unusableFlightEntries({ arrivalFlightNumber: 'AA 1304', arrivalDate: '2026-12-09', departureFlightNumber: ' ', departureDate: null }),
    []
  )
})

test('attentionReasons', () => {
  const reasons = (f: FlightRecord, reports: ReportRecord[] = []) => attentionReasons(f, resolveFlightTimes(f, reports))
  assert.deepEqual(reasons(flight()), [])
  assert.deepEqual(reasons(flight({ apiStatus: 'PENDING' })), ['PENDING'])
  assert.deepEqual(reasons(flight({ apiStatus: 'MISMATCH' })), ['MISMATCH'])
  assert.deepEqual(reasons(flight({ apiStatus: 'NOT_FOUND' })), ['NOT_FOUND'])
  assert.deepEqual(reasons(flight(), [report('a', '09:00', '11:05')]), ['CONFLICT'])
  assert.deepEqual(reasons(flight(), [report('a')]), []) // a confirmation
  assert.deepEqual(reasons(flight(), [report('a', '09:00', '11:05', { familyId: 's' }), report('b', '08:50', '10:53', { familyId: 's' })]), []) // changed their mind
  // Admin times settle the airline data, but not a guest who disagrees with them
  assert.deepEqual(reasons(flight({ apiStatus: 'NOT_FOUND', adminArriveTime: '11:00' })), [])
  assert.deepEqual(reasons(flight({ apiStatus: 'MISMATCH', adminArriveTime: '11:00' }), [report('a')]), ['CONFLICT'])
})

test('conflictingReports: one per family whose latest report disagrees', () => {
  const smiths = { familyId: 'smiths' }
  const reports = [
    report('a', '09:00', '11:05', smiths),
    report('b', '09:00', '11:05', smiths),
    report('c'),
    report('d', '07:00', '09:30', { familyId: 'jones' }),
    report('e', '08:50', '10:53', { familyId: 'jones' }),
  ]
  const conflicts = (f: FlightRecord) => conflictingReports(f, reports, resolveFlightTimes(f, reports)).map((r) => r.guestId)
  assert.deepEqual(conflicts(flight()), ['b'])
  assert.deepEqual(conflicts(flight({ adminArriveTime: '11:05', adminDepartTime: '09:00' })), ['e', 'c'])
})

test('sourceLabel', () => {
  const label = (f: FlightRecord, crossCheck: string | null = null, reports: ReportRecord[] = []) =>
    sourceLabel({ apiStatus: f.apiStatus, apiCrossCheck: crossCheck }, resolveFlightTimes(f, reports))
  assert.equal(label(flight()), 'Airline')
  assert.equal(label(flight(), 'AGREES'), '✓ FlightAware agrees')
  assert.equal(label(flight(), 'AGREES', [report('a'), report('b')]), '2 families confirmed')
  assert.equal(label(flight(), 'AGREES', [report('a', '08:50', '10:53', { familyId: 's' }), report('b', '08:50', '10:53', { familyId: 's' })]), '1 family confirmed')
  assert.equal(label(flight({ adminArriveTime: '11:00' })), 'Admin')
  assert.equal(label(flight({ apiStatus: 'NOT_FOUND' })), 'Not found')
  assert.equal(label(flight({ apiStatus: 'PENDING' })), 'Not looked up yet')
})

const board = (direction: string, date: string, departTime: string | null, arriveTime: string | null, guests = 1, arriveDate: string | null = null): BoardFlight => ({
  direction,
  date,
  apiDepartDate: null,
  times: { departTime, arriveDate, arriveTime },
  guests: Array(guests).fill(null),
})

const spans = (flights: BoardFlight[]) =>
  timeGroups(flights).map((day) => [day.date, day.groups.map((g) => [g.start, g.end, g.flights.length, g.headcount])])

test('timeGroups: arrivals by day, then by gaps in SJD landing time', () => {
  const a = board('ARRIVAL', '2026-12-09', '08:50', '10:53', 2)
  const b = board('ARRIVAL', '2026-12-09', '07:00', '11:38') // 45 minutes after a: same group
  const c = board('ARRIVAL', '2026-12-09', '07:00', '12:24') // 46 minutes after b: new group
  const d = board('ARRIVAL', '2026-12-09', '06:00', '12:40') // 16 minutes after c
  const unknown = board('ARRIVAL', '2026-12-09', null, null, 3)
  const redEye = board('ARRIVAL', '2026-12-08', '23:30', '06:10', 1, '2026-12-08') // the guest's date, the landing date, wins
  const nextDay = board('ARRIVAL', '2026-12-10', '09:00', '10:00')
  const flights = [d, unknown, c, nextDay, a, redEye, b]
  assert.deepEqual(spans(flights), [
    ['2026-12-08', [['06:10', '06:10', 1, 1]]],
    [
      '2026-12-09',
      [
        ['10:53', '11:38', 2, 3],
        ['12:24', '12:40', 2, 2],
        [null, null, 1, 3],
      ],
    ],
    ['2026-12-10', [['10:00', '10:00', 1, 1]]],
  ])
  assert.deepEqual(timeGroups(flights)[1].groups[0].flights, [a, b])
})

test('timeGroups: flights 10 minutes apart stay together wherever a fixed edge would fall', () => {
  const at = (t: string) => board('ARRIVAL', '2026-12-09', '08:00', t)
  assert.deepEqual(spans([at('12:40'), at('12:50')]), [['2026-12-09', [['12:40', '12:50', 2, 2]]]])
  assert.deepEqual(spans([at('11:55'), at('12:05')]), [['2026-12-09', [['11:55', '12:05', 2, 2]]]])
})

test('timeGroups: a gap of exactly 45 minutes stays together, more splits', () => {
  const at = (t: string) => board('ARRIVAL', '2026-12-09', '08:00', t)
  assert.deepEqual(spans([at('12:00'), at('12:45')]), [['2026-12-09', [['12:00', '12:45', 2, 2]]]])
  assert.deepEqual(spans([at('12:00'), at('12:46')]), [['2026-12-09', [['12:00', '12:00', 1, 1], ['12:46', '12:46', 1, 1]]]])
})

test('timeGroups: groups chain while each gap is at most 45 minutes', () => {
  const at = (t: string) => board('ARRIVAL', '2026-12-09', '08:00', t)
  assert.deepEqual(spans([at('13:20'), at('12:00'), at('12:40')]), [['2026-12-09', [['12:00', '13:20', 3, 3]]]])
})

test('timeGroups: a single flight, and flights with no known time', () => {
  assert.deepEqual(spans([board('ARRIVAL', '2026-12-09', '08:00', '12:08', 4)]), [['2026-12-09', [['12:08', '12:08', 1, 4]]]])
  const unknown = [board('ARRIVAL', '2026-12-09', null, null, 2), board('ARRIVAL', '2026-12-09', '08:00', null)]
  assert.deepEqual(spans(unknown), [['2026-12-09', [[null, null, 2, 3]]]])
})

test('timeGroups: departures go by SJD takeoff time', () => {
  const days = timeGroups([board('DEPARTURE', '2026-12-13', '14:00', '19:30'), board('DEPARTURE', '2026-12-13', '13:30', '16:00')])
  assert.deepEqual(days.map((d) => d.groups.map((g) => [g.start, g.end])), [[['13:30', '14:00']]])
})

test('airlineChanges', () => {
  const found = { apiStatus: 'FOUND', apiDepartDate: '2026-12-09', apiDepartTime: '08:50', apiArriveDate: '2026-12-09', apiArriveTime: '10:53' }
  assert.equal(airlineChanges(found, { ...found }), null)
  assert.equal(airlineChanges(found, { ...found, apiArriveTime: '11:15' }), 'arrival time 10:53 → 11:15')
  assert.equal(
    airlineChanges(found, { apiStatus: 'NOT_FOUND', apiDepartDate: null, apiDepartTime: null, apiArriveDate: null, apiArriveTime: null }),
    'status FOUND → NOT_FOUND'
  )
  assert.equal(
    airlineChanges({ ...found, apiStatus: 'PENDING', apiDepartTime: null, apiArriveTime: null }, found),
    'status PENDING → FOUND, departure time none → 08:50, arrival time none → 10:53'
  )
})

test('missingFlights: anyone without an arrival or a departure number; hasNoFlights: without either', () => {
  const guest = (name: string, arrivalFlightNumber: string | null, departureFlightNumber: string | null) => ({ name, arrivalFlightNumber, departureFlightNumber })
  const family = [guest('Amy', 'DL 595', 'DL 1848'), guest('Ben', 'DL 595', null), guest('Cleo', null, null), guest('Dan', ' ', 'AS 1343')]
  assert.deepEqual(missingFlights(family).map((g) => g.name), ['Ben', 'Cleo', 'Dan'])
  assert.deepEqual(missingFlights([family[0]]), [])
  assert.deepEqual(missingFlights(family).filter(hasNoFlights).map((g) => g.name), ['Cleo'])
})

test('addFlightsPrompt names who is missing unless it is everyone', () => {
  assert.equal(addFlightsPrompt(['Cleo', 'Ben'], true), "Add your flights and they'll show up here.")
  assert.equal(addFlightsPrompt(['Cleo'], false), "Add flights for Cleo and they'll show up here.")
  assert.equal(addFlightsPrompt(['Cleo', 'Ben'], false), "Add flights for Cleo and Ben and they'll show up here.")
  assert.equal(addFlightsPrompt(['Cleo', 'Ben', 'Dan'], false), "Add flights for Cleo, Ben, and Dan and they'll show up here.")
})

test('flightCopySources and copyFlightsPrompt: one source', () => {
  const amy = { name: 'Amy', arrivalFlightNumber: 'DL 595', arrivalDate: '2026-12-10', departureFlightNumber: 'DL 1848', departureDate: '2026-12-13' }
  const ben = { name: 'Ben', arrivalFlightNumber: null, arrivalDate: null, departureFlightNumber: null, departureDate: null }
  const sources = flightCopySources([amy, ben])
  assert.deepEqual(sources, [amy])
  assert.deepEqual(copyFlightsPrompt('Ben', sources.map((s) => s.name)), {
    question: 'Ben, same flights as Amy?',
    buttons: ["Copy Amy's flights"],
  })
})

test('flightCopySources and copyFlightsPrompt: two distinct sources', () => {
  const amy = { name: 'Amy', arrivalFlightNumber: 'DL 595', arrivalDate: '2026-12-10', departureFlightNumber: 'DL 1848', departureDate: '2026-12-13' }
  const dan = { name: 'Dan', arrivalFlightNumber: 'AS 1326', arrivalDate: '2026-12-10', departureFlightNumber: 'AS 1343', departureDate: '2026-12-13' }
  const sources = flightCopySources([amy, dan])
  assert.deepEqual(sources, [amy, dan])
  assert.deepEqual(copyFlightsPrompt('Ben', sources.map((s) => s.name)), {
    question: 'Ben, same flights as Amy or Dan?',
    buttons: ["Copy Amy's", "Copy Dan's"],
  })
})

test('flightCopySources groups identical flights under the first guest', () => {
  const amy = { name: 'Amy', arrivalFlightNumber: 'DL 595', arrivalDate: '2026-12-10', departureFlightNumber: 'DL 1848', departureDate: '2026-12-13' }
  const dan = { ...amy, name: 'Dan', arrivalFlightNumber: 'dl595', departureFlightNumber: 'Delta 1848' }
  assert.deepEqual(flightCopySources([amy, dan]), [amy])
  assert.deepEqual(flightCopySources([amy, { ...dan, departureDate: '2026-12-14' }]).map((g) => g.name), ['Amy', 'Dan'])
})

test('flightCopySources: nobody to copy from', () => {
  const ben = { name: 'Ben', arrivalFlightNumber: null, arrivalDate: null, departureFlightNumber: null, departureDate: null }
  assert.deepEqual(flightCopySources([ben, { ...ben, name: 'Cleo' }]), [])
  assert.deepEqual(flightCopySources([]), [])
})

test('flightCopySources skips a guest with only one flight', () => {
  const amy = { name: 'Amy', arrivalFlightNumber: 'DL 595', arrivalDate: '2026-12-10', departureFlightNumber: ' ', departureDate: '2026-12-13' }
  assert.deepEqual(flightCopySources([amy, { ...amy, name: 'Dan', arrivalFlightNumber: null, departureFlightNumber: 'DL 1848' }]), [])
})

test('flightCopySources skips a guest missing a flight date', () => {
  const amy = { name: 'Amy', arrivalFlightNumber: 'DL 595', arrivalDate: '2026-12-10', departureFlightNumber: 'DL 1848', departureDate: '2026-12-13' }
  assert.deepEqual(flightCopySources([{ ...amy, arrivalDate: null }, { ...amy, name: 'Dan', departureDate: 'Dec 13' }]), [])
})
