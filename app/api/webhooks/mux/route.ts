import { NextResponse } from 'next/server'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { db } from '@/lib/db'
import { signMuxToken, verifyMuxWebhookSignature } from '@/lib/mux'
import { getR2Bucket, getR2Client } from '@/lib/r2'

interface MuxWebhookPayload {
  type?: string
  data?: {
    id?: string
    passthrough?: string
    asset_id?: string
    duration?: number
    playback_ids?: Array<{ id: string; policy?: string }>
    tracks?: Array<{ type?: string; max_width?: number; max_height?: number }>
    static_renditions?: {
      status?: string
      files?: Array<{ name?: string; resolution?: string; status?: string }>
    }
  }
}

async function archiveRenditionToR2(
  mediaId: string,
  playbackId: string,
  renditionName: string,
  isSigned: boolean
) {
  const token = isSigned ? signMuxToken(playbackId, 'v') : null
  const url = `https://stream.mux.com/${playbackId}/${renditionName}${token ? `?token=${token}` : ''}`
  const res = await fetch(url)
  if (!res.ok || !res.body) return null

  const buf = Buffer.from(await res.arrayBuffer())
  const key = `media/${mediaId}/original.mp4`
  const client = getR2Client()
  await client.send(
    new PutObjectCommand({
      Bucket: getR2Bucket(),
      Key: key,
      Body: buf,
      ContentType: 'video/mp4',
    })
  )
  return key
}

export async function POST(req: Request) {
  const rawBody = await req.text()
  const sig = req.headers.get('mux-signature')
  if (!verifyMuxWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = JSON.parse(rawBody) as MuxWebhookPayload
  const type = event.type || ''
  const data = event.data

  if (!data) {
    return NextResponse.json({ ok: true })
  }

  try {
    if (type === 'video.upload.asset_created' && data.id && data.asset_id) {
      await db.media.updateMany({
        where: { muxUploadId: data.id },
        data: { muxAssetId: data.asset_id, muxStatus: 'preparing' },
      })
    } else if (type === 'video.asset.ready' && data.id) {
      const playback = data.playback_ids?.[0]
      const videoTrack = data.tracks?.find((t) => t.type === 'video')
      const where = data.passthrough
        ? { OR: [{ muxAssetId: data.id }, { id: data.passthrough }] }
        : { muxAssetId: data.id }

      await db.media.updateMany({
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
    } else if (type === 'video.asset.static_renditions.ready' && data.id) {
      const playback = data.playback_ids?.[0]
      const readyFile = data.static_renditions?.files?.find(
        (f) => f.status === 'ready' && f.name
      )
      if (playback?.id && readyFile?.name) {
        const media = await db.media.findFirst({
          where: data.passthrough
            ? { OR: [{ muxAssetId: data.id }, { id: data.passthrough }] }
            : { muxAssetId: data.id },
          select: { id: true, r2OriginalKey: true },
        })
        if (media && !media.r2OriginalKey) {
          const r2Key = await archiveRenditionToR2(
            media.id,
            playback.id,
            readyFile.name,
            playback.policy === 'signed'
          ).catch((err) => {
            console.error('Failed to archive Mux rendition to R2:', err)
            return null
          })
          if (r2Key) {
            await db.media.update({
              where: { id: media.id },
              data: { r2OriginalKey: r2Key },
            })
          }
        }
      }
    } else if (type === 'video.asset.errored' && data.id) {
      await db.media.updateMany({
        where: { muxAssetId: data.id },
        data: { muxStatus: 'errored' },
      })
    }
  } catch (error) {
    console.error('Mux webhook error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
