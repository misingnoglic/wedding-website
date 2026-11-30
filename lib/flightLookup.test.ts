import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addDays, combineAnswers, FlightLeg, LookupResult, parseFlightAware, parseOag, pickLeg, splitFlightNumber, utcToLocal } from './flightLookup'

// Real responses from 2026-11-30, trimmed to the fields the parsers read
const fixtures = JSON.parse(readFileSync(join(__dirname, 'flightLookup.fixtures.json'), 'utf8'))

const TZ = { DFW: 'America/Chicago', SJD: 'America/Mazatlan', JFK: 'America/New_York' }

const pick = (r: LookupResult) => [r.status, r.source, r.crossCheck]

const leg = (over: Partial<FlightLeg> = {}): FlightLeg => ({
  origin: 'DFW',
  destination: 'SJD',
  departDate: '2026-12-09',
  departTime: '08:50',
  arriveDate: '2026-12-09',
  arriveTime: '10:53',
  operatingFlightNumber: null,
  raw: null,
  ...over,
})

test('splitFlightNumber', () => {
  assert.deepEqual(splitFlightNumber('AA 1304'), { carrier: 'AA', number: '1304' })
  assert.deepEqual(splitFlightNumber('b6 0939'), { carrier: 'B6', number: '939' })
  assert.deepEqual(splitFlightNumber('Y4 3100'), { carrier: 'Y4', number: '3100' })
  assert.equal(splitFlightNumber('the blue one'), null)
})

test('addDays crosses month boundaries', () => {
  assert.equal(addDays('2026-12-01', -1), '2026-11-30')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
})

test('utcToLocal', () => {
  assert.deepEqual(utcToLocal('2026-12-09T17:53:00Z', 'America/Mazatlan'), { date: '2026-12-09', time: '10:53' })
  assert.deepEqual(utcToLocal('2026-12-10T02:30:00Z', 'America/Los_Angeles'), { date: '2026-12-09', time: '18:30' })
})

test('parseOag keeps only nonstop legs (drops the through-flight record)', () => {
  const legs = parseOag(fixtures['oag_AA1304_2026-12-09'])
  assert.deepEqual(
    legs.map((l) => `${l.origin}-${l.destination} ${l.departTime}-${l.arriveTime}`),
    ['DFW-SJD 08:50-10:53', 'SJD-DFW 11:53-15:45']
  )
  assert.equal(legs[0].operatingFlightNumber, null)
})

test('parseOag resolves a codeshare to its operating flight', () => {
  const [l] = parseOag(fixtures['oag_BA4319_2026-12-09'])
  assert.equal(l.operatingFlightNumber, 'AA 1304')
  assert.equal(l.arriveTime, '10:53')
})

test('parseOag tolerates an empty or missing body', () => {
  assert.deepEqual(parseOag({ data: [] }), [])
  assert.deepEqual(parseOag(null), [])
})

test('parseFlightAware converts UTC to each airport’s local time', () => {
  const [l] = parseFlightAware(fixtures.flightaware_B6939, 'B6 939', TZ)
  assert.deepEqual([l.origin, l.departTime, l.destination, l.arriveTime], ['JFK', '08:29', 'SJD', '12:45'])
})

test('parseFlightAware keeps only the rows for the number asked about', () => {
  const aa = parseFlightAware(fixtures.flightaware_AA1304_with_codeshares, 'AA 1304', TZ)
  assert.equal(aa.length, 1)
  assert.equal(aa[0].operatingFlightNumber, null)
  const ba = parseFlightAware(fixtures.flightaware_AA1304_with_codeshares, 'BA 4319', TZ)
  assert.equal(ba.length, 1)
  assert.equal(ba[0].operatingFlightNumber, 'AA 1304')
})

test('parseFlightAware skips airports with no known time zone', () => {
  assert.deepEqual(parseFlightAware(fixtures.flightaware_B6939, 'B6 939', { SJD: 'America/Mazatlan' }), [])
})

test('pickLeg takes the leg into Cabo for arrivals and out of it for departures', () => {
  const legs = parseOag(fixtures['oag_AA1304_2026-12-09'])
  assert.equal(pickLeg(legs, 'ARRIVAL', '2026-12-09')?.origin, 'DFW')
  assert.equal(pickLeg(legs, 'DEPARTURE', '2026-12-09')?.origin, 'SJD')
  assert.equal(pickLeg(legs, 'DEPARTURE', '2026-12-10'), null)
})

test('pickLeg matches a red-eye arrival by its landing date', () => {
  const redEye = leg({ origin: 'JFK', departDate: '2026-12-08', departTime: '23:30', arriveDate: '2026-12-09', arriveTime: '04:10' })
  assert.equal(pickLeg([redEye], 'ARRIVAL', '2026-12-09'), redEye)
  assert.equal(pickLeg([redEye], 'ARRIVAL', '2026-12-10'), null)
})

test('pickLeg ignores flights that never touch Cabo (a mistyped number)', () => {
  assert.equal(pickLeg([leg({ destination: 'SEA' })], 'ARRIVAL', '2026-12-09'), null)
})

test('combineAnswers: both agree, or FlightAware was not asked', () => {
  assert.deepEqual(pick(combineAnswers({ leg: leg() }, { leg: leg() })), ['FOUND', 'OAG', 'AGREES'])
  assert.deepEqual(pick(combineAnswers({ leg: leg() }, 'SKIPPED')), ['FOUND', 'OAG', 'SKIPPED'])
})

test('combineAnswers: a disagreement keeps OAG’s times and says what FlightAware had', () => {
  const r = combineAnswers({ leg: leg() }, { leg: leg({ arriveTime: '11:08' }) })
  assert.deepEqual(pick(r), ['MISMATCH', 'OAG', 'DISAGREES'])
  assert.equal(r.leg?.arriveTime, '10:53')
  assert.match(r.note ?? '', /11:08/)
})

test('combineAnswers: a FlightAware failure is recorded, not mistaken for agreement', () => {
  const failed = combineAnswers({ leg: leg() }, { leg: null, error: 'Rate limited' })
  assert.deepEqual(pick(failed), ['FOUND', 'OAG', 'FAILED'])
  assert.match(failed.note ?? '', /Rate limited/)
  assert.equal(combineAnswers({ leg: leg() }, { leg: null }).crossCheck, 'NO_DATA')
})

test('combineAnswers: FlightAware fills in when OAG has nothing or fails', () => {
  assert.deepEqual(pick(combineAnswers({ leg: null }, { leg: leg() })), ['FOUND', 'FLIGHTAWARE', 'SKIPPED'])
  assert.match(combineAnswers({ leg: null, error: 'HTTP 500' }, { leg: leg() }).note ?? '', /OAG: HTTP 500/)
})

test('combineAnswers: nothing found vs. nobody answered', () => {
  assert.equal(combineAnswers({ leg: null }, { leg: null }).status, 'NOT_FOUND')
  assert.equal(combineAnswers({ leg: null }, { leg: null, error: 'Rate limited' }).status, 'ERROR')
  assert.equal(combineAnswers({ leg: null, error: 'x' }, { leg: null, error: 'y' }).status, 'ERROR')
})
