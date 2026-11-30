import crypto from 'node:crypto'
import Mux from '@mux/mux-node'

let cachedMux: Mux | null = null

export function getMuxClient(): Mux {
  if (cachedMux) return cachedMux
  const tokenId = process.env.MUX_TOKEN_ID
  const tokenSecret = process.env.MUX_TOKEN_SECRET
  if (!tokenId || !tokenSecret) {
    throw new Error('Missing MUX_TOKEN_ID or MUX_TOKEN_SECRET')
  }
  cachedMux = new Mux({ tokenId, tokenSecret })
  return cachedMux
}

export function hasMuxSigningKeys(): boolean {
  return Boolean(process.env.MUX_SIGNING_KEY_ID && process.env.MUX_SIGNING_PRIVATE_KEY)
}

function decodeSigningPrivateKey(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.startsWith('-----BEGIN')) {
    return trimmed.replace(/\\n/g, '\n')
  }
  return Buffer.from(trimmed, 'base64').toString('utf8')
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

// Sign a short-lived RS256 Mux playback JWT (video or thumbnail) using Node's native crypto.
export function signMuxToken(
  playbackId: string,
  audience: 'v' | 't' = 'v',
  expiresInSeconds = 60 * 60 * 6
): string | null {
  const keyId = process.env.MUX_SIGNING_KEY_ID
  const rawPrivateKey = process.env.MUX_SIGNING_PRIVATE_KEY
  if (!keyId || !rawPrivateKey) return null

  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId }))
  const payload = base64url(
    JSON.stringify({
      sub: playbackId,
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
      kid: keyId,
    })
  )
  const signingInput = `${header}.${payload}`
  const privateKey = decodeSigningPrivateKey(rawPrivateKey)
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey)
  return `${signingInput}.${base64url(signature)}`
}

export async function createMuxDirectUpload(options: { corsOrigin: string; passthrough: string }) {
  const mux = getMuxClient()
  const playbackPolicy: Array<'signed' | 'public'> = hasMuxSigningKeys()
    ? ['signed']
    : ['public']

  const upload = await mux.video.uploads.create({
    cors_origin: options.corsOrigin,
    new_asset_settings: {
      playback_policy: playbackPolicy,
      video_quality: 'basic',
      passthrough: options.passthrough,
      static_renditions: [{ resolution: '1080p' }],
    },
  })

  return {
    muxUploadId: upload.id,
    uploadUrl: upload.url,
  }
}

export function verifyMuxWebhookSignature(rawBody: string, sigHeader: string | null): boolean {
  const secret = process.env.MUX_WEBHOOK_SECRET
  if (!secret) return true // Allow unverified testing only when secret isn't configured yet
  if (!sigHeader) return false

  const parts = Object.fromEntries(
    sigHeader.split(',').map((pair) => {
      const [k, v] = pair.split('=')
      return [k?.trim(), v?.trim()]
    })
  )
  const timestamp = parts.t
  const v1 = parts.v1
  if (!timestamp || !v1) return false

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex')

  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(v1, 'hex'))
  } catch {
    return false
  }
}
