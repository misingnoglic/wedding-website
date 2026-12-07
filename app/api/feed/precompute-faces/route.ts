import { NextResponse } from 'next/server'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { verifyUploadTicket } from '@/lib/uploadTicket'

export const maxDuration = 120

// Statelessly pre-computes JPEG variants and face embeddings in the Python faces
// service and caches them in Upstash Redis (2h TTL) while a guest is still editing
// their draft post — zero Postgres rows or FaceGroup changes until they tap Post.
export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    mediaId?: string
    r2Key?: string
    uploadTicket?: string
  } | null

  if (!body?.mediaId || !body?.r2Key) {
    return NextResponse.json({ error: 'Missing mediaId or r2Key' }, { status: 400 })
  }

  if (
    !verifyUploadTicket(body.uploadTicket, {
      familyId: session.familyId,
      mediaId: body.mediaId,
      r2Key: body.r2Key,
      kind: 'photo',
    })
  ) {
    return NextResponse.json({ error: 'Invalid upload ticket' }, { status: 403 })
  }

  const facesUrl = process.env.FACES_URL
  if (!facesUrl) {
    return NextResponse.json({ ok: true, skipped: true })
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (process.env.FACE_SERVICE_SECRET) {
    headers['x-face-secret'] = process.env.FACE_SERVICE_SECRET
  }

  try {
    const res = await fetch(`${facesUrl.replace(/\/$/, '')}/precompute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mediaId: body.mediaId, r2Key: body.r2Key }),
    })
    const detail = await res.json().catch(() => null)
    return NextResponse.json({ ok: res.ok, detail }, { status: res.ok ? 200 : 502 })
  } catch (err) {
    console.warn('Precompute face extraction failed (non-fatal):', err)
    return NextResponse.json({ ok: false }, { status: 202 })
  }
}
