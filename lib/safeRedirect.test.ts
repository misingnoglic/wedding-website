import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeRedirectPath } from './safeRedirect'

test('safeRedirectPath keeps paths on this site', () => {
  for (const path of ['/', '/feed', '/feed/posts/abc?photo=2#comments', '/login?redirect=/account', '/login?redirect=%2Ffeed%2Factivity']) {
    assert.equal(safeRedirectPath(path, '/rsvp'), path)
  }
})

test('safeRedirectPath rejects targets on other sites', () => {
  for (const target of [
    'https://evil.com',
    'javascript:alert(1)',
    '//evil.com',
    '///evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/.//evil.com',
    '/x/..//evil.com',
    '//',
  ]) {
    assert.equal(safeRedirectPath(target, '/rsvp'), '/rsvp', JSON.stringify(target))
  }
})

test('safeRedirectPath falls back when the target is missing or not a string', () => {
  for (const target of [undefined, null, '', 'feed', ['/feed', '//evil.com']]) {
    assert.equal(safeRedirectPath(target, '/login'), '/login')
  }
})
