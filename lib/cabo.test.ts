import { test } from 'node:test'
import assert from 'node:assert/strict'
import { utcToLocal } from './cabo'

test('utcToLocal', () => {
  assert.deepEqual(utcToLocal('2026-12-09T17:53:00Z', 'America/Mazatlan'), { date: '2026-12-09', time: '10:53' })
  assert.deepEqual(utcToLocal('2026-12-10T02:30:00Z', 'America/Los_Angeles'), { date: '2026-12-09', time: '18:30' })
})
