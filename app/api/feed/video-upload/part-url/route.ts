import { NextResponse } from 'next/server'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { signR2UploadPartUrl } from '@/lib/r2'
import { verifyUploadTicket } from '@/lib/uploadTicket'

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
    partNumber?: number
  } | null

  if (
    !body?.mediaId ||
    !body?.r2Key ||
    !body.r2Key.startsWith('media/v_') ||
    !body.uploadId ||
    typeof body.partNumber !== 'number' ||
    body.partNumber < 1 ||
    body.partNumber > 10000
  ) {
    return NextResponse.json({ error: 'Invalid part request' }, { status: 400 })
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

  const uploadUrl = await signR2UploadPartUrl(body.r2Key, body.uploadId, body.partNumber)
  return NextResponse.json({ uploadUrl })
}
