import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOptionalSessionIdentity } from '@/lib/auth'
import { getMuxClient, signMuxToken } from '@/lib/mux'

export async function GET(req: Request) {
  const session = await getOptionalSessionIdentity()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const ids = (searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20)

  if (ids.length === 0) {
    return NextResponse.json({ videos: [] })
  }

  const rows = await db.media.findMany({
    where: {
      id: { in: ids },
      kind: 'video',
      post: { hiddenAt: null },
    },
    select: {
      id: true,
      muxAssetId: true,
      muxPlaybackId: true,
      muxStatus: true,
      durationSec: true,
      width: true,
      height: true,
    },
  })

  const canPollMux = Boolean(process.env.MUX_TOKEN_ID && process.env.MUX_TOKEN_SECRET)

  const videos = await Promise.all(
    rows.map(async (row) => {
      let muxStatus = row.muxStatus
      let muxPlaybackId = row.muxPlaybackId
      let durationSec = row.durationSec
      let width = row.width
      let height = row.height

      // If still preparing, check Mux directly (covers delayed webhooks and localhost dev)
      if (muxStatus === 'preparing' && row.muxAssetId && canPollMux) {
        try {
          const asset = await getMuxClient().video.assets.retrieve(row.muxAssetId)
          if (asset.status === 'ready') {
            const playbackId = asset.playback_ids?.[0]?.id ?? muxPlaybackId
            const videoTrack = asset.tracks?.find((t) => t.type === 'video')
            muxStatus = 'ready'
            muxPlaybackId = playbackId ?? null
            durationSec = typeof asset.duration === 'number' ? asset.duration : durationSec
            width = videoTrack?.max_width ?? width
            height = videoTrack?.max_height ?? height
            await db.media.update({
              where: { id: row.id },
              data: {
                muxStatus,
                muxPlaybackId,
                durationSec,
                width,
                height,
              },
            })
          } else if (asset.status === 'errored') {
            muxStatus = 'errored'
            await db.media.update({
              where: { id: row.id },
              data: { muxStatus: 'errored' },
            })
          }
        } catch (err) {
          console.warn(`Mux status check failed for ${row.muxAssetId}:`, err)
        }
      }

      const muxPlaybackToken =
        muxStatus === 'ready' && muxPlaybackId ? signMuxToken(muxPlaybackId, 'v') : null
      const muxThumbToken =
        muxStatus === 'ready' && muxPlaybackId
          ? signMuxToken(muxPlaybackId, 't', 60 * 60 * 6, { width: 640 })
          : null
      const posterUrl =
        muxStatus === 'ready' && muxPlaybackId
          ? muxThumbToken
            ? `https://image.mux.com/${muxPlaybackId}/thumbnail.jpg?token=${muxThumbToken}`
            : `https://image.mux.com/${muxPlaybackId}/thumbnail.jpg?width=640`
          : null

      return {
        id: row.id,
        muxStatus,
        muxPlaybackId,
        muxPlaybackToken,
        muxThumbToken,
        thumbUrl: posterUrl,
        displayUrl: posterUrl,
        durationSec,
        width,
        height,
      }
    })
  )

  return NextResponse.json({ videos })
}
