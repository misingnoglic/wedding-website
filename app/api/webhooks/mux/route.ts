import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyMuxWebhookSignature } from '@/lib/mux'

interface MuxWebhookPayload {
  type?: string
  data?: {
    id?: string
    passthrough?: string
    duration?: number
    playback_ids?: Array<{ id: string; policy?: string }>
    tracks?: Array<{ type?: string; max_width?: number; max_height?: number }>
  }
}

export async function POST(req: Request) {
  const rawBody = await req.text()
  const sig = req.headers.get('mux-signature')
  if (!verifyMuxWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let event: MuxWebhookPayload
  try {
    event = JSON.parse(rawBody) as MuxWebhookPayload
  } catch {
    return NextResponse.json({ error: 'Malformed JSON' }, { status: 400 })
  }
  const type = event.type || ''
  const data = event.data

  if (!data) {
    return NextResponse.json({ ok: true })
  }

  try {
    if (type === 'video.asset.ready' && data.id) {
      const playback = data.playback_ids?.[0]
      const videoTrack = data.tracks?.find((t) => t.type === 'video')
      const where = data.passthrough
        ? { OR: [{ muxAssetId: data.id }, { id: data.passthrough }] }
        : { muxAssetId: data.id }

      const updated = await db.media.updateMany({
        where,
        data: {
          muxAssetId: data.id,
          muxPlaybackId: playback?.id ?? null,
          muxStatus: 'ready',
          durationSec: typeof data.duration === 'number' ? data.duration : null,
          width: videoTrack?.max_width ?? null,
          height: videoTrack?.max_height ?? null,
        },
      })
      if (updated.count === 0) {
        // Post creation hasn't committed the Media row yet; return 503 so Mux retries with backoff
        return NextResponse.json({ error: 'Media row not created yet; retry' }, { status: 503 })
      }
    } else if (type === 'video.asset.errored' && data.id) {
      const where = data.passthrough
        ? { OR: [{ muxAssetId: data.id }, { id: data.passthrough }] }
        : { muxAssetId: data.id }
      const updated = await db.media.updateMany({
        where,
        data: { muxStatus: 'errored' },
      })
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Media row not created yet; retry' }, { status: 503 })
      }
    }
  } catch (error) {
    console.error('Mux webhook error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
