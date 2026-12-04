import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as { faceId?: string } | null
  const faceId = typeof body?.faceId === 'string' ? body.faceId : ''
  if (!faceId) {
    return NextResponse.json({ error: 'Missing faceId' }, { status: 400 })
  }

  const face = await db.face.findUnique({
    where: { id: faceId },
    select: {
      id: true,
      groupId: true,
      group: { select: { id: true, guestId: true, kind: true } },
      media: {
        select: {
          post: { select: { postedBy: { select: { familyId: true } } } },
        },
      },
    },
  })

  if (!face) {
    return NextResponse.json({ error: 'Face not found' }, { status: 404 })
  }

  const ownerFamilyId = face.media.post?.postedBy.familyId ?? null
  if (!session.isAdmin && ownerFamilyId !== session.familyId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Remove any tag attached to this face and lock it as dismissed so it won't be asked again
  await db.tag.deleteMany({ where: { faceId: face.id } })
  await db.face.update({
    where: { id: face.id },
    data: { state: 'dismissed', isLocked: true },
  })

  // If this face belongs to an unnamed person group:
  // - Admins mark the whole group `not_a_guest` immediately.
  // - Regular guests dismiss this face immediately, and once 3 faces in the group
  //   have been marked "not a guest" (state='dismissed', isLocked=true), permanently
  //   mark the whole group `not_a_guest` so nobody else is asked about them.
  let groupMarkedNotAGuest = false
  if (face.group && face.group.guestId === null && face.group.kind === 'person') {
    const dismissedCount = session.isAdmin
      ? 3
      : await db.face.count({
          where: { groupId: face.group.id, state: 'dismissed', isLocked: true },
        })
    if (dismissedCount >= 3) {
      await db.faceGroup.update({
        where: { id: face.group.id },
        data: { kind: 'not_a_guest' },
      })
      groupMarkedNotAGuest = true
    }
  }

  return NextResponse.json({ ok: true, groupMarkedNotAGuest })
}
