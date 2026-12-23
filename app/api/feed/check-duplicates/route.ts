import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as { hashes?: unknown } | null
  const hashes = Array.isArray(body?.hashes)
    ? body.hashes.filter((h): h is string => typeof h === 'string' && h.length >= 16).slice(0, 1000)
    : []

  if (hashes.length === 0) {
    return NextResponse.json({ existingHashes: [] })
  }

  const existing = await db.media.findMany({
    where: {
      contentHash: { in: hashes },
      kind: { in: ['photo', 'video'] },
    },
    select: { contentHash: true },
  })

  return NextResponse.json({
    existingHashes: existing
      .map((m) => m.contentHash)
      .filter((h): h is string => Boolean(h)),
  })
}
