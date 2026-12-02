import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { sendFamilyPushNotification } from '@/lib/push'
import { signR2ViewUrl } from '@/lib/r2'

export async function GET() {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const [family, devices, guestsWithProfile] = await Promise.all([
    db.family.findUnique({
      where: { id: session.family.id },
      select: {
        isAdmin: true,
        notifyPushEnabled: true,
        notifySmsEnabled: true,
        notifyTags: true,
        notifyComments: true,
        notifyAnnouncements: true,
        notifyAdminAlerts: true,
        notifyGuestIds: true,
        defaultOriginalQuality: true,
      },
    }),
    db.pushSubscription.findMany({
      where: { familyId: session.family.id },
      select: { id: true, deviceLabel: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.guest.findMany({
      where: { familyId: session.family.id },
      select: {
        id: true,
        name: true,
        profileMedia: {
          select: { r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ])

  const guests = await Promise.all(
    guestsWithProfile.map(async (g) => {
      const key =
        g.profileMedia?.r2ThumbKey ??
        g.profileMedia?.r2DisplayKey ??
        g.profileMedia?.r2OriginalKey ??
        null
      return {
        id: g.id,
        name: g.name,
        profileUrl: key ? await signR2ViewUrl(key).catch(() => null) : null,
      }
    })
  )

  return NextResponse.json({
    preferences: family,
    devices: devices.map((d) => ({
      id: d.id,
      deviceLabel: d.deviceLabel || 'Subscribed device',
      createdAt: d.createdAt.toISOString(),
    })),
    guests,
  })
}

export async function PATCH(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  if (typeof body.removeDeviceId === 'string') {
    await db.pushSubscription.deleteMany({
      where: { id: body.removeDeviceId, familyId: session.family.id },
    })
    return NextResponse.json({ ok: true })
  }

  const data: Record<string, unknown> = {}
  for (const key of [
    'notifyPushEnabled',
    'notifySmsEnabled',
    'notifyTags',
    'notifyComments',
    'notifyAnnouncements',
    'notifyAdminAlerts',
    'defaultOriginalQuality',
  ] as const) {
    if (typeof body[key] === 'boolean') {
      data[key] = body[key]
    }
  }

  if (Array.isArray(body.notifyGuestIds)) {
    const validIds = new Set(session.family.guests.map((g) => g.id))
    data.notifyGuestIds = (body.notifyGuestIds as unknown[]).filter(
      (id): id is string => typeof id === 'string' && validIds.has(id)
    )
  }

  await db.family.update({
    where: { id: session.family.id },
    data,
  })

  return NextResponse.json({ ok: true })
}

export async function POST() {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const sent = await sendFamilyPushNotification(
    session.family.id,
    'Arya & Christa Wedding',
    'Test notification — alerts are working on this device!',
    '/account'
  )

  return NextResponse.json({ sent })
}
