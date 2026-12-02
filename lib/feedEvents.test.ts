import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { guessWeddingEvent, inferExtensionFromMimeOrName } from './feedEvents'

describe('guessWeddingEvent', () => {
  it('maps Cabo local dates to Welcome, Wedding, after-party, or null outside event times', () => {
    // Dec 10 6:00 PM Cabo (UTC-7) = Dec 11 01:00 UTC
    assert.equal(guessWeddingEvent('2026-12-11T01:00:00Z'), 'WELCOME')
    // Dec 11 7:30 PM Cabo (non-public event day) = null
    assert.equal(guessWeddingEvent('2026-12-12T02:30:00Z'), null)
    // Dec 12 4:00 PM Cabo = Dec 12 23:00 UTC
    assert.equal(guessWeddingEvent('2026-12-12T23:00:00Z'), 'WEDDING')
    // Dec 13 2:00 AM Cabo (after-party) = Dec 13 09:00 UTC
    assert.equal(guessWeddingEvent('2026-12-13T09:00:00Z'), 'WEDDING')
    // Dec 13 10:00 AM Cabo (outside event times) = null
    assert.equal(guessWeddingEvent('2026-12-13T17:00:00Z'), null)
    assert.equal(guessWeddingEvent(null), null)
  })

  it('infers clean file extensions from mime or filename', () => {
    assert.equal(inferExtensionFromMimeOrName('image/jpeg', 'IMG_1234.HEIC'), 'jpg')
    assert.equal(inferExtensionFromMimeOrName('image/heic', 'IMG_1234.HEIC'), 'heic')
    assert.equal(inferExtensionFromMimeOrName('', 'photo.JPEG'), 'jpg')
    assert.equal(inferExtensionFromMimeOrName('video/quicktime', 'clip.mov'), 'mov')
  })
})
