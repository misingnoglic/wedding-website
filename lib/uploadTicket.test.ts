import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAndVerifyUploadTicket, signUploadTicket, verifyUploadTicket } from './uploadTicket'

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

  // Expired (> 12 hours)
  assert.equal(
    verifyUploadTicket(
      ticket,
      {
        familyId: 'fam_1',
        mediaId: 'm_abc123',
        r2Key: 'media/m_abc123/original.jpg',
      },
      now + 13 * 60 * 60 * 1000
    ),
    false
  )
})

test('parseAndVerifyUploadTicket binds multipart uploadId and Mux asset/playback IDs', () => {
  const now = 1_700_000_000_000
  const mpTicket = signUploadTicket(
    {
      familyId: 'fam_1',
      mediaId: 'v_123',
      r2Key: 'media/v_123/original.mp4',
      kind: 'video_multipart',
      uploadId: 'up_abc',
    },
    now
  )

  assert.equal(
    verifyUploadTicket(
      mpTicket,
      {
        familyId: 'fam_1',
        mediaId: 'v_123',
        r2Key: 'media/v_123/original.mp4',
        kind: 'video_multipart',
        uploadId: 'up_abc',
      },
      now + 1000
    ),
    true
  )
  assert.equal(
    verifyUploadTicket(
      mpTicket,
      {
        familyId: 'fam_1',
        mediaId: 'v_123',
        r2Key: 'media/v_123/original.mp4',
        kind: 'video_multipart',
        uploadId: 'up_wrong',
      },
      now + 1000
    ),
    false
  )

  const videoTicket = signUploadTicket(
    {
      familyId: 'fam_1',
      mediaId: 'v_123',
      r2Key: 'media/v_123/original.mp4',
      kind: 'video',
      muxAssetId: 'asset_99',
      muxPlaybackId: 'play_99',
    },
    now
  )
  const parsed = parseAndVerifyUploadTicket(
    videoTicket,
    { familyId: 'fam_1', mediaId: 'v_123', r2Key: 'media/v_123/original.mp4' },
    now + 1000
  )
  assert.equal(parsed?.kind, 'video')
  assert.equal(parsed?.muxAssetId, 'asset_99')
  assert.equal(parsed?.muxPlaybackId, 'play_99')
})
