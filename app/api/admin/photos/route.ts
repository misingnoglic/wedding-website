import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAdminSession } from '@/lib/auth'
import { signR2ViewUrl } from '@/lib/r2'
import { enqueueFaceJobs, triggerGlobalRegroup } from '@/lib/faceQueue'

export async function GET() {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const [statusCounts, unnamedGroups, unsureFaces, settings, recentPosts, guests] =
    await Promise.all([
      db.media.groupBy({
        by: ['faceStatus'],
        where: { kind: { in: ['photo', 'profile', 'seed'] } },
        _count: { _all: true },
      }),
      db.faceGroup.findMany({
        where: { guestId: null, kind: 'person', faceCount: { gt: 0 } },
        orderBy: [{ faceCount: 'desc' }, { createdAt: 'desc' }],
        take: 40,
        include: {
          faces: {
            take: 8,
            orderBy: { qualityScore: 'desc' },
            include: {
              media: {
                select: { id: true, kind: true, r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
              },
            },
          },
        },
      }),
      db.face.findMany({
        where: { state: 'unsure' },
        orderBy: { qualityScore: 'desc' },
        take: 30,
        include: {
          media: {
            select: { id: true, r2ThumbKey: true, r2DisplayKey: true, r2OriginalKey: true },
          },
        },
      }),
      db.faceSettings.findUnique({ where: { id: 'default' } }),
      db.post.findMany({
        orderBy: [{ pinnedAt: 'desc' }, { createdAt: 'desc' }],
        take: 40,
        include: {
          postedBy: { select: { name: true } },
          media: { take: 1, select: { r2ThumbKey: true, r2OriginalKey: true } },
          _count: { select: { media: true, comments: true, likes: true } },
        },
      }),
      db.guest.findMany({
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ])

  const counts = { waiting: 0, processing: 0, done: 0, failed: 0 }
  for (const row of statusCounts) {
    if (row.faceStatus in counts) {
      counts[row.faceStatus as keyof typeof counts] = row._count._all
    }
  }

  const signKey = async (k: string | null | undefined) =>
    k ? signR2ViewUrl(k).catch(() => null) : null

  const groupsPayload = await Promise.all(
    unnamedGroups.map(async (g) => ({
      id: g.id,
      faceCount: g.faceCount,
      faces: await Promise.all(
        g.faces.map(async (f) => ({
          id: f.id,
          mediaId: f.mediaId,
          mediaKind: f.media.kind,
          boxX: f.boxX,
          boxY: f.boxY,
          boxW: f.boxW,
          boxH: f.boxH,
          qualityScore: f.qualityScore,
          photoUrl: await signKey(
            f.media.r2ThumbKey ?? f.media.r2DisplayKey ?? f.media.r2OriginalKey
          ),
        }))
      ),
    }))
  )

  const unsurePayload = await Promise.all(
    unsureFaces.map(async (f) => ({
      id: f.id,
      mediaId: f.mediaId,
      boxX: f.boxX,
      boxY: f.boxY,
      boxW: f.boxW,
      boxH: f.boxH,
      qualityReason: f.qualityReason,
      photoUrl: await signKey(
        f.media.r2ThumbKey ?? f.media.r2DisplayKey ?? f.media.r2OriginalKey
      ),
    }))
  )

  const postsPayload = await Promise.all(
    recentPosts.map(async (p) => ({
      id: p.id,
      postedByName: p.postedBy.name,
      caption: p.caption,
      event: p.event,
      isProfessional: p.isProfessional,
      pinnedAt: p.pinnedAt ? p.pinnedAt.toISOString() : null,
      hiddenAt: p.hiddenAt ? p.hiddenAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
      mediaCount: p._count.media,
      likeCount: p._count.likes,
      commentCount: p._count.comments,
      thumbUrl: await signKey(p.media[0]?.r2ThumbKey ?? p.media[0]?.r2OriginalKey),
    }))
  )

  return NextResponse.json({
    counts,
    unnamedGroups: groupsPayload,
    unsureFaces: unsurePayload,
    settings: settings ?? {
      id: 'default',
      groupingCutoff: 0.54,
      autoTagCutoff: 0.52,
      askBandTop: 0.58,
      confirmationsNeeded: 3,
      maxPeopleAskedPerUpload: 5,
    },
    posts: postsPayload,
    guests,
  })
}

export async function POST(req: Request) {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const action = typeof body?.action === 'string' ? body.action : ''

  switch (action) {
    case 'name_group': {
      const groupId = String(body?.groupId || '')
      const guestId = String(body?.guestId || '')
      if (!groupId || !guestId) {
        return NextResponse.json({ error: 'Missing groupId or guestId' }, { status: 400 })
      }

      // If this guest already has a group, merge into their primary group; otherwise name this group
      const existingGuestGroup = await db.faceGroup.findFirst({
        where: { guestId, kind: 'person', NOT: { id: groupId } },
        orderBy: { confirmedCount: 'desc' },
      })

      const targetGroupId = existingGuestGroup ? existingGuestGroup.id : groupId
      if (existingGuestGroup) {
        await db.face.updateMany({
          where: { groupId },
          data: { groupId: targetGroupId, isLocked: true },
        })
        await db.faceGroup.delete({ where: { id: groupId } }).catch(() => {})
      } else {
        await db.faceGroup.update({
          where: { id: groupId },
          data: { guestId },
        })
        await db.face.updateMany({
          where: { groupId },
          data: { isLocked: true },
        })
      }

      const groupFaces = await db.face.findMany({
        where: { groupId: targetGroupId },
        include: { media: { select: { id: true, kind: true } } },
      })

      // Confirm tags on photo media (seed/profile media never get public feed tags)
      for (const f of groupFaces) {
        if (f.media.kind === 'photo') {
          await db.tag.upsert({
            where: { mediaId_guestId: { mediaId: f.mediaId, guestId } },
            update: { faceId: f.id, source: 'confirmed' },
            create: { mediaId: f.mediaId, guestId, faceId: f.id, source: 'confirmed' },
          })
        }
      }

      const distinctMedia = new Set(groupFaces.map((f) => f.mediaId))
      await db.faceGroup.update({
        where: { id: targetGroupId },
        data: { faceCount: groupFaces.length, confirmedCount: distinctMedia.size },
      })

      await db.$executeRaw`
        UPDATE "FaceGroup"
        SET centroid = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${targetGroupId} AND embedding IS NOT NULL),
            "confirmedCentroid" = (SELECT AVG(embedding) FROM "Face" WHERE "groupId" = ${targetGroupId} AND "isLocked" = true AND embedding IS NOT NULL),
            "updatedAt" = now()
        WHERE id = ${targetGroupId}
      `

      return NextResponse.json({ ok: true, targetGroupId })
    }

    case 'mark_group_kind': {
      const groupId = String(body?.groupId || '')
      const kind = String(body?.kind || '')
      if (!groupId || !['not_a_guest', 'not_a_face'].includes(kind)) {
        return NextResponse.json({ error: 'Invalid groupId or kind' }, { status: 400 })
      }
      await db.faceGroup.update({
        where: { id: groupId },
        data: { kind, guestId: null },
      })
      await db.face.updateMany({
        where: { groupId },
        data: { state: 'dismissed', isLocked: true },
      })
      return NextResponse.json({ ok: true })
    }

    case 'split_face': {
      const faceId = String(body?.faceId || '')
      if (!faceId) return NextResponse.json({ error: 'Missing faceId' }, { status: 400 })
      const face = await db.face.findUnique({ where: { id: faceId } })
      if (!face) return NextResponse.json({ error: 'Face not found' }, { status: 404 })

      const newGroup = await db.faceGroup.create({
        data: { kind: 'person', faceCount: 1, confirmedCount: 0 },
      })
      await db.face.update({
        where: { id: faceId },
        data: { groupId: newGroup.id, isLocked: true },
      })
      if (face.groupId) {
        const remaining = await db.face.count({ where: { groupId: face.groupId } })
        await db.faceGroup.update({
          where: { id: face.groupId },
          data: { faceCount: remaining },
        })
      }
      return NextResponse.json({ ok: true, newGroupId: newGroup.id })
    }

    case 'reprocess_all': {
      const rows = await db.media.findMany({
        where: { kind: { in: ['photo', 'profile', 'seed'] } },
        select: { id: true },
      })
      await db.media.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { faceStatus: 'waiting', faceAttempts: 0, faceLastError: null },
      })
      await enqueueFaceJobs(rows.map((r) => r.id))
      return NextResponse.json({ ok: true, queued: rows.length })
    }

    case 'regroup_all': {
      const res = await triggerGlobalRegroup()
      return NextResponse.json(res, { status: res.ok ? 200 : 502 })
    }

    case 'update_settings': {
      const parseFloatInRange = (val: unknown, fallback: number, min: number, max: number) => {
        const n = val === undefined || val === null || val === '' ? fallback : Number(val)
        if (!Number.isFinite(n) || n < min || n > max) return null
        return n
      }
      const parseIntInRange = (val: unknown, fallback: number, min: number, max: number) => {
        const n = val === undefined || val === null || val === '' ? fallback : Number(val)
        if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null
        return n
      }

      const groupingCutoff = parseFloatInRange(body?.groupingCutoff, 0.54, 0.2, 0.9)
      const autoTagCutoff = parseFloatInRange(body?.autoTagCutoff, 0.52, 0.2, 0.9)
      const askBandTop = parseFloatInRange(body?.askBandTop, 0.58, 0.2, 0.95)
      const confirmationsNeeded = parseIntInRange(body?.confirmationsNeeded, 3, 1, 10)
      const maxPeopleAskedPerUpload = parseIntInRange(body?.maxPeopleAskedPerUpload, 5, 1, 15)

      if (
        groupingCutoff === null ||
        autoTagCutoff === null ||
        askBandTop === null ||
        confirmationsNeeded === null ||
        maxPeopleAskedPerUpload === null
      ) {
        return NextResponse.json(
          {
            error:
              'Invalid settings: cutoffs must be between 0.20 and 0.90 (ask band top up to 0.95), and counts must be whole numbers.',
          },
          { status: 400 }
        )
      }
      const updated = await db.faceSettings.upsert({
        where: { id: 'default' },
        update: {
          groupingCutoff,
          autoTagCutoff,
          askBandTop,
          confirmationsNeeded,
          maxPeopleAskedPerUpload,
        },
        create: {
          id: 'default',
          groupingCutoff,
          autoTagCutoff,
          askBandTop,
          confirmationsNeeded,
          maxPeopleAskedPerUpload,
        },
      })
      return NextResponse.json({ ok: true, settings: updated })
    }

    case 'toggle_pin': {
      const postId = String(body?.postId || '')
      const post = await db.post.findUnique({ where: { id: postId }, select: { pinnedAt: true } })
      if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 })

      if (!post.pinnedAt) {
        const pinnedCount = await db.post.count({ where: { pinnedAt: { not: null } } })
        if (pinnedCount >= 3) {
          return NextResponse.json(
            { error: 'Maximum 3 pinned posts at a time. Unpin one first.' },
            { status: 400 }
          )
        }
      }

      const updated = await db.post.update({
        where: { id: postId },
        data: { pinnedAt: post.pinnedAt ? null : new Date() },
        select: { id: true, pinnedAt: true },
      })
      return NextResponse.json({ ok: true, pinnedAt: updated.pinnedAt })
    }

    case 'toggle_hide_post': {
      const postId = String(body?.postId || '')
      const post = await db.post.findUnique({ where: { id: postId }, select: { hiddenAt: true } })
      if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 })
      const updated = await db.post.update({
        where: { id: postId },
        data: { hiddenAt: post.hiddenAt ? null : new Date() },
        select: { id: true, hiddenAt: true },
      })
      return NextResponse.json({ ok: true, hiddenAt: updated.hiddenAt })
    }

    case 'seed_create': {
      const items = Array.isArray(body?.items)
        ? (body.items as Array<{ mediaId: string; r2OriginalKey: string; filename?: string }>)
        : []
      if (items.length === 0) {
        return NextResponse.json({ error: 'No seed items' }, { status: 400 })
      }
      await db.media.createMany({
        data: items.map((item) => ({
          id: item.mediaId,
          kind: 'seed',
          r2OriginalKey: item.r2OriginalKey,
          originalFilename: item.filename ?? null,
          faceStatus: 'waiting',
        })),
      })
      await enqueueFaceJobs(items.map((i) => i.mediaId))
      return NextResponse.json({ ok: true, queued: items.length })
    }

    case 'pro_import': {
      const photographerCredit = String(body?.photographerCredit || 'Wedding Photographer').trim()
      const event = String(body?.event || 'WEDDING')
      const caption = typeof body?.caption === 'string' && body.caption.trim() ? body.caption.trim() : null
      const items = Array.isArray(body?.items)
        ? (body.items as Array<{ mediaId: string; r2OriginalKey: string; filename?: string }>)
        : []
      if (items.length === 0) {
        return NextResponse.json({ error: 'No photos to import' }, { status: 400 })
      }
      const adminGuest = await db.guest.findFirst({
        where: { family: { isAdmin: true } },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      })
      if (!adminGuest) {
        return NextResponse.json({ error: 'No admin guest record found' }, { status: 400 })
      }
      const post = await db.post.create({
        data: {
          postedByGuestId: adminGuest.id,
          caption,
          event,
          isProfessional: true,
          photographerCredit,
          media: {
            create: items.map((item, idx) => ({
              id: item.mediaId,
              kind: 'photo',
              r2OriginalKey: item.r2OriginalKey,
              originalFilename: item.filename ?? null,
              faceStatus: 'waiting',
              sortOrder: idx,
            })),
          },
        },
        select: { id: true, media: { select: { id: true } } },
      })
      await enqueueFaceJobs(post.media.map((m) => m.id))
      return NextResponse.json({ ok: true, postId: post.id, queued: post.media.length })
    }

    default:
      return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }
}
