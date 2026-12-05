import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { canViewAdmin, isFullAdmin, parseAdminRole } from './adminRole'

describe('adminRole helpers', () => {
  it('identifies full admins strictly', () => {
    assert.equal(isFullAdmin('FULL'), true)
    assert.equal(isFullAdmin('READ_ONLY'), false)
    assert.equal(isFullAdmin('NONE'), false)
    assert.equal(isFullAdmin(null), false)
    assert.equal(isFullAdmin(undefined), false)
  })

  it('allows both FULL and READ_ONLY to view admin', () => {
    assert.equal(canViewAdmin('FULL'), true)
    assert.equal(canViewAdmin('READ_ONLY'), true)
    assert.equal(canViewAdmin('NONE'), false)
    assert.equal(canViewAdmin(null), false)
    assert.equal(canViewAdmin(undefined), false)
  })

  it('parses valid roles and defaults invalid inputs to NONE', () => {
    assert.equal(parseAdminRole('FULL'), 'FULL')
    assert.equal(parseAdminRole('READ_ONLY'), 'READ_ONLY')
    assert.equal(parseAdminRole('NONE'), 'NONE')
    assert.equal(parseAdminRole('ADMIN'), 'NONE')
    assert.equal(parseAdminRole('true'), 'NONE')
    assert.equal(parseAdminRole(null), 'NONE')
    assert.equal(parseAdminRole(undefined), 'NONE')
  })
})
