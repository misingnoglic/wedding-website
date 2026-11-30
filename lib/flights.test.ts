import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flightLinksStale, flightTargets, FlightRecord, ReportRecord, resolveFlightTimes } from './flights'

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
const report = (guestId: string, departTime = '08:50', arriveTime = '10:53', arriveDate: string | null = null): ReportRecord => ({
  guestId,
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
  assert.equal(resolveFlightTimes(flight(), [report('a', '08:50', '10:53', '2026-12-09')]).confirmations, 1)
})

test('one dissenting guest changes only their own page', () => {
  const reports = [report('a', '09:00', '11:05')]
  const others = resolveFlightTimes(flight(), reports, 'b')
  assert.deepEqual([others.source, times(others), others.conflict], ['AIRLINE', '08:50-10:53', true])
  const own = resolveFlightTimes(flight(), reports, 'a')
  assert.deepEqual([own.source, times(own)], ['YOURS', '09:00-11:05'])
})

test('two guests agreeing outvote the airline data', () => {
  const r = resolveFlightTimes(flight(), [report('a', '09:00', '11:05'), report('b', '09:00', '11:05')], 'c')
  assert.deepEqual([r.source, times(r), r.confirmations], ['GUESTS', '09:00-11:05', 2])
})

test('with no airline data the first guest’s times are shared for others to confirm', () => {
  const none = flight({ apiStatus: 'NOT_FOUND', apiDepartTime: null, apiArriveTime: null, apiArriveDate: null, apiDepartDate: null })
  const r = resolveFlightTimes(none, [report('a', '07:00', '09:30')], 'b')
  assert.deepEqual([r.source, times(r), r.confirmations], ['GUESTS', '07:00-09:30', 1])
})

test('admin times beat everything, including the viewer’s own report', () => {
  const r = resolveFlightTimes(flight({ adminDepartTime: '08:45', adminArriveTime: '10:40' }), [report('a')], 'a')
  assert.deepEqual([r.source, times(r), r.conflict], ['ADMIN', '08:45-10:40', true])
})

test('admin can set one time and keep the airline’s other one', () => {
  const r = resolveFlightTimes(flight({ adminArriveTime: '11:15' }), [])
  assert.deepEqual([r.source, times(r)], ['ADMIN', '08:50-11:15'])
})

test('a FlightAware mismatch is flagged as a conflict', () => {
  assert.equal(resolveFlightTimes(flight({ apiStatus: 'MISMATCH' }), []).conflict, true)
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
