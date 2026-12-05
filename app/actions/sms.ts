'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { logAuditEvent } from '@/lib/audit'
import { getAuthenticatedAdmin, getAuthenticatedAdminViewer } from '@/lib/auth'
import { getBroadcastMessages, getBroadcastReach, getBroadcasts, retryBroadcastFailures, sendBroadcastBatch } from '@/lib/broadcasts'
import { dismissThread, getInboxThreads, getThreadMessages, markThreadRead } from '@/lib/inbox'
import { formatPhoneNumber, getPhoneKey } from '@/lib/phone'
import { getTwilioStats, sendSms, syncPendingStatuses } from '@/lib/sms'
import { buildReactionText, ReactionVerb, SENDABLE_REACTIONS } from '@/lib/smsReactions'

export async function sendSmsAction(toPhone: string, body: string) {
  const admin = await getAuthenticatedAdmin()
  const result = await sendSms({ to: toPhone, body, sentByName: admin.name })

  if (result.success) {
    await logAuditEvent({
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'SMS_SENT',
      description: `Sent SMS to ${toPhone}: "${body.slice(0, 100)}${body.length > 100 ? '...' : ''}"`,
      details: { to: toPhone, body },
    })
  }

  return result
}

/**
 * Reacts to a guest's text the way phones do: a short text quoting it, e.g. Loved “See you there”.
 */
export async function sendReactionAction(messageId: string, verb: ReactionVerb) {
  const admin = await getAuthenticatedAdmin()
  const reaction = SENDABLE_REACTIONS.find((r) => r.verb === verb)
  const target = await db.smsMessage.findUnique({ where: { id: messageId } })
  if (!reaction || !target || target.direction !== 'inbound') {
    return { success: false as const, messageId: null, error: 'Can only react to a guest’s text.', errorCode: null }
  }

  const body = buildReactionText(reaction.verb, target.body)
  const result = await sendSms({ to: target.fromPhone, body, sentByName: admin.name })
  if (result.success) {
    await logAuditEvent({
      familyId: target.familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'SMS_SENT',
      description: `Reacted ${reaction.emoji} to a text from ${target.fromPhone}: "${target.body.slice(0, 100)}${target.body.length > 100 ? '...' : ''}"`,
      details: { to: target.fromPhone, body, reactedToMessageId: target.id },
    })
  }
  return result
}

export async function getInboxThreadsAction() {
  await getAuthenticatedAdminViewer()
  return getInboxThreads()
}

export async function getThreadMessagesAction(phoneKey: string) {
  await getAuthenticatedAdminViewer()
  return getThreadMessages(phoneKey)
}

export async function markThreadReadAction(phoneKey: string) {
  await getAuthenticatedAdmin()
  await markThreadRead(phoneKey)
}

export async function dismissThreadAction(phoneKey: string) {
  await getAuthenticatedAdmin()
  await dismissThread(phoneKey)
}

/**
 * Links an unrecognized number to a guest: sets their phone number and re-links past messages.
 */
export async function assignPhoneToGuestAction(phone: string, guestId: string) {
  const admin = await getAuthenticatedAdmin()
  const guest = await db.guest.findUnique({ where: { id: guestId }, include: { family: true } })
  if (!guest) return { success: false as const, error: 'Guest not found.' }

  const formatted = formatPhoneNumber(phone) || phone
  const phoneKey = getPhoneKey(phone)
  await db.$transaction([
    db.guest.update({ where: { id: guestId }, data: { phoneNumber: formatted } }),
    db.smsMessage.updateMany({ where: { phoneKey }, data: { guestId, familyId: guest.familyId } }),
  ])

  await logAuditEvent({
    familyId: guest.familyId,
    actorType: 'ADMIN',
    actorName: `${admin.name} (Admin)`,
    eventType: 'GUEST_UPDATED',
    description: `Linked ${formatted} to ${guest.name} (${guest.family.name})${
      guest.phoneNumber ? `, replacing ${guest.phoneNumber}` : ''
    }.`,
  })

  revalidatePath('/admin')
  return { success: true as const }
}

export async function createBroadcastAction(body: string, audience: string, recipientCount: number) {
  const admin = await getAuthenticatedAdmin()
  const broadcast = await db.smsBroadcast.create({
    data: { body, audience, recipientCount, sentByName: admin.name },
  })
  await logAuditEvent({
    actorType: 'ADMIN',
    actorName: `${admin.name} (Admin)`,
    eventType: 'SMS_SENT',
    description: `Started a text to ${recipientCount} recipient${recipientCount === 1 ? '' : 's'} (${audience}): "${body.slice(0, 100)}${body.length > 100 ? '...' : ''}"`,
    details: { broadcastId: broadcast.id, audience, recipientCount, body },
  })
  return broadcast.id
}

export async function sendBroadcastBatchAction(broadcastId: string, recipientGuestIds: string[][]) {
  const admin = await getAuthenticatedAdmin()
  return sendBroadcastBatch(broadcastId, recipientGuestIds, admin.name)
}

export async function retryBroadcastFailuresAction(broadcastId: string) {
  const admin = await getAuthenticatedAdmin()
  return retryBroadcastFailures(broadcastId, admin.name)
}

export async function syncSmsStatusesAction() {
  await getAuthenticatedAdmin()
  return syncPendingStatuses()
}

/**
 * Null when Twilio can't be reached, which usually means the account is suspended or the credentials were rejected.
 */
export async function getTwilioStatsAction() {
  await getAuthenticatedAdminViewer()
  try {
    return await getTwilioStats()
  } catch (error) {
    console.error('Failed to load Twilio stats:', error)
    return null
  }
}

export async function getBroadcastsAction() {
  await getAuthenticatedAdminViewer()
  return getBroadcasts()
}

export async function getBroadcastReachAction() {
  await getAuthenticatedAdminViewer()
  return getBroadcastReach()
}

export async function getBroadcastMessagesAction(broadcastId: string) {
  await getAuthenticatedAdminViewer()
  return getBroadcastMessages(broadcastId)
}
