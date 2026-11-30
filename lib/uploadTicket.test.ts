import assert from 'node:assert/strict'
import test from 'node:test'
import { signUploadTicket, verifyUploadTicket } from './uploadTicket'

process.env.UPLOAD_TICKET_SECRET = 'test-secret-for-upload-ticket-unit-tests'

test('signUploadTicket and verifyUploadTicket accept matching claims', () => {
  const now = 1_700_000_000_000
  const ticket = signUploadTicket(
    {
      familyId: 'fam_1',
      mediaId: 'm_abc123',
      r2Key: 'media/m_abc123/original.jpg',
      kind: 'photo',
    },
    now
  )

  assert.equal(
    verifyUploadTicket(
      ticket,
      {
        familyId: 'fam_1',
        mediaId: 'm_abc123',
        r2Key: 'media/m_abc123/original.jpg',
        kind: 'photo',
      },
      now + 60_000
    ),
    true
  )
})

test('verifyUploadTicket rejects cross-family, tampered key, and expired tickets', () => {
  const now = 1_700_000_000_000
  const ticket = signUploadTicket(
    {
      familyId: 'fam_1',
      mediaId: 'm_abc123',
      r2Key: 'media/m_abc123/original.jpg',
      kind: 'photo',
    },
    now
  )

  // Different family trying to steal another guest's media
  assert.equal(
    verifyUploadTicket(
      ticket,
      {
        familyId: 'fam_2',
        mediaId: 'm_abc123',
        r2Key: 'media/m_abc123/original.jpg',
      },
      now + 1000
    ),
    false
  )

  // Swapped r2Key
  assert.equal(
    verifyUploadTicket(
      ticket,
      {
        familyId: 'fam_1',
        mediaId: 'm_abc123',
        r2Key: 'media/m_other/original.jpg',
      },
      now + 1000
    ),
    false
  )

  // Expired (> 2 hours)
  assert.equal(
    verifyUploadTicket(
      ticket,
      {
        familyId: 'fam_1',
        mediaId: 'm_abc123',
        r2Key: 'media/m_abc123/original.jpg',
      },
      now + 3 * 60 * 60 * 1000
    ),
    false
  )
})
