import crypto from 'node:crypto'

const UPLOAD_TICKET_TTL_MS = 12 * 60 * 60 * 1000 // 12 hours (covers long mixed video+photo batches)

function getTicketSecret(): string {
  const secret =
    process.env.UPLOAD_TICKET_SECRET ||
    process.env.R2_SECRET_ACCESS_KEY ||
    process.env.DATABASE_URL
  if (!secret) {
    throw new Error('Missing server secret for upload tickets')
  }
  return secret
}

export interface UploadTicketClaims {
  familyId: string
  mediaId: string
  r2Key: string
  kind: string
  uploadId?: string
  muxAssetId?: string | null
  muxPlaybackId?: string | null
}

export interface VerifiedUploadTicket {
  familyId: string
  mediaId: string
  r2Key: string
  kind: string
  uploadId: string | null
  muxAssetId: string | null
  muxPlaybackId: string | null
}

export function signUploadTicket(
  claims: UploadTicketClaims,
  nowMs: number = Date.now()
): string {
  const exp = nowMs + UPLOAD_TICKET_TTL_MS
  const payload = Buffer.from(
    JSON.stringify({
      f: claims.familyId,
      m: claims.mediaId,
      k: claims.r2Key,
      t: claims.kind,
      ...(claims.uploadId ? { u: claims.uploadId } : {}),
      ...(claims.muxAssetId ? { ma: claims.muxAssetId } : {}),
      ...(claims.muxPlaybackId ? { mp: claims.muxPlaybackId } : {}),
      e: exp,
    })
  ).toString('base64url')

  const sig = crypto
    .createHmac('sha256', getTicketSecret())
    .update(payload)
    .digest('base64url')

  return `${payload}.${sig}`
}

export function parseAndVerifyUploadTicket(
  ticket: unknown,
  expected: {
    familyId: string
    mediaId: string
    r2Key: string
    kind?: string
    uploadId?: string
  },
  nowMs: number = Date.now()
): VerifiedUploadTicket | null {
  if (typeof ticket !== 'string') return null
  const parts = ticket.split('.')
  if (parts.length !== 2) return null
  const [payload, sig] = parts
  if (!payload || !sig) return null

  let expectedSig: string
  try {
    expectedSig = crypto
      .createHmac('sha256', getTicketSecret())
      .update(payload)
      .digest('base64url')
  } catch {
    return null
  }

  const sigBuf = Buffer.from(sig)
  const expectedBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null
  }

  let parsed: {
    f?: unknown
    m?: unknown
    k?: unknown
    t?: unknown
    u?: unknown
    ma?: unknown
    mp?: unknown
    e?: unknown
  }
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return null
  }

  if (typeof parsed.e !== 'number' || parsed.e < nowMs) return null
  if (parsed.f !== expected.familyId) return null
  if (parsed.m !== expected.mediaId) return null
  if (parsed.k !== expected.r2Key) return null
  if (typeof parsed.t !== 'string') return null
  if (expected.kind && parsed.t !== expected.kind) return null
  if (expected.uploadId && parsed.u !== expected.uploadId) return null

  return {
    familyId: parsed.f,
    mediaId: parsed.m,
    r2Key: parsed.k,
    kind: parsed.t,
    uploadId: typeof parsed.u === 'string' ? parsed.u : null,
    muxAssetId: typeof parsed.ma === 'string' ? parsed.ma : null,
    muxPlaybackId: typeof parsed.mp === 'string' ? parsed.mp : null,
  }
}

export function verifyUploadTicket(
  ticket: unknown,
  expected: {
    familyId: string
    mediaId: string
    r2Key: string
    kind?: string
    uploadId?: string
  },
  nowMs: number = Date.now()
): boolean {
  return parseAndVerifyUploadTicket(ticket, expected, nowMs) !== null
}
