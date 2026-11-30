import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

let cachedClient: S3Client | null = null

export function getR2Bucket(): string {
  const bucket = process.env.R2_BUCKET
  if (!bucket) {
    throw new Error('R2_BUCKET environment variable is not set')
  }
  return bucket
}

export function getR2Client(): S3Client {
  if (cachedClient) return cachedClient

  const accountId = process.env.R2_ACCOUNT_ID
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('Missing R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)')
  }

  cachedClient = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    // AWS SDK v3.729+ appends x-amz-checksum-crc32=AAAAAA== to presigned
    // PutObject URLs by default, which breaks browser direct PUTs to R2.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  return cachedClient
}

export function mediaOriginalKey(mediaId: string, ext: string, kind: string = 'photo'): string {
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg'
  if (kind === 'seed') return `seed/${mediaId}/original.${cleanExt}`
  return `media/${mediaId}/original.${cleanExt}`
}

export function mediaVariantKey(
  mediaId: string,
  variant: 'full' | 'display' | 'thumb'
): string {
  return `media/${mediaId}/${variant}.jpg`
}

export async function signR2UploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds = 900,
  contentLength?: number
): Promise<string> {
  const client = getR2Client()
  const command = new PutObjectCommand({
    Bucket: getR2Bucket(),
    Key: key,
    ContentType: contentType,
    ...(typeof contentLength === 'number' && contentLength > 0
      ? { ContentLength: contentLength }
      : {}),
  })
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds })
}

// Round signing time down to the nearest 2-hour bucket so identical signed URLs
// are generated across requests within that window and browsers can cache them.
const CACHE_BUCKET_MS = 2 * 60 * 60 * 1000
const VIEW_URL_EXPIRY_SECONDS = 24 * 60 * 60 // 24 hours

export async function signR2ViewUrl(
  key: string,
  options?: { downloadFilename?: string }
): Promise<string> {
  const client = getR2Client()
  const command = new GetObjectCommand({
    Bucket: getR2Bucket(),
    Key: key,
    ...(options?.downloadFilename
      ? {
          ResponseContentDisposition: `attachment; filename="${options.downloadFilename.replace(/"/g, '')}"`,
        }
      : {}),
  })
  const bucketedMs = Math.floor(Date.now() / CACHE_BUCKET_MS) * CACHE_BUCKET_MS
  return getSignedUrl(client, command, {
    expiresIn: VIEW_URL_EXPIRY_SECONDS,
    signingDate: new Date(bucketedMs),
  })
}

export async function r2ObjectExists(key: string): Promise<boolean> {
  const client = getR2Client()
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: getR2Bucket(),
        Key: key,
      })
    )
    return true
  } catch {
    return false
  }
}

export async function deleteR2Objects(keys: Array<string | null | undefined>): Promise<void> {
  const validKeys = keys.filter((k): k is string => Boolean(k))
  if (validKeys.length === 0) return

  const client = getR2Client()
  await client.send(
    new DeleteObjectsCommand({
      Bucket: getR2Bucket(),
      Delete: {
        Objects: validKeys.map((Key) => ({ Key })),
        Quiet: true,
      },
    })
  )
}

export async function startR2MultipartUpload(
  key: string,
  contentType: string
): Promise<string> {
  const client = getR2Client()
  const res = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: getR2Bucket(),
      Key: key,
      ContentType: contentType,
    })
  )
  if (!res.UploadId) {
    throw new Error('R2 did not return an UploadId')
  }
  return res.UploadId
}

export async function signR2UploadPartUrl(
  key: string,
  uploadId: string,
  partNumber: number,
  expiresInSeconds = 3600
): Promise<string> {
  const client = getR2Client()
  const command = new UploadPartCommand({
    Bucket: getR2Bucket(),
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  })
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds })
}

export async function completeR2MultipartUpload(
  key: string,
  uploadId: string,
  parts: Array<{ PartNumber: number; ETag: string }>
): Promise<void> {
  const client = getR2Client()
  const sorted = [...parts].sort((a, b) => a.PartNumber - b.PartNumber)
  await client.send(
    new CompleteMultipartUploadCommand({
      Bucket: getR2Bucket(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: sorted },
    })
  )
}

export async function abortR2MultipartUpload(key: string, uploadId: string): Promise<void> {
  const client = getR2Client()
  await client.send(
    new AbortMultipartUploadCommand({
      Bucket: getR2Bucket(),
      Key: key,
      UploadId: uploadId,
    })
  )
}
