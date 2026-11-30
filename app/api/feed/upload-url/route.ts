import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { Redis } from '@upstash/redis'
import { Ratelimit } from '@upstash/ratelimit'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { mediaOriginalKey, signR2UploadUrl } from '@/lib/r2'
import { inferExtensionFromMimeOrName } from '@/lib/feedEvents'

const redisUrl = process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN
const uploadRatelimit =
  redisUrl && redisToken
    ? new Ratelimit({
        redis: new Redis({ url: redisUrl, token: redisToken }),
        limiter: Ratelimit.slidingWindow(120, '10 m'),
        prefix: 'feed-upload',
      })
    : null

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  if (uploadRatelimit && !session.isAdmin) {
    const { success } = await uploadRatelimit.limit(session.familyId)
    if (!success) {
      return NextResponse.json(
        { error: 'Too many uploads right now. Please wait a few minutes and try again.' },
        { status: 429 }
      )
    }
  }

  const body = (await req.json().catch(() => null)) as {
    filename?: string
    mimeType?: string
    kind?: string
  } | null

  const kind =
    body?.kind === 'profile' || (body?.kind === 'seed' && session.isAdmin) ? body.kind : 'photo'
  const mimeType =
    typeof body?.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim()
      : 'image/jpeg'
  const ext = inferExtensionFromMimeOrName(mimeType, body?.filename)
  const mediaId = `m_${crypto.randomBytes(12).toString('base64url')}`
  const r2Key = mediaOriginalKey(mediaId, ext, kind)

  try {
    const uploadUrl = await signR2UploadUrl(r2Key, mimeType)
    return NextResponse.json({ mediaId, r2Key, uploadUrl })
  } catch (error) {
    console.error('Failed to sign R2 upload URL:', error)
    return NextResponse.json({ error: 'Storage is not configured yet.' }, { status: 500 })
  }
}
