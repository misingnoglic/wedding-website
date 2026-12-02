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
// Extra claims (e.g. `{ width: 640 }` for signed thumbnails) must live inside the JWT payload
// because Mux rejects extra query params next to `?token=`.
export function signMuxToken(
  playbackId: string,
  audience: 'v' | 't' = 'v',
  expiresInSeconds = 60 * 60 * 6,
  extraClaims?: Record<string, string | number | boolean>
): string | null {
  const keyId = process.env.MUX_SIGNING_KEY_ID
  const rawPrivateKey = process.env.MUX_SIGNING_PRIVATE_KEY
  if (!keyId || !rawPrivateKey) return null

  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId }))
  const payload = base64url(
    JSON.stringify({
      ...(extraClaims ?? {}),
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

export async function deleteMuxAsset(assetId: string): Promise<void> {
  if (!process.env.MUX_TOKEN_ID || !process.env.MUX_TOKEN_SECRET) return
  try {
    const mux = getMuxClient()
    await mux.video.assets.delete(assetId)
  } catch (err) {
    console.warn(`Failed to delete Mux asset ${assetId}:`, err)
  }
}

// Have Mux pull the original video directly from a signed R2 GET URL so the true
// iPhone original (including 4K/HDR) is preserved in R2 and never buffered through Vercel.
export async function createMuxAssetFromR2Url(options: {
  inputUrl: string
  passthrough: string
}) {
  const mux = getMuxClient()
  const playbackPolicy: Array<'signed' | 'public'> = hasMuxSigningKeys()
    ? ['signed']
    : ['public']

  const asset = await mux.video.assets.create({
    inputs: [{ url: options.inputUrl }],
    playback_policy: playbackPolicy,
    video_quality: 'basic',
    passthrough: options.passthrough,
  })

  return {
    muxAssetId: asset.id,
    muxPlaybackId: asset.playback_ids?.[0]?.id ?? null,
  }
}

export function verifyMuxWebhookSignature(rawBody: string, sigHeader: string | null): boolean {
  const secret = process.env.MUX_WEBHOOK_SECRET
  if (!secret) {
    // Fail closed in production so forged webhook requests can never be accepted
    return process.env.NODE_ENV !== 'production'
  }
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

  // Reject replayed webhooks older than 5 minutes
  const tsSec = Number(timestamp)
  if (!Number.isFinite(tsSec) || Math.abs(Math.floor(Date.now() / 1000) - tsSec) > 300) {
    return false
  }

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
