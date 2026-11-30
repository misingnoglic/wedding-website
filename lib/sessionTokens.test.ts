import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  generateSessionToken,
  isLegacyCookieAllowed,
  isValidSessionToken,
  LEGACY_COOKIE_CUTOFF,
  shouldTouchLastSeen,
} from './sessionTokens'

describe('sessionTokens', () => {
  it('generates opaque random base64url tokens of sufficient entropy', () => {
    const a = generateSessionToken()
    const b = generateSessionToken()
    assert.notEqual(a, b)
    assert.equal(isValidSessionToken(a), true)
    assert.equal(isValidSessionToken(b), true)
    assert.ok(a.length >= 43)
  })

  it('rejects short or malformed tokens', () => {
    assert.equal(isValidSessionToken(null), false)
    assert.equal(isValidSessionToken(undefined), false)
    assert.equal(isValidSessionToken(''), false)
    assert.equal(isValidSessionToken('cm1234567890'), false) // cuid-sized too short
    assert.equal(isValidSessionToken('has spaces '.repeat(5)), false)
  })

  it('enforces the legacy cookie upgrade cutoff date', () => {
    const before = new Date(LEGACY_COOKIE_CUTOFF.getTime() - 1000)
    const at = new Date(LEGACY_COOKIE_CUTOFF.getTime())
    const after = new Date(LEGACY_COOKIE_CUTOFF.getTime() + 1000)
    assert.equal(isLegacyCookieAllowed(before), true)
    assert.equal(isLegacyCookieAllowed(at), false)
    assert.equal(isLegacyCookieAllowed(after), false)
  })

  it('throttles lastSeenAt updates to every 15 minutes', () => {
    const now = new Date('2026-12-12T20:00:00Z')
    assert.equal(shouldTouchLastSeen(new Date('2026-12-12T19:50:00Z'), now), false)
    assert.equal(shouldTouchLastSeen(new Date('2026-12-12T19:45:00Z'), now), true)
    assert.equal(shouldTouchLastSeen(new Date('2026-12-12T18:00:00Z'), now), true)
  })
})
