import { NextResponse } from 'next/server'
import { getOptionalSessionIdentity } from '@/lib/auth'
import {
  abortR2MultipartUpload,
  completeR2MultipartUpload,
  signR2ViewUrl,
} from '@/lib/r2'
import { createMuxAssetFromR2Url } from '@/lib/mux'
import { signUploadTicket, verifyUploadTicket } from '@/lib/uploadTicket'

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    mediaId?: string
    r2Key?: string
    uploadId?: string
    multipartTicket?: string
    abort?: boolean
    parts?: Array<{ PartNumber: number; ETag: string }>
  } | null

  if (!body?.mediaId || !body?.r2Key || !body.r2Key.startsWith('media/v_') || !body.uploadId) {
    return NextResponse.json({ error: 'Invalid multipart completion payload' }, { status: 400 })
  }

  if (
    !verifyUploadTicket(body.multipartTicket, {
      familyId: session.familyId,
      mediaId: body.mediaId,
      r2Key: body.r2Key,
      kind: 'video_multipart',
      uploadId: body.uploadId,
    })
  ) {
    return NextResponse.json({ error: 'Invalid or expired multipart authorization' }, { status: 403 })
  }

  if (body.abort) {
    await abortR2MultipartUpload(body.r2Key, body.uploadId).catch(() => {})
    return NextResponse.json({ aborted: true })
  }

  if (!Array.isArray(body.parts) || body.parts.length === 0) {
    return NextResponse.json({ error: 'Missing parts' }, { status: 400 })
  }

  try {
    await completeR2MultipartUpload(body.r2Key, body.uploadId, body.parts)
    const signedR2Url = await signR2ViewUrl(body.r2Key)
    const { muxAssetId, muxPlaybackId } = await createMuxAssetFromR2Url({
      inputUrl: signedR2Url,
      passthrough: body.mediaId,
    })

    const uploadTicket = signUploadTicket({
      familyId: session.familyId,
      mediaId: body.mediaId,
      r2Key: body.r2Key,
      kind: 'video',
      muxAssetId,
      muxPlaybackId,
    })

    return NextResponse.json({
      mediaId: body.mediaId,
      r2Key: body.r2Key,
      uploadTicket,
      muxAssetId,
      muxPlaybackId,
    })
  } catch (error) {
    console.error('Failed to complete video upload / ingest into Mux:', error)
    return NextResponse.json({ error: 'Failed to finalize video upload.' }, { status: 500 })
  }
}
