import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { mediaOriginalKey, startR2MultipartUpload } from '@/lib/r2'
import { inferExtensionFromMimeOrName } from '@/lib/feedEvents'
import { signUploadTicket } from '@/lib/uploadTicket'

const PART_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB per resumable chunk

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    filename?: string
    mimeType?: string
  } | null

  const mimeType =
    typeof body?.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim()
      : 'video/mp4'
  const ext = inferExtensionFromMimeOrName(mimeType, body?.filename)
  const mediaId = `v_${crypto.randomBytes(12).toString('base64url')}`
  const r2Key = mediaOriginalKey(mediaId, ext, 'video')

  try {
    const uploadId = await startR2MultipartUpload(r2Key, mimeType)
    const multipartTicket = signUploadTicket({
      familyId: session.familyId,
      mediaId,
      r2Key,
      kind: 'video_multipart',
      uploadId,
    })
    return NextResponse.json({
      mediaId,
      r2Key,
      uploadId,
      multipartTicket,
      partSize: PART_SIZE_BYTES,
    })
  } catch (error) {
    console.error('Failed to start R2 multipart video upload:', error)
    return NextResponse.json({ error: 'Could not start video upload.' }, { status: 500 })
  }
}
