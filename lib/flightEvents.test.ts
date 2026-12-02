import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flightEvents, flightSummary, rsvpFlight, ViewerFlight } from './flightEvents'
import { caboTime, resolveFlightTimes } from './flights'
import { buildItinerary, EntryData, itineraryPeople, Viewer } from './itinerary'

const flight = (over: Partial<ViewerFlight> = {}): ViewerFlight => ({
  id: 'dl595',
  flightNumber: 'DL 595',
  date: '2026-12-10',
  direction: 'ARRIVAL',
  origin: 'LAX',
  destination: 'SJD',
  apiStatus: 'FOUND',
  apiDepartDate: '2026-12-10',
  apiDepartTime: '09:05',
  apiArriveDate: '2026-12-10',
  apiArriveTime: '12:25',
  adminDepartTime: null,
  adminArriveDate: null,
  adminArriveTime: null,
  originUtcOffset: -480,
  reports: [],
  guestIds: ['amy', 'ben'],
  ...over,
})

const report = (guestId: string, departTime: string, arriveTime: string, arriveDate: string | null = null) => ({
  guestId,
  familyId: ['amy', 'ben'].includes(guestId) ? 'ours' : guestId,
  departTime,
  arriveDate,
  arriveTime,
  updatedAt: new Date(0),
})

const summary = (flights: ViewerFlight[], family = ['amy', 'ben', 'cleo']) =>
  flightEvents(flights, family).map((e) => [e.title, e.date, e.startTime, e.flight?.time, e.flight?.zone, e.flight?.status, e.flight?.main])

test('an arrival departs on the origin clock, sorted by Cabo time, then lands', () => {
  assert.deepEqual(summary([flight()]), [
    ['✈ Depart LAX', '2026-12-10', '10:05', '09:05', 'LAX time', 'ASK', false],
    ['Land in Cabo (SJD)', '2026-12-10', '12:25', '12:25', null, 'ASK', true],
  ])
})

test('a red-eye departs the day before, labelled on its own date', () => {
  const redEye = flight({
    id: 'as1326',
    origin: 'SEA',
    date: '2026-12-09',
    apiDepartDate: '2026-12-08',
    apiDepartTime: '21:55',
    apiArriveDate: '2026-12-09',
    apiArriveTime: '02:40',
  })
  assert.deepEqual(summary([redEye]).map((e) => e.slice(0, 5)), [
    ['✈ Depart SEA', '2026-12-08', '22:55', '21:55', 'SEA time'],
    ['Land in Cabo (SJD)', '2026-12-09', '02:40', '02:40', null],
  ])
})

test('a red-eye report without an arrival date lands on the same day on the itinerary and the admin board', () => {
  const reports = [report('dan', '23:30', '06:10'), report('eve', '23:30', '06:10')]
  const redEye = flight({ date: '2026-12-09', apiDepartDate: '2026-12-08', apiDepartTime: '23:30', apiArriveDate: '2026-12-09', apiArriveTime: '06:10', reports })
  const land = flightEvents([redEye], ['amy']).find((e) => e.flight?.main)
  const board = caboTime({ ...redEye, times: resolveFlightTimes(redEye, reports), guests: [] })
  assert.deepEqual([land?.date, board.date], ['2026-12-08', '2026-12-08'])
})

test('a takeoff whose Cabo date differs names its local date', () => {
  const late = flight({ origin: 'JFK', apiDepartTime: '00:30', apiArriveTime: '04:00', originUtcOffset: -300 })
  assert.deepEqual(summary([late])[0].slice(0, 5), ['✈ Depart JFK', '2026-12-09', '22:30', '00:30', 'JFK time, Dec 10'])
})

test('without the origin’s UTC offset the takeoff sorts just before the landing', () => {
  const [depart, land] = flightEvents([flight({ originUtcOffset: null })], ['amy'])
  assert.deepEqual([depart.startTime, land.startTime, depart.flight?.time], ['12:25', '12:25', '09:05'])
})

test('a departure leaves Cabo at the SJD takeoff time, with where it lands', () => {
  const out = flight({ id: 'dl1848', flightNumber: 'DL 1848', direction: 'DEPARTURE', date: '2026-12-14', origin: 'SJD', destination: 'LAX', apiDepartDate: '2026-12-14', apiDepartTime: '13:05', apiArriveDate: '2026-12-14', apiArriveTime: '14:40' })
  const [leave] = flightEvents([out], ['amy'])
  assert.deepEqual([leave.title, leave.date, leave.startTime, leave.description, leave.flight?.main], ['✈ Leave Cabo', '2026-12-14', '13:05', 'DL 1848 to LAX, landing 2:40 PM LAX time', true])
})

test('no times: the flight number only, and a renumbering hint when the airline has no such flight', () => {
  const missing = flight({ id: 'as1342', flightNumber: 'AS 1342', apiStatus: 'NOT_FOUND', apiDepartDate: null, apiDepartTime: null, apiArriveDate: null, apiArriveTime: null, originUtcOffset: null, origin: null })
  const [land] = flightEvents([missing], ['amy'])
  assert.deepEqual([land.title, land.description, land.date, land.flight?.time, land.flight?.status], ['Land in Cabo (SJD)', 'AS 1342', '2026-12-10', null, 'ADD'])
  assert.equal(land.flight?.notFound, true)
  assert.equal(flightEvents([{ ...missing, apiStatus: 'PENDING' }], ['amy'])[0].flight?.notFound, false)
})

test('a flight with no known time sorts first in its day and lasts until the day is over', () => {
  const unknown = { apiStatus: 'NOT_FOUND', apiDepartDate: null, apiDepartTime: null, apiArriveDate: null, apiArriveTime: null }
  const [land] = flightEvents([flight(unknown)], ['amy'])
  assert.deepEqual([land.startTime, land.endTime], ['00:00', '23:59'])
  const [leave] = flightEvents([flight({ ...unknown, direction: 'DEPARTURE', date: '2026-12-14' })], ['amy'])
  assert.deepEqual([leave.date, leave.startTime, leave.endTime], ['2026-12-14', '00:00', '23:59'])
  assert.equal(flightEvents([flight()], ['amy'])[1].endTime, null)
})

test('status: admin, the family’s own report (matching or not), or other guests’ times to confirm', () => {
  const status = (f: ViewerFlight) => flightEvents([f], ['amy', 'ben'])[0].flight?.status
  assert.equal(status(flight({ adminArriveTime: '12:40' })), 'ADMIN')
  assert.equal(status(flight({ reports: [report('ben', '09:05', '12:25')] })), 'CONFIRMED')
  assert.equal(status(flight({ reports: [report('ben', '09:30', '12:50')] })), 'YOURS')
  assert.equal(status(flight({ reports: [report('zoe', '09:30', '12:50'), report('yan', '09:30', '12:50')] })), 'ASK')
  const unknown = flight({ apiStatus: 'NOT_FOUND', apiDepartTime: null, apiArriveTime: null, apiArriveDate: null, apiDepartDate: null })
  assert.equal(status({ ...unknown, reports: [report('zoe', '07:00', '09:30')] }), 'ASK')
  assert.equal(status({ ...unknown, reports: [report('amy', '07:00', '09:30')] }), 'YOURS')
})

test('buildItinerary slots flights in by Cabo time, names who is on them, and never shifts them for Persian Time', () => {
  const entry = (id: string, date: string, startTime: string): EntryData => ({
    id, parentId: null, date, startTime, endTime: null, title: id, description: null, location: null, locationUrl: null, dressCode: null,
    audience: 'GUESTS', rsvpEvent: null, persianTimeMinutes: 30, sortOrder: 0, groupIds: [], guestIds: [],
  })
  const guest = (id: string) => ({ id, name: id, isAttendingWelcome: true, isAttendingRehearsalDinner: null, isAttendingWedding: true })
  const viewer: Viewer = { guests: [guest('amy'), guest('ben'), guest('cleo')], isRehearsalDinnerInvited: false, persianTime: true }
  const flights = flightEvents([flight(), flight({ id: 'cleo', guestIds: ['amy', 'ben', 'cleo'], apiArriveTime: '10:00', apiDepartTime: '07:00' })], ['amy', 'ben', 'cleo'])
  const out = buildItinerary([entry('lunch', '2026-12-10', '11:00'), entry('welcome', '2026-12-10', '18:00')], viewer, new Map(), flights)
  assert.deepEqual(
    out.map((e) => [e.id, e.startTime, e.guestIds]),
    [
      ['flight-cleo-depart', '08:00', null],
      ['flight-cleo-land', '10:00', null],
      ['flight-dl595-depart', '10:05', ['amy', 'ben']],
      ['lunch', '10:30', null],
      ['flight-dl595-land', '12:25', ['amy', 'ben']],
      ['welcome', '17:30', null],
    ],
  )
})

test('buildItinerary sorts by the time shown, so a Persian Time entry goes before a flight it was shifted past', () => {
  const entry = (id: string, startTime: string, persianTimeMinutes: number, sortOrder = 0): EntryData => ({
    id, parentId: null, date: '2026-12-10', startTime, endTime: null, title: id, description: null, location: null, locationUrl: null, dressCode: null,
    audience: 'GUESTS', rsvpEvent: null, persianTimeMinutes, sortOrder, groupIds: [], guestIds: [],
  })
  const guest = (id: string) => ({ id, name: id, isAttendingWelcome: true, isAttendingRehearsalDinner: null, isAttendingWedding: true })
  const entries = [entry('toast', '11:00', 30, 2), entry('lunch', '11:00', 30, 1), entry('bus', '10:45', 0)]
  const flights = flightEvents([flight({ originUtcOffset: null, apiDepartTime: '07:45', apiArriveTime: '10:45' })], ['amy'])
  const order = (persianTime: boolean) =>
    buildItinerary(entries, { guests: [guest('amy')], isRehearsalDinnerInvited: false, persianTime }, new Map(), flights).map((e) => [e.id, e.startTime])
  assert.deepEqual(order(true), [
    ['lunch', '10:30'],
    ['toast', '10:30'],
    ['bus', '10:45'],
    ['flight-dl595-depart', '10:45'],
    ['flight-dl595-land', '10:45'],
  ])
  assert.deepEqual(order(false), [
    ['bus', '10:45'],
    ['flight-dl595-depart', '10:45'],
    ['flight-dl595-land', '10:45'],
    ['lunch', '11:00'],
    ['toast', '11:00'],
  ])
})

test('a declined member’s flight is left out, but their reports still count as the family’s', () => {
  const guest = (id: string, attending: boolean) => ({ id, name: id, isAttendingWelcome: attending, isAttendingRehearsalDinner: null, isAttendingWedding: attending })
  const viewer: Viewer = { guests: [guest('amy', true), guest('ben', false)], isRehearsalDinnerInvited: false, persianTime: false }
  const entry: EntryData = {
    id: 'welcome', parentId: null, date: '2026-12-10', startTime: '18:00', endTime: null, title: 'welcome', description: null, location: null, locationUrl: null,
    dressCode: null, audience: 'GUESTS', rsvpEvent: 'WELCOME', persianTimeMinutes: 0, sortOrder: 0, groupIds: [], guestIds: [],
  }
  const people = itineraryPeople([entry], viewer, new Map()).map((g) => g.id)
  assert.deepEqual(people, ['amy'])
  // Flights are loaded for the scheduled people only, so ben's own flight never reaches flightEvents
  const flights = flightEvents([flight({ guestIds: people, reports: [report('ben', '09:05', '12:25')] })], ['amy', 'ben'])
  const out = buildItinerary([entry], viewer, new Map(), flights)
  assert.deepEqual(out.map((e) => [e.id, e.guestIds, e.flight?.status ?? null]), [
    ['flight-dl595-depart', null, 'CONFIRMED'],
    ['flight-dl595-land', null, 'CONFIRMED'],
    ['welcome', null, null],
  ])
})

test('the RSVP form sums a flight up in one line, naming a day that differs from the one entered', () => {
  assert.equal(flightSummary(rsvpFlight(flight(), ['amy'])), 'DL 595 · Leaves LAX 9:05 AM, lands in Cabo 12:25 PM')
  const redEye = flight({ origin: 'SEA', date: '2026-12-09', apiDepartDate: '2026-12-08', apiDepartTime: '21:55', apiArriveDate: '2026-12-09', apiArriveTime: '02:40' })
  assert.equal(flightSummary(rsvpFlight(redEye, ['amy'])), 'DL 595 · Leaves SEA 9:55 PM on Dec 8, lands in Cabo 2:40 AM')
  const out = flight({ direction: 'DEPARTURE', date: '2026-12-13', origin: 'SJD', destination: 'DFW', apiDepartDate: '2026-12-13', apiDepartTime: '13:58', apiArriveDate: '2026-12-13', apiArriveTime: '17:56' })
  assert.equal(flightSummary(rsvpFlight(out, ['amy'])), 'DL 595 · Leaves Cabo 1:58 PM, lands in DFW 5:56 PM')
  const overnight = { ...out, destination: 'JFK', apiDepartTime: '23:30', apiArriveDate: '2026-12-14', apiArriveTime: '07:10' }
  assert.equal(flightSummary(rsvpFlight(overnight, ['amy'])), 'DL 595 · Leaves Cabo 11:30 PM, lands in JFK 7:10 AM on Dec 14')
})

test('a flight the airline data doesn’t know leaves out the unknown airport', () => {
  const notFound = { apiStatus: 'NOT_FOUND', apiDepartDate: null, apiDepartTime: null, apiArriveDate: null, apiArriveTime: null }
  const arrival = flight({ ...notFound, origin: null, destination: null, reports: [report('amy', '08:00', '11:31')] })
  assert.equal(flightSummary(rsvpFlight(arrival, ['amy'])), 'DL 595 · Leaves 8:00 AM, lands in Cabo 11:31 AM')
  const departure = flight({ ...notFound, direction: 'DEPARTURE', date: '2026-12-13', origin: null, destination: null, reports: [report('amy', '13:58', '17:56')] })
  const info = rsvpFlight(departure, ['amy'])
  assert.deepEqual([info.from, info.to], ['SJD', null])
  assert.equal(flightSummary(info), 'DL 595 · Leaves Cabo 1:58 PM, lands 5:56 PM')
})
