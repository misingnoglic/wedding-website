import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { signR2ViewUrl } from '@/lib/r2'

export async function GET(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const rawIds = searchParams.get('mediaIds') || ''
  const mediaIds = rawIds
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50)
  const mineMode = searchParams.get('mine') === '1'
  const requestedLimit = Number.parseInt(searchParams.get('limit') || '', 10)

  if (mediaIds.length === 0 && !mineMode) {
    return NextResponse.json({ done: true, processed: 0, total: 0, foundGuests: [], questions: [] })
  }

  const mediaWhere =
    mediaIds.length > 0
      ? { id: { in: mediaIds }, kind: 'photo', post: { hiddenAt: null } }
      : {
          kind: 'photo',
          faceStatus: 'done',
          post: {
            hiddenAt: null,
            ...(session.guestId
              ? { postedByGuestId: session.guestId }
              : { postedBy: { familyId: session.familyId } }),
          },
        }

  const [settings, mediaRows] = await Promise.all([
    db.faceSettings.findUnique({ where: { id: 'default' } }),
    db.media.findMany({
      where: mediaWhere,
      orderBy: { createdAt: 'desc' },
      ...(mediaIds.length === 0 ? { take: 40 } : {}),
      include: {
        tags: {
          include: { guest: { select: { id: true, name: true } } },
        },
        faces: {
          where: { state: 'grouped' },
          include: {
            group: {
              include: { guest: { select: { id: true, name: true } } },
            },
            declines: { select: { guestId: true } },
          },
        },
      },
    }),
  ])

  const defaultLimit = mediaIds.length > 0 ? (settings?.maxPeopleAskedPerUpload ?? 5) : 2
  const maxPeople =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, settings?.maxPeopleAskedPerUpload ?? 5)
      : defaultLimit
  const confirmationsNeeded = settings?.confirmationsNeeded ?? 3

  const processed = mediaRows.filter(
    (m) => m.faceStatus === 'done' || m.faceStatus === 'failed' || m.faceStatus === 'skipped'
  ).length

  // "What your photos did": unique guests tagged across this upload
  const foundMap = new Map<string, string>()
  for (const m of mediaRows) {
    for (const t of m.tags) {
      foundMap.set(t.guestId, t.guest.name)
    }
  }

  // Group untagged good faces by groupId across the batch, pick the clearest face per person
  type Bucket = {
    key: string
    photoCount: number
    bestFace: {
      faceId: string
      mediaId: string
      r2Key: string | null
      boxX: number
      boxY: number
      boxW: number
      boxH: number
      qualityScore: number
      suggestedGuestId: string | null
      suggestedGuestName: string | null
    }
  }

  const buckets = new Map<string, Bucket>()

  for (const m of mediaRows) {
    const taggedFaceIds = new Set(m.tags.map((t) => t.faceId).filter(Boolean))
    const taggedGuestIds = new Set(m.tags.map((t) => t.guestId))
    const r2Key = m.r2DisplayKey ?? m.r2ThumbKey ?? m.r2OriginalKey

    for (const f of m.faces) {
      if (taggedFaceIds.has(f.id)) continue
      if (f.group && f.group.kind !== 'person') continue
      const declined = new Set(f.declines.map((d) => d.guestId))

      const groupGuestId = f.group?.guestId ?? null
      const groupGuestName = f.group?.guest?.name ?? null
      const isAlreadyAutoCovered =
        groupGuestId !== null &&
        (taggedGuestIds.has(groupGuestId) ||
          declined.has(groupGuestId) ||
          (f.group?.confirmedCount ?? 0) >= confirmationsNeeded)

      if (isAlreadyAutoCovered && taggedGuestIds.has(groupGuestId!)) continue

      const suggestedGuestId =
        groupGuestId && !declined.has(groupGuestId) && !taggedGuestIds.has(groupGuestId)
          ? groupGuestId
          : null
      const suggestedGuestName = suggestedGuestId ? groupGuestName : null

      const bucketKey = f.groupId ?? f.id
      const existing = buckets.get(bucketKey)
      if (!existing) {
        buckets.set(bucketKey, {
          key: bucketKey,
          photoCount: 1,
          bestFace: {
            faceId: f.id,
            mediaId: m.id,
            r2Key,
            boxX: f.boxX,
            boxY: f.boxY,
            boxW: f.boxW,
            boxH: f.boxH,
            qualityScore: f.qualityScore,
            suggestedGuestId,
            suggestedGuestName,
          },
        })
      } else {
        existing.photoCount += 1
        if (f.qualityScore > existing.bestFace.qualityScore) {
          existing.bestFace = {
            faceId: f.id,
            mediaId: m.id,
            r2Key,
            boxX: f.boxX,
            boxY: f.boxY,
            boxW: f.boxW,
            boxH: f.boxH,
            qualityScore: f.qualityScore,
            suggestedGuestId,
            suggestedGuestName,
          }
        }
      }
    }
  }

  // Yes/no suggestions first, then most photos in batch, capped at maxPeople (5)
  const ordered = Array.from(buckets.values())
    .sort((a, b) => {
      const aHasSuggestion = a.bestFace.suggestedGuestId ? 1 : 0
      const bHasSuggestion = b.bestFace.suggestedGuestId ? 1 : 0
      if (aHasSuggestion !== bHasSuggestion) return bHasSuggestion - aHasSuggestion
      return b.photoCount - a.photoCount
    })
    .slice(0, maxPeople)

  const questions = await Promise.all(
    ordered.map(async (b) => ({
      faceId: b.bestFace.faceId,
      mediaId: b.bestFace.mediaId,
      photoUrl: b.bestFace.r2Key ? await signR2ViewUrl(b.bestFace.r2Key).catch(() => null) : null,
      boxX: b.bestFace.boxX,
      boxY: b.bestFace.boxY,
      boxW: b.bestFace.boxW,
      boxH: b.bestFace.boxH,
      photoCount: b.photoCount,
      suggestedGuestId: b.bestFace.suggestedGuestId,
      suggestedGuestName: b.bestFace.suggestedGuestName,
    }))
  )

  return NextResponse.json({
    done: processed >= mediaRows.length,
    processed,
    total: mediaRows.length,
    foundGuests: Array.from(foundMap.entries()).map(([id, name]) => ({ id, name })),
    questions,
  })
}
