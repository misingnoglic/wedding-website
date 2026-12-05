import { cookies } from 'next/headers'
import { redirect, notFound } from 'next/navigation'
import { db } from '@/lib/db'
import { type AdminRole, canViewAdmin, isFullAdmin } from '@/lib/adminRole'
import {
  generateSessionToken,
  isLegacyCookieAllowed,
  isValidSessionToken,
  LEGACY_FAMILY_COOKIE,
  SESSION_COOKIE,
  sessionCookieOptions,
  shouldTouchLastSeen,
} from '@/lib/sessionTokens'

export interface SessionIdentity {
  token: string | null
  familyId: string
  adminRole: AdminRole
  /** True only for FULL admins (write access + moderation + impersonation). */
  isAdmin: boolean
  /** True for both FULL and READ_ONLY admins (read-only access to /admin views). */
  canViewAdmin: boolean
  guestId: string | null
  impersonatedByFamilyId: string | null
}

async function tryUpgradeLegacyCookie(familyId: string): Promise<string | null> {
  const cookieStore = await cookies()
  const token = generateSessionToken()

  // 1. Check whether cookies are mutable in this execution context (Server Components throw here
  //    before any DB write).
  try {
    cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions())
  } catch {
    return null
  }

  // 2. Persist the Session row BEFORE deleting the legacy cookie; if the DB write fails,
  //    roll back the new cookie and leave rsvp_family_id untouched so the guest stays logged in.
  try {
    await db.session.create({
      data: {
        token,
        familyId,
      },
    })
    cookieStore.delete(LEGACY_FAMILY_COOKIE)
    return token
  } catch {
    try {
      cookieStore.delete(SESSION_COOKIE)
    } catch {}
    return null
  }
}

export async function createSession(
  familyId: string,
  options?: { guestId?: string | null; impersonatedByFamilyId?: string | null }
): Promise<string> {
  const cookieStore = await cookies()
  // Clean up any prior session on this browser so logging in / impersonating rotates tokens cleanly.
  const previousToken = cookieStore.get(SESSION_COOKIE)?.value
  if (isValidSessionToken(previousToken)) {
    await db.session.deleteMany({ where: { token: previousToken } }).catch(() => {})
  }

  const token = generateSessionToken()
  await db.session.create({
    data: {
      token,
      familyId,
      guestId: options?.guestId ?? null,
      impersonatedByFamilyId: options?.impersonatedByFamilyId ?? null,
    },
  })

  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions())
  cookieStore.delete(LEGACY_FAMILY_COOKIE)
  return token
}

export async function deleteCurrentSession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE)?.value
  if (isValidSessionToken(token)) {
    await db.session.deleteMany({ where: { token } }).catch(() => {})
  }
  cookieStore.delete(SESSION_COOKIE)
  cookieStore.delete(LEGACY_FAMILY_COOKIE)
}

export async function getOptionalSessionIdentity(): Promise<SessionIdentity | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE)?.value

  if (isValidSessionToken(token)) {
    try {
      const session = await db.session.findUnique({
        where: { token },
        select: {
          token: true,
          familyId: true,
          guestId: true,
          impersonatedByFamilyId: true,
          lastSeenAt: true,
          family: { select: { adminRole: true } },
        },
      })
      if (session) {
        if (shouldTouchLastSeen(session.lastSeenAt)) {
          db.session
            .update({ where: { token: session.token }, data: { lastSeenAt: new Date() } })
            .catch(() => {})
        }
        return {
          token: session.token,
          familyId: session.familyId,
          adminRole: session.family.adminRole,
          isAdmin: isFullAdmin(session.family.adminRole),
          canViewAdmin: canViewAdmin(session.family.adminRole),
          guestId: session.guestId,
          impersonatedByFamilyId: session.impersonatedByFamilyId,
        }
      }
    } catch (error) {
      console.error('Failed to fetch session identity:', error)
      return null
    }
  }

  if (!isLegacyCookieAllowed()) {
    return null
  }

  const legacyFamilyId = cookieStore.get(LEGACY_FAMILY_COOKIE)?.value
  if (!legacyFamilyId) {
    return null
  }

  try {
    const family = await db.family.findUnique({
      where: { id: legacyFamilyId },
      select: { id: true, adminRole: true },
    })
    if (!family) return null

    const upgradedToken = await tryUpgradeLegacyCookie(family.id)
    return {
      token: upgradedToken,
      familyId: family.id,
      adminRole: family.adminRole,
      isAdmin: isFullAdmin(family.adminRole),
      canViewAdmin: canViewAdmin(family.adminRole),
      guestId: null,
      impersonatedByFamilyId: null,
    }
  } catch (error) {
    console.error('Failed to resolve legacy family cookie:', error)
    return null
  }
}

export async function getOptionalSession() {
  const identity = await getOptionalSessionIdentity()
  if (!identity) return null

  try {
    const family = await db.family.findUnique({
      where: { id: identity.familyId },
      include: {
        guests: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    })
    if (!family) return null

    return {
      token: identity.token,
      guestId: identity.guestId,
      impersonatedByFamilyId: identity.impersonatedByFamilyId,
      family,
    }
  } catch (error) {
    console.error('Failed to fetch authenticated session:', error)
    return null
  }
}

export async function setSessionGuest(guestId: string): Promise<{ ok: true } | { error: string }> {
  const session = await getOptionalSession()
  if (!session) return { error: 'Not authenticated' }

  const belongs = session.family.guests.some((g) => g.id === guestId)
  if (!belongs) return { error: 'Guest does not belong to this family' }

  if (!session.token) {
    await createSession(session.family.id, {
      guestId,
      impersonatedByFamilyId: session.impersonatedByFamilyId,
    })
    return { ok: true }
  }

  await db.session.update({
    where: { token: session.token },
    data: { guestId, lastSeenAt: new Date() },
  })
  return { ok: true }
}

export async function getOptionalAuthenticatedFamily() {
  const session = await getOptionalSession()
  return session?.family ?? null
}

export async function isAdminSession() {
  const identity = await getOptionalSessionIdentity()
  return identity?.isAdmin ?? false
}

export async function canViewAdminSession() {
  const identity = await getOptionalSessionIdentity()
  return identity?.canViewAdmin ?? false
}

export async function getAuthenticatedFamily(redirectPath: string = '/rsvp') {
  const family = await getOptionalAuthenticatedFamily()

  if (!family) {
    const encodedRedirect = encodeURIComponent(redirectPath)
    redirect(`/login?redirect=${encodedRedirect}`)
  }

  return family
}

/**
 * Requires FULL admin privileges (write access, mutations, impersonation).
 * Fail-closed: READ_ONLY admins trigger notFound().
 */
export async function getAuthenticatedAdmin() {
  const family = await getOptionalAuthenticatedFamily()

  if (!family || !isFullAdmin(family.adminRole)) {
    notFound()
  }

  return family
}

/**
 * Allows both FULL and READ_ONLY admins (read-only pages and read-only actions).
 */
export async function getAuthenticatedAdminViewer() {
  const family = await getOptionalAuthenticatedFamily()

  if (!family || !canViewAdmin(family.adminRole)) {
    notFound()
  }

  return family
}
