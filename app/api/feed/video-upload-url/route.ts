import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { createMuxDirectUpload } from '@/lib/mux'

export async function POST(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const origin = req.headers.get('origin') || 'https://www.aryachrista.wedding'
  const mediaId = `v_${crypto.randomBytes(12).toString('base64url')}`

  try {
    const { muxUploadId, uploadUrl } = await createMuxDirectUpload({
      corsOrigin: origin,
      passthrough: mediaId,
    })
    return NextResponse.json({ mediaId, muxUploadId, uploadUrl })
  } catch (error) {
    console.error('Failed to create Mux direct upload:', error)
    return NextResponse.json({ error: 'Video upload is not configured yet.' }, { status: 500 })
  }
}
