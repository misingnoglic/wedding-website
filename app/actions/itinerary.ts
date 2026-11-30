'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getAuthenticatedAdmin } from '@/lib/auth'
import { logAuditEvent } from '@/lib/audit'
import { AUDIENCES, isValidDate, isValidTime, RSVP_EVENTS } from '@/lib/itinerary'

type Result = { error?: string; id?: string }

export interface EntryInput {
  id?: string
  parentId: string | null
  date: string | null
  startTime: string
  endTime: string | null
  title: string
  description: string | null
  location: string | null
  locationUrl: string | null
  dressCode: string | null
  audience: string
  rsvpEvent: string | null
  persianTimeMinutes: number
  sortOrder: number
  groupIds: string[]
  guestIds: string[]
}

const clean = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)

function refresh() {
  revalidatePath('/itinerary')
  revalidatePath('/admin/itinerary')
}

async function log(adminName: string, description: string) {
  await logAuditEvent({ actorType: 'ADMIN', actorName: `${adminName} (Admin)`, eventType: 'ITINERARY_UPDATED', description })
}

export async function saveItineraryEntry(input: EntryInput): Promise<Result> {
  const admin = await getAuthenticatedAdmin()

  const title = input.title.trim()
  const endTime = clean(input.endTime)
  const date = input.parentId ? null : clean(input.date)
  if (!title) return { error: 'Give it a title.' }
  if (!isValidTime(input.startTime)) return { error: 'Start time must look like 16:00.' }
  if (endTime && !isValidTime(endTime)) return { error: 'End time must look like 19:00.' }
  if (!input.parentId && (!date || !isValidDate(date))) return { error: 'Events need a date like 2026-12-12.' }
  if (!(AUDIENCES as readonly string[]).includes(input.audience)) return { error: 'Unknown audience.' }
  if (input.rsvpEvent && !(RSVP_EVENTS as readonly string[]).includes(input.rsvpEvent)) return { error: 'Unknown RSVP event.' }
  const persianTimeMinutes = Math.max(0, Math.min(240, Math.round(Number(input.persianTimeMinutes) || 0)))
  const locationUrl = clean(input.locationUrl)
  if (locationUrl && !/^https?:\/\//i.test(locationUrl)) return { error: 'The map link must start with https://' }

  if (input.parentId) {
    const parent = await db.itineraryEntry.findUnique({ where: { id: input.parentId }, select: { parentId: true } })
    if (!parent) return { error: 'That event no longer exists.' }
    if (parent.parentId) return { error: 'Steps can only go one level deep.' }
  }

  const selected = input.audience === 'SELECTED'
  const data = {
    parentId: input.parentId,
    date,
    startTime: input.startTime,
    endTime,
    title,
    description: clean(input.description),
    location: clean(input.location),
    locationUrl,
    dressCode: clean(input.dressCode),
    audience: input.audience,
    rsvpEvent: input.rsvpEvent || null,
    persianTimeMinutes,
    sortOrder: Math.round(Number(input.sortOrder) || 0),
  }
  // Selections are kept only for "Selected people", so switching away clears them
  const groupIds = selected ? [...new Set(input.groupIds)] : []
  const guestIds = selected ? [...new Set(input.guestIds)] : []

  try {
    const entry = await db.$transaction(async (tx) => {
      const saved = input.id
        ? await tx.itineraryEntry.update({ where: { id: input.id }, data })
        : await tx.itineraryEntry.create({ data })
      await tx.itineraryEntryGroup.deleteMany({ where: { entryId: saved.id } })
      await tx.itineraryEntryGuest.deleteMany({ where: { entryId: saved.id } })
      if (groupIds.length) await tx.itineraryEntryGroup.createMany({ data: groupIds.map((groupId) => ({ entryId: saved.id, groupId })) })
      if (guestIds.length) await tx.itineraryEntryGuest.createMany({ data: guestIds.map((guestId) => ({ entryId: saved.id, guestId })) })
      return saved
    })
    await log(admin.name, `${input.id ? 'Updated' : 'Added'} itinerary entry "${title}".`)
    refresh()
    return { id: entry.id }
  } catch (error) {
    console.error('Save itinerary entry error:', error)
    return { error: 'Could not save. Please try again.' }
  }
}

export async function deleteItineraryEntry(id: string): Promise<Result> {
  const admin = await getAuthenticatedAdmin()
  try {
    const entry = await db.itineraryEntry.delete({ where: { id } })
    await log(admin.name, `Deleted itinerary entry "${entry.title}" and its steps.`)
    refresh()
    return {}
  } catch (error) {
    console.error('Delete itinerary entry error:', error)
    return { error: 'Could not delete. Please try again.' }
  }
}

/** Adds or removes one guest from an entry's selected people */
export async function setEntryGuest(entryId: string, guestId: string, on: boolean): Promise<Result> {
  await getAuthenticatedAdmin()
  try {
    if (on) {
      await db.itineraryEntryGuest.upsert({
        where: { entryId_guestId: { entryId, guestId } },
        create: { entryId, guestId },
        update: {},
      })
    } else {
      await db.itineraryEntryGuest.deleteMany({ where: { entryId, guestId } })
    }
    refresh()
    return {}
  } catch (error) {
    console.error('Set entry guest error:', error)
    return { error: 'Could not save. Please try again.' }
  }
}

export async function saveItineraryGroup(input: { id?: string; name: string; rsvpEvent: string | null; memberIds: string[] }): Promise<Result> {
  const admin = await getAuthenticatedAdmin()
  const name = input.name.trim()
  if (!name) return { error: 'Give the group a name.' }
  const rsvpEvent = input.rsvpEvent || null
  if (rsvpEvent && !(RSVP_EVENTS as readonly string[]).includes(rsvpEvent)) return { error: 'Unknown RSVP event.' }
  try {
    const clash = await db.itineraryGroup.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(input.id ? { NOT: { id: input.id } } : {}) },
    })
    if (clash) return { error: `There's already a group called "${clash.name}".` }

    const memberIds = [...new Set(input.memberIds)]
    const group = await db.$transaction(async (tx) => {
      const saved = input.id
        ? await tx.itineraryGroup.update({ where: { id: input.id }, data: { name, rsvpEvent } })
        : await tx.itineraryGroup.create({ data: { name, rsvpEvent } })
      await tx.itineraryGroupMember.deleteMany({ where: { groupId: saved.id } })
      if (memberIds.length) {
        await tx.itineraryGroupMember.createMany({ data: memberIds.map((guestId) => ({ groupId: saved.id, guestId })) })
      }
      return saved
    })
    await log(admin.name, `${input.id ? 'Updated' : 'Created'} itinerary group "${name}" (${memberIds.length} people).`)
    refresh()
    return { id: group.id }
  } catch (error) {
    console.error('Save itinerary group error:', error)
    return { error: 'Could not save the group. Please try again.' }
  }
}

export async function deleteItineraryGroup(id: string): Promise<Result> {
  const admin = await getAuthenticatedAdmin()
  try {
    const group = await db.itineraryGroup.delete({ where: { id } })
    await log(admin.name, `Deleted itinerary group "${group.name}".`)
    refresh()
    return {}
  } catch (error) {
    console.error('Delete itinerary group error:', error)
    return { error: 'Could not delete the group. Please try again.' }
  }
}

/** Adds or removes one guest from a group */
export async function setGroupMember(groupId: string, guestId: string, on: boolean): Promise<Result> {
  await getAuthenticatedAdmin()
  try {
    if (on) {
      await db.itineraryGroupMember.upsert({
        where: { groupId_guestId: { groupId, guestId } },
        create: { groupId, guestId },
        update: {},
      })
    } else {
      await db.itineraryGroupMember.deleteMany({ where: { groupId, guestId } })
    }
    refresh()
    return {}
  } catch (error) {
    console.error('Set group member error:', error)
    return { error: 'Could not save. Please try again.' }
  }
}

export async function setFamilyPersianTime(familyId: string, on: boolean): Promise<Result> {
  const admin = await getAuthenticatedAdmin()
  try {
    const family = await db.family.update({ where: { id: familyId }, data: { persianTime: on } })
    await logAuditEvent({
      familyId,
      actorType: 'ADMIN',
      actorName: `${admin.name} (Admin)`,
      eventType: 'FAMILY_UPDATED',
      description: `Turned Persian Time ${on ? 'on' : 'off'} for "${family.name}".`,
    })
    refresh()
    revalidatePath('/admin')
    return {}
  } catch (error) {
    console.error('Set Persian Time error:', error)
    return { error: 'Could not save. Please try again.' }
  }
}
