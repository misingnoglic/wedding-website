import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLEAR_FACE_MIN_QUALITY, parsePeopleFilter, peopleMediaWhere } from './feedPeopleFilter'

const parse = (qs: string) => parsePeopleFilter(new URLSearchParams(qs))
const clearFace = { is: { qualityScore: { gte: CLEAR_FACE_MIN_QUALITY }, qualityReason: null } }

test('no people selected means no filter, whatever the other options say', () => {
  assert.equal(peopleMediaWhere(parse('match=all&clear=1')), null)
})

test('matches any selected person by default', () => {
  assert.deepEqual(peopleMediaWhere(parse('tagged=a,b')), {
    tags: { some: { guestId: { in: ['a', 'b'] } } },
  })
})

test('match=all needs every person in the photo', () => {
  assert.deepEqual(peopleMediaWhere(parse('tagged=a,b&match=all')), {
    AND: [{ tags: { some: { guestId: 'a' } } }, { tags: { some: { guestId: 'b' } } }],
  })
})

test('clear=1 applies to the selected people, not just anyone in the photo', () => {
  assert.deepEqual(peopleMediaWhere(parse('tagged=a,b&clear=1')), {
    tags: { some: { guestId: { in: ['a', 'b'] }, face: clearFace } },
  })
  assert.deepEqual(peopleMediaWhere(parse('tagged=a,b&match=all&clear=1')), {
    AND: [
      { tags: { some: { guestId: 'a', face: clearFace } } },
      { tags: { some: { guestId: 'b', face: clearFace } } },
    ],
  })
})
