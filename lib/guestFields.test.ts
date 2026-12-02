import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatTitle,
  isCompleteFlightNumber,
  joinDietary,
  normalizeDietaryRestrictions,
  normalizeEmail,
  normalizeFlightDate,
  normalizeFlightNumber,
  normalizeHotelName,
  splitFlightNumber,
  normalizeSongRequests,
  normalizeTitle,
  parseRsvpAnswer,
  splitDietary,
  typedFlightNumbers,
} from './guestFields'

test('parseRsvpAnswer', () => {
  assert.equal(parseRsvpAnswer('true'), true)
  assert.equal(parseRsvpAnswer('false'), false)
  assert.equal(parseRsvpAnswer(''), null)
  assert.equal(parseRsvpAnswer(null), null)
})

test('normalizeTitle and formatTitle', () => {
  assert.equal(normalizeTitle(' Dr '), 'Dr')
  assert.equal(normalizeTitle('None'), null)
  assert.equal(normalizeTitle(''), null)
  assert.equal(formatTitle('Dr'), 'Dr.')
  assert.equal(formatTitle('Mrs.'), 'Mrs.')
  assert.equal(formatTitle('Miss'), 'Miss')
  assert.equal(formatTitle('None'), '')
  assert.equal(formatTitle(null), '')
})

test('normalizeEmail', () => {
  assert.equal(normalizeEmail('  Ana@Example.COM '), 'ana@example.com')
  assert.equal(normalizeEmail('  '), null)
})

test('splitFlightNumber', () => {
  assert.deepEqual(splitFlightNumber('AA 1304'), { carrier: 'AA', number: '1304' })
  assert.deepEqual(splitFlightNumber('b6 0939'), { carrier: 'B6', number: '939' })
  assert.deepEqual(splitFlightNumber('Y4 3100'), { carrier: 'Y4', number: '3100' })
  assert.equal(splitFlightNumber('the blue one'), null)
})

test('isCompleteFlightNumber: an airline code plus digits', () => {
  for (const n of ['AS 1326', 'B6 939', 'Y4 3100']) assert.equal(isCompleteFlightNumber(n), true, n)
  for (const n of [null, '', 'AS', 'A', '1326', 'AS 13261', 'THE BLUE ONE']) assert.equal(isCompleteFlightNumber(n), false, String(n))
})

test('normalizeFlightNumber', () => {
  assert.equal(normalizeFlightNumber('aa1234'), 'AA 1234')
  assert.equal(normalizeFlightNumber('American Airlines #1234'), 'AA 1234')
  assert.equal(normalizeFlightNumber('flight b6 939'), 'B6 939')
  assert.equal(normalizeFlightNumber('jetblue 939'), 'B6 939')
  assert.equal(normalizeFlightNumber('B 6938'), 'B6 938')
  assert.equal(normalizeFlightNumber('aa-1304'), 'AA 1304')
  assert.equal(normalizeFlightNumber('B6 0938'), 'B6 938')
  assert.equal(normalizeFlightNumber('AAL 1304'), 'AAL 1304')
  assert.equal(normalizeFlightNumber('1234'), '1234')
  assert.equal(normalizeFlightNumber('ask your  sister'), 'ASK YOUR SISTER')
  assert.equal(normalizeFlightNumber(' '), null)
})

test('normalizeFlightDate keeps dates only with a flight', () => {
  assert.equal(normalizeFlightDate('2026-12-10', 'AA 1234'), '2026-12-10')
  assert.equal(normalizeFlightDate('2026-12-10', null), null)
})

test('normalizeHotelName', () => {
  assert.equal(normalizeHotelName('the cape, a thompson hotel'), 'The Cape')
  assert.equal(normalizeHotelName('sun rock'), 'Sunrock Hotel')
  assert.equal(normalizeHotelName('VRBO'), 'Airbnb / Villa')
  assert.equal(normalizeHotelName('My aunt’s house'), 'My aunt’s house')
  assert.equal(normalizeHotelName(''), null)
})

test('normalizeDietaryRestrictions maps onto the RSVP options', () => {
  assert.equal(normalizeDietaryRestrictions('Gluten Free'), 'Gluten Free (Celiac)')
  assert.equal(normalizeDietaryRestrictions('gf'), 'Gluten Free (Celiac)')
  assert.equal(normalizeDietaryRestrictions('Gluten Free (Celiac)'), 'Gluten Free (Celiac)')
  assert.equal(normalizeDietaryRestrictions('kosher'), 'Kosher (Certified)')
  assert.equal(normalizeDietaryRestrictions('Kids Meal'), 'Kids')
  assert.equal(normalizeDietaryRestrictions('n/a'), null)
  assert.equal(normalizeDietaryRestrictions('Vegetarian, Nut Allergy'), 'Vegetarian, Nut Allergy')
})

test('splitDietary and joinDietary round-trip', () => {
  assert.deepEqual(splitDietary(null), { type: 'None', text: '' })
  assert.deepEqual(splitDietary('Gluten Free'), { type: 'Gluten Free (Celiac)', text: '' })
  assert.deepEqual(splitDietary('Shellfish allergy'), { type: 'Other', text: 'Shellfish allergy' })
  assert.equal(joinDietary('None', ''), '')
  assert.equal(joinDietary('Vegan', ''), 'Vegan')
  assert.equal(joinDietary('Other', 'Shellfish allergy'), 'Shellfish allergy')
})

test('normalizeSongRequests strips wrapping quotes', () => {
  assert.equal(normalizeSongRequests('"September"'), 'September')
  assert.equal(normalizeSongRequests('  '), null)
})

test('typedFlightNumbers: the drafts of the given guests, normalized, with a cleared field as empty', () => {
  const drafts = { arrivalFlightNumber_amy: 'dl595', departureFlightNumber_amy: undefined, departureFlightNumber_ben: ' ', arrivalFlightNumber_cleo: 'AS 1326' }
  assert.deepEqual(typedFlightNumbers(drafts, ['amy', 'ben']), [
    { guestId: 'amy', field: 'arrivalFlightNumber', value: 'DL 595' },
    { guestId: 'ben', field: 'departureFlightNumber', value: '' },
  ])
  assert.deepEqual(typedFlightNumbers({}, ['amy']), [])
})
