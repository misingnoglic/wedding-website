'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { createSession, getAuthenticatedAdmin } from '@/lib/auth'
import { ADMIN_ROLE_LABELS, parseAdminRole } from '@/lib/adminRole'
import { logAuditEvent } from '@/lib/audit'
import { linkGuestFlights, lookUpFlightsAfterResponse } from '@/lib/flightData'
import { IMPERSONATION_COOKIE } from '@/lib/analytics'
import { getRequestContext, recordServerEvent } from '@/lib/analyticsServer'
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
import { Redis } from '@upstash/redis'

export async function clearRedisCache() {
  const admin = await getAuthenticatedAdmin()
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN

  if (redisUrl && redisToken) {
    const redis = new Redis({ url: redisUrl, token: redisToken })
    await redis.flushdb()
    
    await logAuditEvent({
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'SYSTEM',
      description: 'Admin cleared the Redis cache (Reset all rate limits).',
    })
    
    return { success: true, message: 'Redis cache cleared successfully.' }
  }
  
  return { error: 'Redis is not configured.' }
}

// 1. Create a New Family
export async function createFamilyAdmin(prevState: unknown, formData: FormData) {
  const admin = await getAuthenticatedAdmin()

  const rawName = formData.get('name') as string || ''
  const name = rawName.trim()
  const rawPassword = formData.get('password') as string || ''
  const password = rawPassword.trim()
  const adminRole = parseAdminRole(formData.get('adminRole'))
  const isRehearsalDinnerInvited = formData.get('isRehearsalDinnerInvited') === 'true' || formData.get('isRehearsalDinnerInvited') === 'on'

  if (!name || name.length < 2) {
    return { error: 'Family name must be at least 2 characters long.' }
  }

  if (!password || password.length < 2) {
    return { error: 'Invitation code / password must be at least 2 characters long.' }
  }

  try {
    // Check if password already exists (case-insensitive)
    const existing = await db.family.findFirst({
      where: {
        password: {
          equals: password,
          mode: 'insensitive',
        },
      },
    })

    if (existing) {
      return { error: `The invitation code "${password}" is already in use by "${existing.name}". Please choose another.` }
    }

    // Parse initial guests
    const rawGuestsJson = formData.get('guestsJson') as string | null
    let guestsToCreate: Array<{ title: string | null; name: string; email?: string | null; phoneNumber?: string | null }> = []

    if (rawGuestsJson) {
      try {
        const parsed = JSON.parse(rawGuestsJson)
        if (Array.isArray(parsed)) {
          guestsToCreate = parsed
            .map((g: { title?: string; name?: string; email?: string; phoneNumber?: string }) => ({
              title: normalizeTitle(g.title),
              name: (g.name || '').trim(),
              email: normalizeEmail(g.email),
              phoneNumber: formatPhoneNumber(g.phoneNumber) || null,
            }))
            .filter((g) => g.name.length > 0)
        }
      } catch {
        // Fallback to single guest or empty
      }
    }

    // Default to at least one guest if none parsed
    if (guestsToCreate.length === 0) {
      guestsToCreate = [{ title: null, name }]
    }

    const createdFamily = await db.family.create({
      data: {
        name,
        password,
        adminRole,
        isRehearsalDinnerInvited,
        guests: {
          create: guestsToCreate,
        },
      },
      include: {
        guests: true,
      },
    })

    await logAuditEvent({
      familyId: createdFamily.id,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'FAMILY_CREATED',
      description: `Created new family party "${name}" with code "${password}" (${createdFamily.guests.length} initial guests).`,
      details: { guests: createdFamily.guests.map((g) => g.name) },
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')

    return { success: true, message: `Successfully created "${name}" with ${createdFamily.guests.length} guest(s)!` }
  } catch (error) {
    console.error('Create family error:', error)
    return { error: 'Failed to create family. Please try again.' }
  }
}

// 2. Update Family Details
export async function updateFamilyAdmin(prevState: unknown, formData: FormData) {
  const admin = await getAuthenticatedAdmin()

  const familyId = formData.get('familyId') as string
  const rawName = formData.get('name') as string || ''
  const name = rawName.trim()
  const rawPassword = formData.get('password') as string || ''
  const password = rawPassword.trim()
  const adminRole = parseAdminRole(formData.get('adminRole'))
  const isRehearsalDinnerInvited = formData.get('isRehearsalDinnerInvited') === 'true' || formData.get('isRehearsalDinnerInvited') === 'on'
  const persianTime = formData.get('persianTime') === 'true' || formData.get('persianTime') === 'on'

  if (!familyId) {
    return { error: 'Missing family ID.' }
  }

  if (familyId === admin.id && adminRole !== 'FULL') {
    return { error: 'You cannot remove your own Full Admin access.' }
  }

  if (!name || name.length < 2) {
    return { error: 'Family name must be at least 2 characters long.' }
  }

  if (!password || password.length < 2) {
    return { error: 'Password must be at least 2 characters long.' }
  }

  try {
    // Check if password exists on another family
    const existing = await db.family.findFirst({
      where: {
        password: {
          equals: password,
          mode: 'insensitive',
        },
        NOT: {
          id: familyId,
        },
      },
    })

    if (existing) {
      return { error: `The invitation code "${password}" is already in use by "${existing.name}".` }
    }

    const updated = await db.family.update({
      where: { id: familyId },
      data: {
        name,
        password,
        adminRole,
        isRehearsalDinnerInvited,
        persianTime,
      },
    })

    await logAuditEvent({
      familyId: updated.id,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'FAMILY_UPDATED',
      description: `Updated family party "${name}" (Code: ${password}, Admin: ${ADMIN_ROLE_LABELS[adminRole]}).`,
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')
    revalidatePath('/itinerary')

    return { success: true, message: `Successfully updated "${name}"!` }
  } catch (error) {
    console.error('Update family error:', error)
    return { error: 'Failed to update family details. Please try again.' }
  }
}

// 3. Delete Family
export async function deleteFamilyAdmin(formDataOrId: FormData | string) {
  const admin = await getAuthenticatedAdmin()
  const familyId = typeof formDataOrId === 'string' ? formDataOrId : (formDataOrId.get('familyId') as string)

  if (!familyId) {
    return { error: 'Missing family ID.' }
  }

  try {
    const family = await db.family.findUnique({
      where: { id: familyId },
      select: { id: true, name: true },
    })

    if (!family) {
      return { error: 'Family not found.' }
    }

    await db.family.delete({
      where: { id: familyId },
    })

    await logAuditEvent({
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'FAMILY_DELETED',
      description: `Deleted family party "${family.name}" and all its guest records.`,
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')

    return { success: true, message: `Successfully deleted "${family.name}".` }
  } catch (error) {
    console.error('Delete family error:', error)
    return { error: 'Failed to delete family.' }
  }
}

// 4. Add Guest to Family
export async function addGuestAdmin(prevState: unknown, formData: FormData) {
  const admin = await getAuthenticatedAdmin()

  const familyId = formData.get('familyId') as string
  const title = normalizeTitle(formData.get('title'))
  const rawName = formData.get('name') as string || ''
  const name = rawName.trim()
  const email = normalizeEmail(formData.get('email'))
  const phoneNumber = formatPhoneNumber(formData.get('phoneNumber') as string | null) || null

  if (!familyId) {
    return { error: 'Missing family ID.' }
  }

  if (!name || name.length < 1) {
    return { error: 'Guest name cannot be empty.' }
  }

  try {
    const family = await db.family.findUnique({
      where: { id: familyId },
      select: { id: true, name: true },
    })

    if (!family) {
      return { error: 'Family not found.' }
    }

    const createdGuest = await db.guest.create({
      data: {
        familyId,
        title,
        name,
        email,
        phoneNumber,
      },
    })

    await logAuditEvent({
      familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'GUEST_ADDED',
      description: `Added guest "${title ? `${title}. ` : ''}${name}" to family party "${family.name}".`,
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')

    return { success: true, message: `Added "${createdGuest.name}" to ${family.name}!` }
  } catch (error) {
    console.error('Add guest error:', error)
    return { error: 'Failed to add guest.' }
  }
}

// 5. Update Guest Details & RSVP directly by Admin
export async function updateGuestAdmin(prevState: unknown, formData: FormData) {
  const admin = await getAuthenticatedAdmin()

  const guestId = formData.get('guestId') as string
  if (!guestId) {
    return { error: 'Missing guest ID.' }
  }

  const title = normalizeTitle(formData.get('title'))
  const rawName = formData.get('name') as string || ''
  const name = rawName.trim()

  if (!name) {
    return { error: 'Guest name cannot be empty.' }
  }

  const isAttendingWedding = parseRsvpAnswer(formData.get('isAttendingWedding'))
  const isAttendingWelcome = parseRsvpAnswer(formData.get('isAttendingWelcome'))
  const isAttendingRehearsalDinner = parseRsvpAnswer(formData.get('isAttendingRehearsalDinner'))

  // Predictions are edited on the Predictions tab; only touch them if this form actually sent them
  const parsePrediction = (field: string) => {
    if (!formData.has(field)) return undefined
    return parseRsvpAnswer(formData.get(field))
  }
  const predictedIsAttendingWedding = parsePrediction('predictedIsAttendingWedding')
  const predictedIsAttendingWelcome = parsePrediction('predictedIsAttendingWelcome')
  const predictedIsAttendingRehearsalDinner = parsePrediction('predictedIsAttendingRehearsalDinner')

  const arrivalFlightNumber = normalizeFlightNumber(formData.get('arrivalFlightNumber'))
  const arrivalDate = normalizeFlightDate(formData.get('arrivalDate'), arrivalFlightNumber)
  const departureFlightNumber = normalizeFlightNumber(formData.get('departureFlightNumber'))
  const departureDate = normalizeFlightDate(formData.get('departureDate'), departureFlightNumber)

  const dietaryRestrictions = normalizeDietaryRestrictions(formData.get('dietaryRestrictions'))
  const hotelName = normalizeHotelName(formData.get('hotelName'))
  const songRequests = normalizeSongRequests(formData.get('songRequests'))
  const email = normalizeEmail(formData.get('email'))
  const phoneNumber = formatPhoneNumber(formData.get('phoneNumber') as string | null) || null

  try {
    const existing = await db.guest.findUnique({
      where: { id: guestId },
      include: { family: true },
    })

    if (!existing) {
      return { error: 'Guest not found.' }
    }

    const flights = { arrivalFlightNumber, arrivalDate, departureFlightNumber, departureDate }
    const { updated, flightsToLookUp } = await db.$transaction(async (tx) => {
      const updated = await tx.guest.update({
        where: { id: guestId },
        data: {
          title,
          name,
          email,
          phoneNumber,
          isAttendingWedding,
          isAttendingWelcome,
          isAttendingRehearsalDinner,
          predictedIsAttendingWedding,
          predictedIsAttendingWelcome,
          predictedIsAttendingRehearsalDinner,
          dietaryRestrictions,
          arrivalFlightNumber,
          arrivalDate,
          departureFlightNumber,
          departureDate,
          hotelName,
          songRequests,
        },
      })
      return { updated, flightsToLookUp: await linkGuestFlights(tx, guestId, flights) }
    })
    lookUpFlightsAfterResponse(flightsToLookUp)

    const weddingStatusText = isAttendingWedding === true ? 'Attending' : isAttendingWedding === false ? 'Declined' : 'Pending'
    const welcomeStatusText = isAttendingWelcome === true ? 'Attending' : isAttendingWelcome === false ? 'Declined' : 'Pending'
    const rehearsalStatusText = isAttendingRehearsalDinner === true ? 'Attending' : isAttendingRehearsalDinner === false ? 'Declined' : 'Pending'

    await logAuditEvent({
      familyId: existing.familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'RSVP_UPDATED',
      description: `Admin updated RSVP for "${updated.name}" (${existing.family.name}): Wedding: ${weddingStatusText}, Welcome: ${welcomeStatusText}, Rehearsal: ${rehearsalStatusText}.`,
      details: JSON.stringify({
        isAttendingWedding,
        isAttendingWelcome,
        isAttendingRehearsalDinner,
        predictedIsAttendingWedding,
        predictedIsAttendingWelcome,
        predictedIsAttendingRehearsalDinner,
        dietaryRestrictions,
        hotelName,
        arrivalFlightNumber,
        arrivalDate,
        departureFlightNumber,
        departureDate,
      }),
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')

    return { success: true, message: `Successfully updated "${updated.name}"!` }
  } catch (error) {
    console.error('Update guest error:', error)
    return { error: 'Failed to update guest.' }
  }
}

export async function updateGuestPredictions(guestId: string, predictions: {
  predictedIsAttendingWedding?: boolean | null,
  predictedIsAttendingWelcome?: boolean | null,
  predictedIsAttendingRehearsalDinner?: boolean | null
}) {
  const admin = await getAuthenticatedAdmin()

  try {
    const existing = await db.guest.findUnique({
      where: { id: guestId },
      include: { family: true }
    })

    if (!existing) {
      return { error: 'Guest not found.' }
    }

    if (!existing.family.isRehearsalDinnerInvited && predictions.predictedIsAttendingRehearsalDinner !== undefined) {
      predictions.predictedIsAttendingRehearsalDinner = null
    }

    await db.guest.update({
      where: { id: guestId },
      data: predictions
    })

    await logAuditEvent({
      familyId: existing.familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'GUEST_UPDATED',
      description: `Admin updated RSVP predictions for "${existing.name}".`,
    })

    revalidatePath('/admin')
    return { success: true }
  } catch (error) {
    console.error('Update prediction error:', error)
    return { error: 'Failed to update prediction.' }
  }
}

export async function bulkUpdatePredictions(guestIds: string[], predictions: {
  predictedIsAttendingWedding?: boolean | null,
  predictedIsAttendingWelcome?: boolean | null,
  predictedIsAttendingRehearsalDinner?: boolean | null
}) {
  const admin = await getAuthenticatedAdmin()

  try {
    if (guestIds.length === 0) return { success: true }

    if (predictions.predictedIsAttendingRehearsalDinner !== undefined && predictions.predictedIsAttendingRehearsalDinner !== null) {
      const { predictedIsAttendingRehearsalDinner, ...rest } = predictions
      if (Object.keys(rest).length > 0) {
        await db.guest.updateMany({
          where: { id: { in: guestIds } },
          data: rest
        })
      }
      
      // Update rehearsal dinner prediction only for invited guests
      await db.guest.updateMany({
        where: { id: { in: guestIds }, family: { isRehearsalDinnerInvited: true } },
        data: { predictedIsAttendingRehearsalDinner }
      })

      // Clear rehearsal dinner prediction for uninvited guests
      await db.guest.updateMany({
        where: { id: { in: guestIds }, family: { isRehearsalDinnerInvited: false } },
        data: { predictedIsAttendingRehearsalDinner: null }
      })
    } else {
      await db.guest.updateMany({
        where: { id: { in: guestIds } },
        data: predictions
      })
    }

    await logAuditEvent({
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'GUEST_UPDATED',
      description: `Admin bulk updated RSVP predictions for ${guestIds.length} guests.`,
    })

    revalidatePath('/admin')
    return { success: true, message: `Updated predictions for ${guestIds.length} guests.` }
  } catch (error) {
    console.error('Bulk update prediction error:', error)
    return { error: 'Failed to bulk update predictions.' }
  }
}

// 6. Delete Guest
export async function deleteGuestAdmin(formDataOrId: FormData | string) {
  const admin = await getAuthenticatedAdmin()
  const guestId = typeof formDataOrId === 'string' ? formDataOrId : (formDataOrId.get('guestId') as string)

  if (!guestId) {
    return { error: 'Missing guest ID.' }
  }

  try {
    const existing = await db.guest.findUnique({
      where: { id: guestId },
      include: { family: true },
    })

    if (!existing) {
      return { error: 'Guest not found.' }
    }

    await db.guest.delete({
      where: { id: guestId },
    })

    await logAuditEvent({
      familyId: existing.familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'GUEST_DELETED',
      description: `Removed guest "${existing.name}" from family party "${existing.family.name}".`,
    })

    revalidatePath('/admin')
    revalidatePath('/rsvp')
    revalidatePath('/account')

    return { success: true, message: `Removed "${existing.name}".` }
  } catch (error) {
    console.error('Delete guest error:', error)
    return { error: 'Failed to delete guest.' }
  }
}

// 7. Impersonate / Act as Family
export async function impersonateFamilyAdmin(formDataOrFamilyId: FormData | string) {
  const admin = await getAuthenticatedAdmin()
  const familyId =
    typeof formDataOrFamilyId === 'string'
      ? formDataOrFamilyId
      : (formDataOrFamilyId.get('familyId') as string)

  if (!familyId) {
    return { error: 'Missing family ID.' }
  }

  const targetFamily = await db.family.findUnique({
    where: { id: familyId },
  })

  if (!targetFamily) {
    return { error: 'Target family not found.' }
  }

  // Create an impersonation session for the target family
  await createSession(targetFamily.id, { impersonatedByFamilyId: admin.id })

  // Flag this device as an admin's, so pages viewed while impersonating don't count as the family's
  const cookieStore = await cookies()
  cookieStore.set(IMPERSONATION_COOKIE, admin.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
    path: '/',
  })
  const analyticsCtx = await getRequestContext()
  after(() =>
    recordServerEvent(
      { ...analyticsCtx, isAdmin: true },
      { type: 'impersonation', familyId: targetFamily.id, label: `${admin.name} viewed as ${targetFamily.name}`, data: { adminFamilyId: admin.id } }
    )
  )

  await logAuditEvent({
    familyId: targetFamily.id,
    actorType: 'ADMIN',
    actorName: `${admin.name} (Admin)`,
    eventType: 'ADMIN_IMPERSONATION',
    description: `Admin logged in as "${targetFamily.name}" to view/manage their RSVP.`,
  })

  revalidatePath('/rsvp')
  revalidatePath('/account')
  redirect('/rsvp')
}
