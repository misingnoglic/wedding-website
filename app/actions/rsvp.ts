'use server'

import { cookies, headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { logAuditEvent } from '@/lib/audit'
import { linkGuestFlights, lookUpFlightsAfterResponse } from '@/lib/flightData'
import { flightLinksStale } from '@/lib/flights'
import { formatPhoneNumber } from '@/lib/phone'
import {
  normalizeDietaryRestrictions,
  normalizeEmail,
  normalizeFlightDate,
  normalizeFlightNumber,
  normalizeHotelName,
  normalizeSongRequests,
  normalizeTitle,
  parseRsvpAnswer,
} from '@/lib/guestFields'
import { sendAdminPushNotification } from '@/lib/push'
import { closestCode, IMPERSONATION_COOKIE } from '@/lib/analytics'
import { getRequestContext, linkVisitorToFamily, recordServerEvent } from '@/lib/analyticsServer'
import { Redis } from '@upstash/redis'
import { Ratelimit } from '@upstash/ratelimit'

const redisUrl = process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN

let ratelimit15m: Ratelimit | null = null
let ratelimit1h: Ratelimit | null = null

if (redisUrl && redisToken) {
  const redis = new Redis({ url: redisUrl, token: redisToken })
  ratelimit15m = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, '15 m'),
    analytics: true,
    prefix: '@upstash/ratelimit/15m',
  })
  ratelimit1h = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, '1 h'),
    analytics: true,
    prefix: '@upstash/ratelimit/1h',
  })
}

export async function loginFamily(prevState: unknown, formData: FormData) {
  const password = formData.get('password') as string
  const rawRedirectUrl = formData.get('redirectUrl') as string | null
  const redirectUrl = (rawRedirectUrl && rawRedirectUrl.startsWith('/')) ? rawRedirectUrl : '/rsvp'

  if (!password) {
    return { error: 'Please enter a password' }
  }

  // Who is trying (device, current cookie), captured before the login changes anything
  const analyticsCtx = await getRequestContext()
  const attemptPath = redirectUrl

  if (ratelimit15m && ratelimit1h) {
    const headersList = await headers()
    const ip = headersList.get('x-forwarded-for') || headersList.get('x-real-ip') || '127.0.0.1'
    
    // Check 1h limit
    const res1h = await ratelimit1h.limit(`login_attempt_${ip}`)
    if (!res1h.success) {
      const resetDate = new Date(res1h.reset)
      const diffMinutes = Math.ceil((resetDate.getTime() - Date.now()) / (1000 * 60))
      const hours = Math.floor(diffMinutes / 60)
      const mins = diffMinutes % 60
      after(() => recordServerEvent(analyticsCtx, { type: 'login_rate_limited', label: password.slice(0, 100), data: { window: '1h', attempt: password.slice(0, 100) }, path: attemptPath }))
      return { error: `Too many login attempts. Please try again in ${hours > 0 ? `${hours} hr ` : ''}${mins} min.` }
    }

    // Check 15m limit
    const res15m = await ratelimit15m.limit(`login_attempt_${ip}`)
    if (!res15m.success) {
      const resetDate = new Date(res15m.reset)
      const diffMinutes = Math.ceil((resetDate.getTime() - Date.now()) / (1000 * 60))
      after(() => recordServerEvent(analyticsCtx, { type: 'login_rate_limited', label: password.slice(0, 100), data: { window: '15m', attempt: password.slice(0, 100) }, path: attemptPath }))
      return { error: `Too many login attempts. Please try again in ${diffMinutes} minute${diffMinutes > 1 ? 's' : ''}.` }
    }
  }

  const sqlPatterns = [
    /\bDROP\s+TABLE\b/i,
    /\bSELECT\b[\s\S]+\bFROM\b/i,
    /\bUNION\b[\s\S]+\bSELECT\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bINSERT\s+INTO\b/i,
    /\bUPDATE\b[\s\S]+\bSET\b/i,
    /;\s*DROP\b/i,
    /'\s*OR\s*['"]?1['"]?\s*=\s*['"]?1/i,
    /;\s*--/,
    /'\s*--/,
    /\bEXEC\s*\(/i,
    /\bEXECUTE\s*\(/i,
  ]

  if (sqlPatterns.some((pattern) => pattern.test(password))) {
    await logAuditEvent({
      actorType: 'GUEST',
      actorName: 'Curious Visitor (DevTools)',
      eventType: 'EASTER_EGG',
      description: `Curious Visitor triggered SQL injection check on login: "${password.slice(0, 100).trim()}"`,
      details: {
        type: 'sql_injection_attempt',
        field: 'login_password',
        input: password.slice(0, 100).trim(),
        timestamp: new Date().toISOString(),
      },
    })
    after(() => recordServerEvent(analyticsCtx, { type: 'login_failed', label: password.slice(0, 100), data: { attempt: password.slice(0, 100), reason: 'sql_injection' }, path: attemptPath }))
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return { error: 'Nice try 😉' }
  }

  try {
    const family = await db.family.findFirst({
      where: {
        password: {
          equals: password.trim(),
          mode: 'insensitive'
        }
      },
    })

    if (!family) {
      // Remember the attempt and which invitation code it was closest to (a typo vs. a stranger)
      after(async () => {
        const families = await db.family.findMany({ select: { id: true, name: true, password: true } })
        const near = closestCode(password, families)
        await recordServerEvent(analyticsCtx, {
          type: 'login_failed',
          familyId: near?.family.id ?? null,
          label: password.slice(0, 100),
          data: {
            attempt: password.slice(0, 100),
            reason: 'no_match',
            closestFamilyId: near?.family.id,
            closestFamilyName: near?.family.name,
            closestCode: near?.family.password,
            distance: near?.distance,
          },
          path: attemptPath,
        })
      })
      // Artificial 2-second delay to slow down brute-force attacks on invalid passwords
      await new Promise((resolve) => setTimeout(resolve, 2000))
      return { error: 'Invalid password. Please check your invitation.' }
    }

    // Set cookie, expiry in 1 year
    const cookieStore = await cookies()
    cookieStore.set('rsvp_family_id', family.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365, // 1 year
      path: '/',
    })
    cookieStore.set('user-is-nosy', 'true', {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365, // 1 year
      path: '/',
    })

    if (!family.hasLoggedIn) {
      await db.family.update({
        where: { id: family.id },
        data: { hasLoggedIn: true }
      })
      
      after(() =>
        sendAdminPushNotification(
          `First Login: ${family.name}`,
          `${family.name} just logged into the website for the very first time!`,
          '/admin'
        )
      )
    }

    // A real login ends any admin impersonation on this device
    cookieStore.delete(IMPERSONATION_COOKIE)
    const firstLogin = !family.hasLoggedIn
    after(async () => {
      const ctx = { ...analyticsCtx, familyId: family.id, isAdmin: family.isAdmin, impersonatorId: null }
      await recordServerEvent(ctx, { type: 'login', label: family.name, data: { firstLogin, redirectUrl }, path: attemptPath })
      if (ctx.visitorId && !ctx.bot) await linkVisitorToFamily(ctx.visitorId, family.id, 'login').catch(() => {})
    })

    await logAuditEvent({
      familyId: family.id,
      actorType: family.isAdmin ? 'ADMIN' : 'GUEST',
      actorName: family.name,
      eventType: 'GUEST_LOGIN',
      description: `${family.name} logged into their invitation.`,
    })

    revalidatePath('/rsvp')
    revalidatePath('/account')
  } catch (error) {
    console.error('Login error:', error)
    return { error: 'Something went wrong. Please try again.' }
  }

  redirect(redirectUrl)
}

export async function logoutFamily(redirectUrlOrFormData?: string | FormData) {
  const redirectUrl = typeof redirectUrlOrFormData === 'string' && redirectUrlOrFormData.startsWith('/')
    ? redirectUrlOrFormData
    : '/login'

  const analyticsCtx = await getRequestContext()
  after(() => recordServerEvent(analyticsCtx, { type: 'logout', data: { impersonating: !!analyticsCtx.impersonatorId } }))

  const cookieStore = await cookies()
  cookieStore.delete('rsvp_family_id')
  cookieStore.delete('user-is-nosy')
  cookieStore.delete(IMPERSONATION_COOKIE)
  revalidatePath('/rsvp')
  revalidatePath('/account')
  redirect(redirectUrl)
}

export async function updateFamilyName(prevState: unknown, formData: FormData) {
  const cookieStore = await cookies()
  const familyId = cookieStore.get('rsvp_family_id')?.value

  if (!familyId) {
    return { error: 'Not authenticated. Please log in first.' }
  }

  const rawFamilyName = formData.get('familyName') as string || ''
  const familyName = rawFamilyName.trim()

  if (!familyName) {
    return { error: 'Family name cannot be empty.' }
  }

  if (familyName.length < 2) {
    return { error: 'Family name must be at least 2 characters long.' }
  }

  try {
    await db.family.update({
      where: { id: familyId },
      data: { name: familyName },
    })

    await logAuditEvent({
      familyId: familyId,
      actorType: 'GUEST',
      actorName: familyName,
      eventType: 'FAMILY_UPDATED',
      description: `Party name updated to "${familyName}".`,
    })

    revalidatePath('/account')
    revalidatePath('/rsvp')
    return { success: true, message: 'Family name updated successfully!' }
  } catch (error) {
    console.error('Update family name error:', error)
    return { error: 'Failed to update family name. Please try again.' }
  }
}

export async function resetPassword(prevState: unknown, formData: FormData) {
  const cookieStore = await cookies()
  const familyId = cookieStore.get('rsvp_family_id')?.value

  if (!familyId) {
    return { error: 'Not authenticated. Please log in first.' }
  }

  const newPassword = (formData.get('newPassword') as string || '').trim()
  const confirmPassword = (formData.get('confirmPassword') as string || '').trim()

  if (!newPassword || !confirmPassword) {
    return { error: 'Please fill in both password fields.' }
  }

  if (newPassword.length < 3) {
    return { error: 'Password must be at least 3 characters long.' }
  }

  if (newPassword !== confirmPassword) {
    return { error: 'New passwords do not match. Please re-enter them.' }
  }

  try {
    const currentFamily = await db.family.findUnique({
      where: { id: familyId },
      select: { id: true, name: true, password: true, passwordUpdatedAt: true },
    })

    if (!currentFamily) {
      return { error: 'Account not found. Please log in again.' }
    }

    // 2-hour cooldown check
    if (currentFamily.passwordUpdatedAt) {
      const timeSinceLastUpdateMs = Date.now() - new Date(currentFamily.passwordUpdatedAt).getTime()
      const twoHoursMs = 2 * 60 * 60 * 1000

      if (timeSinceLastUpdateMs < twoHoursMs) {
        const remainingMs = twoHoursMs - timeSinceLastUpdateMs
        const remainingMinutes = Math.ceil(remainingMs / (60 * 1000))
        if (remainingMinutes > 60) {
          const hours = Math.floor(remainingMinutes / 60)
          const mins = remainingMinutes % 60
          return {
            error: `Password was recently updated. Please wait ${hours} hour${hours > 1 ? 's' : ''}${mins > 0 ? ` and ${mins} minute${mins > 1 ? 's' : ''}` : ''} before resetting it again.`,
          }
        } else {
          return {
            error: `Password was recently updated. Please wait ${remainingMinutes} minute${remainingMinutes > 1 ? 's' : ''} before resetting it again.`,
          }
        }
      }
    }

    // Check if same as current password
    if (currentFamily.password.toLowerCase() === newPassword.toLowerCase()) {
      return { error: 'Please choose a different password.' }
    }

    // Check if another family already uses this password
    const existingFamily = await db.family.findFirst({
      where: {
        password: {
          equals: newPassword,
          mode: 'insensitive',
        },
        NOT: {
          id: familyId,
        },
      },
    })

    if (existingFamily) {
      return { error: 'Please choose a different password.' }
    }

    await db.family.update({
      where: { id: familyId },
      data: {
        password: newPassword,
        passwordUpdatedAt: new Date(),
      },
    })

    await logAuditEvent({
      familyId,
      actorType: 'GUEST',
      actorName: currentFamily.name,
      eventType: 'PASSWORD_RESET',
      description: `${currentFamily.name} updated their invitation password.`,
    })

    revalidatePath('/account')
    revalidatePath('/rsvp')
    return { success: true, message: 'Password updated successfully!' }
  } catch (error) {
    console.error('Reset password error:', error)
    return { error: 'Failed to reset password. Please try again.' }
  }
}

export async function updateRsvp(prevState: unknown, formData: FormData) {
  const cookieStore = await cookies()
  const familyId = cookieStore.get('rsvp_family_id')?.value

  if (!familyId) {
    return { error: 'Not authenticated' }
  }

  try {
    // Collect guest IDs from submission
    const guestIds = formData.getAll('guestId') as string[]

    // Fetch existing guests to validate ownership and compute change diffs
    const existingGuests = await db.guest.findMany({
      where: { familyId },
    })
    const existingGuestMap = new Map(existingGuests.map((g) => [g.id, g]))

    const guestChanges: string[] = []
    const guestAttendanceChanges: string[] = []
    const flightsToLookUp: string[] = []

    // Perform a transaction to update all valid guests
    await db.$transaction(async (tx) => {
      for (const guestId of guestIds) {
        const prev = existingGuestMap.get(guestId)
        if (!prev) continue // Skip if guest does not belong to this family

        // Parse boolean values
        const isAttendingWelcome = parseRsvpAnswer(formData.get(`isAttendingWelcome_${guestId}`))
        const isAttendingRehearsalDinner = parseRsvpAnswer(formData.get(`isAttendingRehearsalDinner_${guestId}`))
        const isAttendingWedding = parseRsvpAnswer(formData.get(`isAttendingWedding_${guestId}`))

        const arrivalFlightNumber = normalizeFlightNumber(formData.get(`arrivalFlightNumber_${guestId}`))
        const departureFlightNumber = normalizeFlightNumber(formData.get(`departureFlightNumber_${guestId}`))

        const title = normalizeTitle(formData.get(`title_${guestId}`))

        const rawName = formData.get(`name_${guestId}`) as string | null
        const name = rawName && rawName.trim() ? rawName.trim() : undefined

        const email = normalizeEmail(formData.get(`email_${guestId}`))
        const phoneNumber = formatPhoneNumber(formData.get(`phoneNumber_${guestId}`) as string | null) || null
        const dietaryRestrictions = normalizeDietaryRestrictions(formData.get(`dietaryRestrictions_${guestId}`))
        const arrivalDate = normalizeFlightDate(formData.get(`arrivalDate_${guestId}`), arrivalFlightNumber)
        const departureDate = normalizeFlightDate(formData.get(`departureDate_${guestId}`), departureFlightNumber)
        const hotelName = normalizeHotelName(formData.get(`hotelName_${guestId}`))
        const songRequests = normalizeSongRequests(formData.get(`songRequests_${guestId}`))

        // Compute field-level diffs for this guest
        const diffs: string[] = []
        const attendanceDiffs: string[] = []
        const guestName = prev.name

        // 1. Wedding attendance
        if (prev.isAttendingWedding !== isAttendingWedding) {
          let msg = isAttendingWedding === true ? 'accepted Wedding' : isAttendingWedding === false ? 'declined Wedding' : 'set Wedding to pending'
          if (prev.predictedIsAttendingWedding != null && isAttendingWedding != null && prev.predictedIsAttendingWedding !== isAttendingWedding) {
            msg += ` (⚠️ Mismatch! Predicted: ${prev.predictedIsAttendingWedding ? 'Yes' : 'No'})`
          }
          diffs.push(msg)
          attendanceDiffs.push(msg)
        }

        // 2. Welcome party attendance
        if (prev.isAttendingWelcome !== isAttendingWelcome) {
          let msg = isAttendingWelcome === true ? 'attending Welcome Party' : isAttendingWelcome === false ? 'declined Welcome Party' : 'set Welcome Party to pending'
          if (prev.predictedIsAttendingWelcome != null && isAttendingWelcome != null && prev.predictedIsAttendingWelcome !== isAttendingWelcome) {
            msg += ` (⚠️ Mismatch! Predicted: ${prev.predictedIsAttendingWelcome ? 'Yes' : 'No'})`
          }
          diffs.push(msg)
          attendanceDiffs.push(msg)
        }

        // Rehearsal Dinner attendance
        if (prev.isAttendingRehearsalDinner !== isAttendingRehearsalDinner) {
          let msg = isAttendingRehearsalDinner === true ? 'attending Rehearsal Dinner' : isAttendingRehearsalDinner === false ? 'declined Rehearsal Dinner' : 'set Rehearsal Dinner to pending'
          if (prev.predictedIsAttendingRehearsalDinner != null && isAttendingRehearsalDinner != null && prev.predictedIsAttendingRehearsalDinner !== isAttendingRehearsalDinner) {
            msg += ` (⚠️ Mismatch! Predicted: ${prev.predictedIsAttendingRehearsalDinner ? 'Yes' : 'No'})`
          }
          diffs.push(msg)
          attendanceDiffs.push(msg)
        }

        // 3. Dietary
        if ((prev.dietaryRestrictions || null) !== dietaryRestrictions) {
          if (dietaryRestrictions) diffs.push(`dietary: "${dietaryRestrictions}"`)
          else diffs.push('cleared dietary')
        }

        // 4. Hotel
        if ((prev.hotelName || null) !== hotelName) {
          if (hotelName) diffs.push(`hotel: "${hotelName}"`)
          else diffs.push('cleared hotel')
        }

        // 5. Flights
        if ((prev.arrivalFlightNumber || null) !== arrivalFlightNumber || (prev.arrivalDate || null) !== arrivalDate) {
          if (arrivalFlightNumber) diffs.push(`arrival: ${arrivalFlightNumber}${arrivalDate ? ` (${arrivalDate})` : ''}`)
          else if (prev.arrivalFlightNumber) diffs.push('cleared arrival flight')
        }

        if ((prev.departureFlightNumber || null) !== departureFlightNumber || (prev.departureDate || null) !== departureDate) {
          if (departureFlightNumber) diffs.push(`departure: ${departureFlightNumber}${departureDate ? ` (${departureDate})` : ''}`)
          else if (prev.departureFlightNumber) diffs.push('cleared departure flight')
        }

        // 6. Song requests
        if ((prev.songRequests || null) !== songRequests) {
          if (songRequests) diffs.push(`song: "${songRequests}"`)
          else diffs.push('cleared song request')
        }

        // 7. Contact info
        if ((prev.email || null) !== email || (prev.phoneNumber || null) !== phoneNumber) {
          diffs.push('updated contact info')
        }

        if (diffs.length > 0) {
          guestChanges.push(`${guestName} (${diffs.join(', ')})`)
        }
        
        if (attendanceDiffs.length > 0) {
          guestAttendanceChanges.push(`${guestName} (${attendanceDiffs.join(', ')})`)
        }

        // Perform the actual update
        await tx.guest.update({
          where: { id: guestId },
          data: {
            title,
            ...(name ? { name } : {}),
            email,
            phoneNumber,
            isAttendingWelcome,
            isAttendingRehearsalDinner,
            isAttendingWedding,
            dietaryRestrictions,
            arrivalFlightNumber,
            arrivalDate,
            departureFlightNumber,
            departureDate,
            hotelName,
            songRequests,
          },
        })

        const flights = { arrivalFlightNumber, arrivalDate, departureFlightNumber, departureDate }
        if (flightLinksStale(prev, flights)) flightsToLookUp.push(...(await linkGuestFlights(tx, guestId, flights)))
      }
    })
    lookUpFlightsAfterResponse(flightsToLookUp)

    // If no fields actually changed, skip audit logging to eliminate autosave duplicate noise!
    if (guestChanges.length > 0) {
      const family = await db.family.findUnique({
        where: { id: familyId },
        select: { name: true, isAdmin: true },
      })

      const familyDisplayName = family?.name || 'Guest'
      const description = `${familyDisplayName}: ${guestChanges.join('; ')}`

      // Coalescing: Check if there was an RSVP update from this family within the last 2 minutes
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000)
      const recentAudit = await db.auditEvent.findFirst({
        where: {
          familyId,
          eventType: 'RSVP_UPDATED',
          createdAt: { gte: twoMinutesAgo },
        },
        orderBy: { createdAt: 'desc' },
      })

      if (recentAudit) {
        // Coalesce into existing recent event by updating description and details
        await db.auditEvent.update({
          where: { id: recentAudit.id },
          data: {
            description: `${recentAudit.description} | ${guestChanges.join('; ')}`,
            details: JSON.stringify({
              changes: guestChanges,
              updatedAt: new Date().toISOString(),
            }),
          },
        })
      } else {
        await logAuditEvent({
          familyId,
          actorType: family?.isAdmin ? 'ADMIN' : 'GUEST',
          actorName: familyDisplayName,
          eventType: 'RSVP_UPDATED',
          description,
          details: JSON.stringify({
            changes: guestChanges,
            updatedAt: new Date().toISOString(),
          }),
        })
      }

      // Send push notification to admins only if RSVP attendance statuses changed
      if (guestAttendanceChanges.length > 0) {
        const title = `RSVP Update from ${familyDisplayName}: ${guestAttendanceChanges}`
        const body = guestAttendanceChanges.join('\n')
        after(() => sendAdminPushNotification(title, body, '/admin'))
      }
    }

    revalidatePath('/rsvp')
    revalidatePath('/account')
    revalidatePath('/admin')
    return { success: true, message: 'RSVP updated successfully!' }
  } catch (error) {
    console.error('Update RSVP error:', error)
    return { error: 'Failed to update RSVP. Please try again.' }
  }
}

