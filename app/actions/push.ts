'use server'

import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'

export async function saveSubscription(subscription: {
  endpoint: string
  keys: { p256dh: string; auth: string }
}) {
  const session = await getOptionalSessionIdentity()
  const familyId = session?.familyId

  if (!familyId) {
    return { error: 'Not authenticated' }
  }
  // The subscription belongs to the family logged in; an admin acting as a family would otherwise
  // move their own device off the admin notifications
  if (session.impersonatedByFamilyId) {
    return { error: 'Stop acting as this family to turn on notifications for your own account.' }
  }

  try {
    const family = await db.family.findUnique({
      where: { id: familyId },
      select: { id: true },
    })

    if (!family) {
      return { error: 'Family not found' }
    }

    await db.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      update: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        familyId: familyId,
      },
      create: {
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        familyId: familyId,
      },
    })

    return { success: true }
  } catch (error) {
    console.error('Error saving push subscription:', error)
    return { error: 'Failed to save subscription' }
  }
}

export async function deleteSubscription(endpoint: string) {
  const session = await getOptionalSessionIdentity()
  const familyId = session?.familyId

  if (!familyId) {
    return { error: 'Not authenticated' }
  }

  try {
    await db.pushSubscription.deleteMany({
      where: { endpoint, familyId },
    })
    return { success: true }
  } catch (error) {
    console.error('Error deleting push subscription:', error)
    return { error: 'Failed to delete subscription' }
  }
}
