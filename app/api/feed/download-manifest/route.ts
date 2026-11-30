import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSession } from '@/lib/auth'
import { signR2ViewUrl } from '@/lib/r2'

const BATCH_SIZE = 50

export async function GET(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const scope = searchParams.get('scope') || 'me'
  const guestId = searchParams.get('guestId') || session.guestId || session.family.guests[0]?.id

  let mediaRows: Array<{
    id: string
    r2FullKey: string | null
    r2DisplayKey: string | null
    r2OriginalKey: string | null
    originalFilename: string | null
  }> = []

  if (scope === 'professional') {
    mediaRows = await db.media.findMany({
      where: {
        kind: 'photo',
        post: { isProfessional: true, hiddenAt: null },
      },
      select: {
        id: true,
        r2FullKey: true,
        r2DisplayKey: true,
        r2OriginalKey: true,
        originalFilename: true,
      },
      orderBy: [{ takenAt: 'asc' }, { createdAt: 'asc' }],
    })
  } else {
    if (!guestId) {
      return NextResponse.json({ total: 0, batches: [] })
    }
    mediaRows = await db.media.findMany({
      where: {
        kind: 'photo',
        post: { hiddenAt: null },
        tags: { some: { guestId } },
      },
      select: {
        id: true,
        r2FullKey: true,
        r2DisplayKey: true,
        r2OriginalKey: true,
        originalFilename: true,
      },
      orderBy: [{ takenAt: 'asc' }, { createdAt: 'asc' }],
    })
  }

  const items = (
    await Promise.all(
      mediaRows.map(async (m, idx) => {
        const key = m.r2FullKey ?? m.r2DisplayKey ?? m.r2OriginalKey
        if (!key) return null
        const url = await signR2ViewUrl(key).catch(() => null)
        if (!url) return null
        const cleanName = (m.originalFilename || `photo-${idx + 1}.jpg`).replace(/[^\w.-]/g, '_')
        return { filename: cleanName.endsWith('.jpg') ? cleanName : `${cleanName}.jpg`, url }
      })
    )
  ).filter((x): x is { filename: string; url: string } => x !== null)

  const batches: Array<{ part: number; items: Array<{ filename: string; url: string }> }> = []
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    batches.push({
      part: batches.length + 1,
      items: items.slice(i, i + BATCH_SIZE),
    })
  }

  return NextResponse.json({
    scope,
    total: items.length,
    batchSize: BATCH_SIZE,
    batches,
  })
}
