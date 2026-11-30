import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { Redis } from '@upstash/redis'
import { Ratelimit } from '@upstash/ratelimit'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { mediaOriginalKey, signR2UploadUrl } from '@/lib/r2'
import { inferExtensionFromMimeOrName } from '@/lib/feedEvents'
import { signUploadTicket } from '@/lib/uploadTicket'

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
])
const MAX_PHOTO_BYTES = 50 * 1024 * 1024 // 50 MB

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
    fileSizeBytes?: number
    kind?: string
  } | null

  const kind =
    body?.kind === 'profile' || (body?.kind === 'seed' && session.isAdmin) ? body.kind : 'photo'
  const rawMime =
    typeof body?.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim().toLowerCase()
      : 'image/jpeg'

  // Older browsers sometimes report empty or application/octet-stream for HEIC;
  // allow those only if the filename has a recognized image extension.
  const extFromName = (body?.filename ?? '').split('.').pop()?.toLowerCase() ?? ''
  const mimeType =
    rawMime === 'application/octet-stream' && ['heic', 'heif', 'jpg', 'jpeg', 'png', 'webp'].includes(extFromName)
      ? extFromName === 'heic' || extFromName === 'heif'
        ? 'image/heic'
        : extFromName === 'png'
          ? 'image/png'
          : extFromName === 'webp'
            ? 'image/webp'
            : 'image/jpeg'
      : rawMime

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return NextResponse.json(
      { error: 'Unsupported file type. Please upload JPEG, PNG, WebP, or HEIC photos.' },
      { status: 400 }
    )
  }

  let contentLength: number | undefined
  if (body?.fileSizeBytes !== undefined) {
    if (
      typeof body.fileSizeBytes !== 'number' ||
      !Number.isFinite(body.fileSizeBytes) ||
      body.fileSizeBytes <= 0 ||
      body.fileSizeBytes > MAX_PHOTO_BYTES
    ) {
      return NextResponse.json(
        { error: 'Photo is too large (maximum 50 MB per photo).' },
        { status: 400 }
      )
    }
    contentLength = Math.floor(body.fileSizeBytes)
  }

  const ext = inferExtensionFromMimeOrName(mimeType, body?.filename)
  const mediaId = `m_${crypto.randomBytes(12).toString('base64url')}`
  const r2Key = mediaOriginalKey(mediaId, ext, kind)

  try {
    const uploadUrl = await signR2UploadUrl(r2Key, mimeType, 900, contentLength)
    const uploadTicket = signUploadTicket({
      familyId: session.familyId,
      mediaId,
      r2Key,
      kind,
    })
    return NextResponse.json({ mediaId, r2Key, uploadUrl, uploadTicket })
  } catch (error) {
    console.error('Failed to sign R2 upload URL:', error)
    return NextResponse.json({ error: 'Storage is not configured yet.' }, { status: 500 })
  }
}
