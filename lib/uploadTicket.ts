import crypto from 'node:crypto'

const UPLOAD_TICKET_TTL_MS = 2 * 60 * 60 * 1000 // 2 hours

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
      e: exp,
    })
  ).toString('base64url')

  const sig = crypto
    .createHmac('sha256', getTicketSecret())
    .update(payload)
    .digest('base64url')

  return `${payload}.${sig}`
}

export function verifyUploadTicket(
  ticket: unknown,
  expected: { familyId: string; mediaId: string; r2Key: string; kind?: string },
  nowMs: number = Date.now()
): boolean {
  if (typeof ticket !== 'string') return false
  const parts = ticket.split('.')
  if (parts.length !== 2) return false
  const [payload, sig] = parts
  if (!payload || !sig) return false

  let expectedSig: string
  try {
    expectedSig = crypto
      .createHmac('sha256', getTicketSecret())
      .update(payload)
      .digest('base64url')
  } catch {
    return false
  }

  const sigBuf = Buffer.from(sig)
  const expectedBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false
  }

  let parsed: { f?: unknown; m?: unknown; k?: unknown; t?: unknown; e?: unknown }
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return false
  }

  if (typeof parsed.e !== 'number' || parsed.e < nowMs) return false
  if (parsed.f !== expected.familyId) return false
  if (parsed.m !== expected.mediaId) return false
  if (parsed.k !== expected.r2Key) return false
  if (expected.kind && parsed.t !== expected.kind) return false

  return true
}
