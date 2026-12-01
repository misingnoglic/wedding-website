import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    faceId?: string
    guestId?: string
  } | null

  if (!body?.faceId || !body?.guestId) {
    return NextResponse.json({ error: 'Missing faceId or guestId' }, { status: 400 })
  }

  await db.faceDecline.upsert({
    where: { faceId_guestId: { faceId: body.faceId, guestId: body.guestId } },
    update: {},
    create: { faceId: body.faceId, guestId: body.guestId },
  })

  return NextResponse.json({ declined: true })
}
