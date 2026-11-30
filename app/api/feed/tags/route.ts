import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'

export async function POST(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const actor =
    session.family.guests.find((g) => g.id === session.guestId) ?? session.family.guests[0]

  const body = (await req.json().catch(() => null)) as {
    mediaId?: string
    guestId?: string
    faceId?: string | null
  } | null

  if (!body?.mediaId || !body?.guestId) {
    return NextResponse.json({ error: 'Missing mediaId or guestId' }, { status: 400 })
  }

  const [media, targetGuest] = await Promise.all([
    db.media.findUnique({
      where: { id: body.mediaId },
      select: { id: true, postId: true, kind: true },
    }),
    db.guest.findUnique({
      where: { id: body.guestId },
      select: { id: true, name: true, familyId: true },
    }),
  ])

  if (!media || !targetGuest) {
    return NextResponse.json({ error: 'Media or guest not found' }, { status: 404 })
  }

  const source = body.faceId ? 'confirmed' : 'manual'

  if (body.faceId) {
    // Clear any prior accidental decline for this (face, guest) pair
    await db.faceDecline.deleteMany({
      where: { faceId: body.faceId, guestId: targetGuest.id },
    })

    // Find or create this guest's primary FaceGroup
    let group = await db.faceGroup.findFirst({
      where: { guestId: targetGuest.id, kind: 'person' },
      orderBy: { confirmedCount: 'desc' },
    })
    if (!group) {
      group = await db.faceGroup.create({
        data: { guestId: targetGuest.id, kind: 'person', faceCount: 0, confirmedCount: 0 },
      })
    }

    await db.face.update({
      where: { id: body.faceId },
      data: {
        groupId: group.id,
        state: 'grouped',
        isLocked: true,
      },
    })

    const [faceCount, confirmedMedia] = await Promise.all([
      db.face.count({ where: { groupId: group.id } }),
      db.face.findMany({
        where: { groupId: group.id, isLocked: true },
        select: { mediaId: true },
        distinct: ['mediaId'],
      }),
    ])

    await db.faceGroup.update({
      where: { id: group.id },
      data: { faceCount, confirmedCount: confirmedMedia.length },
    })

    // Refresh pgvector centroids so the next photo auto-tags immediately
    await db.$executeRaw`
      UPDATE "FaceGroup"
      SET centroid = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${group.id} AND embedding IS NOT NULL),
          "confirmedCentroid" = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${group.id} AND "isLocked" = true AND embedding IS NOT NULL),
          "updatedAt" = now()
      WHERE id = ${group.id}
    `
  }

  const tag = await db.tag.upsert({
    where: { mediaId_guestId: { mediaId: media.id, guestId: targetGuest.id } },
    update: {
      faceId: body.faceId ?? undefined,
      source,
      createdByGuestId: actor?.id ?? null,
    },
    create: {
      mediaId: media.id,
      guestId: targetGuest.id,
      faceId: body.faceId ?? null,
      source,
      createdByGuestId: actor?.id ?? null,
    },
  })

  // Queue a batched notification for the tagged guest's family (skip self-tags)
  if (media.kind === 'photo' && targetGuest.familyId !== session.family.id) {
    await db.notificationQueue
      .create({
        data: {
          familyId: targetGuest.familyId,
          kind: 'tagged',
          postId: media.postId,
          mediaId: media.id,
          guestName: targetGuest.name,
        },
      })
      .catch(() => {})
  }

  return NextResponse.json({
    tag: {
      id: tag.id,
      guestId: targetGuest.id,
      guestName: targetGuest.name,
      faceId: tag.faceId,
      source: tag.source,
    },
  })
}

export async function DELETE(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    mediaId?: string
    guestId?: string
  } | null

  if (!body?.mediaId || !body?.guestId) {
    return NextResponse.json({ error: 'Missing mediaId or guestId' }, { status: 400 })
  }

  const existing = await db.tag.findUnique({
    where: { mediaId_guestId: { mediaId: body.mediaId, guestId: body.guestId } },
  })
  if (!existing) {
    return NextResponse.json({ removed: false })
  }

  await db.tag.delete({ where: { id: existing.id } })

  if (existing.faceId) {
    await db.faceDecline.upsert({
      where: { faceId_guestId: { faceId: existing.faceId, guestId: body.guestId } },
      update: {},
      create: { faceId: existing.faceId, guestId: body.guestId },
    })
    await db.face.update({
      where: { id: existing.faceId },
      data: { isLocked: false },
    })
  }

  return NextResponse.json({
    removed: true,
    previous: {
      mediaId: existing.mediaId,
      guestId: existing.guestId,
      faceId: existing.faceId,
    },
  })
}
