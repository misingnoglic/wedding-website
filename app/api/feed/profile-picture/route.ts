import { NextResponse } from 'next/server'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { enqueueFaceJob } from '@/lib/faceQueue'
import { signR2ViewUrl } from '@/lib/r2'

export async function POST(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    guestId?: string
    mediaId?: string
    r2OriginalKey?: string
    filename?: string
  } | null

  const guestId = body?.guestId || session.guestId || session.family.guests[0]?.id
  const guest = session.family.guests.find((g) => g.id === guestId)
  if (!guest || !body?.mediaId || !body?.r2OriginalKey) {
    return NextResponse.json({ error: 'Invalid guest or media payload' }, { status: 400 })
  }

  const media = await db.media.create({
    data: {
      id: body.mediaId,
      kind: 'profile',
      r2OriginalKey: body.r2OriginalKey,
      originalFilename: body.filename ?? null,
      faceStatus: 'waiting',
    },
  })

  await db.guest.update({
    where: { id: guest.id },
    data: { profileMediaId: media.id },
  })

  after(() => enqueueFaceJob(media.id))

  const previewUrl = await signR2ViewUrl(body.r2OriginalKey).catch(() => null)
  return NextResponse.json({ ok: true, mediaId: media.id, previewUrl })
}

export async function DELETE(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as { guestId?: string } | null
  const guestId = body?.guestId || session.guestId || session.family.guests[0]?.id
  const guest = session.family.guests.find((g) => g.id === guestId)
  if (!guest) {
    return NextResponse.json({ error: 'Guest not found in family' }, { status: 404 })
  }

  await db.guest.update({
    where: { id: guest.id },
    data: { profileMediaId: null },
  })

  return NextResponse.json({ ok: true })
}
