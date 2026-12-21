import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateGuestPhotoStats } from './smsPhotoStats'

test('aggregateGuestPhotoStats sums uploads per guest and per party', () => {
  const stats = aggregateGuestPhotoStats(
    [
      { postedByGuestId: 'ana', familyId: 'lopez', mediaCount: 3 },
      { postedByGuestId: 'ana', familyId: 'lopez', mediaCount: 2 },
      { postedByGuestId: 'ben', familyId: 'lopez', mediaCount: 4 },
      { postedByGuestId: 'carl', familyId: 'smith', mediaCount: 0 },
    ],
    []
  )

  assert.equal(stats.picsUploadedByGuest.get('ana'), 5)
  assert.equal(stats.picsUploadedByGuest.get('ben'), 4)
  assert.equal(stats.picsUploadedByGuest.get('carl'), undefined)
  assert.equal(stats.partyPicsUploadedByFamily.get('lopez'), 9)
  assert.equal(stats.partyPicsUploadedByFamily.get('smith'), undefined)
})

test('aggregateGuestPhotoStats deduplicates tagged media per party and per guest', () => {
  const stats = aggregateGuestPhotoStats(
    [],
    [
      // Ana and Ben are both tagged in m1 — should count as 1 party pic, not 2
      { mediaId: 'm1', guestId: 'ana', familyId: 'lopez' },
      { mediaId: 'm1', guestId: 'ben', familyId: 'lopez' },
      // Only Ana is tagged in m2
      { mediaId: 'm2', guestId: 'ana', familyId: 'lopez' },
      // Only Ben is tagged in m3
      { mediaId: 'm3', guestId: 'ben', familyId: 'lopez' },
      // Carl from another family is also tagged in m1
      { mediaId: 'm1', guestId: 'carl', familyId: 'smith' },
    ]
  )

  assert.equal(stats.picsTaggedByGuest.get('ana'), 2)
  assert.equal(stats.picsTaggedByGuest.get('ben'), 2)
  assert.equal(stats.partyPicsTaggedByFamily.get('lopez'), 3)
  assert.equal(stats.picsTaggedByGuest.get('carl'), 1)
  assert.equal(stats.partyPicsTaggedByFamily.get('smith'), 1)
})
