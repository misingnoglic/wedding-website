import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { recordTagNotification } from '@/lib/feedNotifications'
import { backfillAutoTagsForGuest } from '@/lib/faceAutoTag'

async function refreshFaceGroupStats(groupId: string): Promise<void> {
  const [faceCount, confirmedMedia] = await Promise.all([
    db.face.count({ where: { groupId } }),
    db.face.findMany({
      where: { groupId, isLocked: true },
      select: { mediaId: true },
      distinct: ['mediaId'],
    }),
  ])

  await db.faceGroup.update({
    where: { id: groupId },
    data: { faceCount, confirmedCount: confirmedMedia.length },
  })

  await db.$executeRaw`
    UPDATE "FaceGroup"
    SET centroid = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${groupId} AND embedding IS NOT NULL),
        "confirmedCentroid" = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${groupId} AND "isLocked" = true AND embedding IS NOT NULL),
        "updatedAt" = now()
    WHERE id = ${groupId}
  `
}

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

  const existingTagForGuest = await db.tag.findUnique({
    where: { mediaId_guestId: { mediaId: media.id, guestId: targetGuest.id } },
    select: { id: true, faceId: true },
  })

  if (body.faceId) {
    // Ensure the face actually belongs to this photo
    const face = await db.face.findFirst({
      where: { id: body.faceId, mediaId: media.id },
      select: { id: true, groupId: true },
    })
    if (!face) {
      return NextResponse.json({ error: 'Face does not belong to this photo' }, { status: 400 })
    }

    const priorGroupId = face.groupId

    // Remove any previous guest's tag attached to this same face (e.g. retagging Bob -> Carol)
    await db.tag.deleteMany({
      where: {
        mediaId: media.id,
        faceId: body.faceId,
        NOT: { guestId: targetGuest.id },
      },
    })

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

    // If this guest was previously tagged on a DIFFERENT face in the same photo, unlock & detach that old face
    if (existingTagForGuest?.faceId && existingTagForGuest.faceId !== body.faceId) {
      const oldGuestFace = await db.face.findUnique({
        where: { id: existingTagForGuest.faceId },
        select: { groupId: true },
      })
      await db.face.update({
        where: { id: existingTagForGuest.faceId },
        data: { isLocked: false, groupId: null },
      })
      if (oldGuestFace?.groupId && oldGuestFace.groupId !== group.id) {
        await refreshFaceGroupStats(oldGuestFace.groupId)
      }
    }

    await refreshFaceGroupStats(group.id)
    if (priorGroupId && priorGroupId !== group.id) {
      await refreshFaceGroupStats(priorGroupId)
    }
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

  // Queue a batched notification only for newly-added tags (skip self-tags and re-confirms)
  if (!existingTagForGuest && media.kind === 'photo' && targetGuest.id !== actor?.id) {
    await recordTagNotification({
      postId: media.postId,
      mediaId: media.id,
      targetGuestId: targetGuest.id,
      targetFamilyId: targetGuest.familyId,
      actorGuestId: actor?.id ?? null,
      actorGuestName: actor?.name ?? null,
    }).catch(() => {})
  }

  // Retroactively auto-tag older photos once this guest has enough confirmed faces
  if (body.faceId) {
    await backfillAutoTagsForGuest(targetGuest.id).catch(() => {})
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
    const face = await db.face.findUnique({
      where: { id: existing.faceId },
      select: { groupId: true },
    })
    await db.faceDecline.upsert({
      where: { faceId_guestId: { faceId: existing.faceId, guestId: body.guestId } },
      update: {},
      create: { faceId: existing.faceId, guestId: body.guestId },
    })
    await db.face.update({
      where: { id: existing.faceId },
      data: { isLocked: false, groupId: null },
    })
    if (face?.groupId) {
      await refreshFaceGroupStats(face.groupId)
    }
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
