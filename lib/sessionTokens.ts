import crypto from 'node:crypto'

export const SESSION_COOKIE = 'wedding_session'
export const LEGACY_FAMILY_COOKIE = 'rsvp_family_id'
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 365 // 1 year
export const LAST_SEEN_THROTTLE_MS = 15 * 60 * 1000 // 15 minutes

// Legacy raw family-ID cookies stop auto-upgrading after this date.
export const LEGACY_COOKIE_CUTOFF = new Date('2027-01-15T00:00:00Z')

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url')
}

export function isValidSessionToken(token: string | undefined | null): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(token)
}

export function isLegacyCookieAllowed(now: Date = new Date()): boolean {
  return now.getTime() < LEGACY_COOKIE_CUTOFF.getTime()
}

export function shouldTouchLastSeen(lastSeenAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - lastSeenAt.getTime() >= LAST_SEEN_THROTTLE_MS
}

export function sessionCookieOptions(isProd: boolean = process.env.NODE_ENV === 'production') {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: '/',
  }
}
