'use client'

import exifr from 'exifr'

export interface PreparedPhoto {
  blob: Blob
  filename: string
  mimeType: string
  contentHash: string
  takenAt: string | null
  width: number | null
  height: number | null
  wasShrunk: boolean
}

export async function hashFileSha256(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function extractTakenAt(file: File): Promise<string | null> {
  try {
    const exif = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate'])
    const dt = exif?.DateTimeOriginal ?? exif?.CreateDate
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      return dt.toISOString()
    }
  } catch {
    // Non-EXIF images (PNG, screenshots, etc.)
  }
  return null
}

// Shrink a single photo on the phone sequentially so iOS Safari never hits its
// ~224-384 MB total <canvas> memory limit when uploading batches.
export async function preparePhotoForUpload(
  file: File,
  options: {
    originalQuality: boolean
    maxLongSide?: number
    jpegQuality?: number
    precomputedHash?: string
  }
): Promise<PreparedPhoto> {
  const maxLongSide = options.maxLongSide ?? 3000
  const jpegQuality = options.jpegQuality ?? 0.85

  const [contentHash, takenAt] = await Promise.all([
    options.precomputedHash ? Promise.resolve(options.precomputedHash) : hashFileSha256(file),
    extractTakenAt(file),
  ])

  if (options.originalQuality) {
    return {
      blob: file,
      filename: file.name,
      mimeType: file.type || 'image/jpeg',
      contentHash,
      takenAt,
      width: null,
      height: null,
      wasShrunk: false,
    }
  }

  let bitmap: ImageBitmap | null = null
  const canvas = document.createElement('canvas')
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    } else {
      throw new Error('createImageBitmap unavailable')
    }

    const srcW = bitmap.width
    const srcH = bitmap.height
    const longSide = Math.max(srcW, srcH)
    const scale = longSide > maxLongSide ? maxLongSide / longSide : 1
    const dstW = Math.max(1, Math.round(srcW * scale))
    const dstH = Math.max(1, Math.round(srcH * scale))

    canvas.width = dstW
    canvas.height = dstH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas unavailable')
    ctx.drawImage(bitmap, 0, 0, dstW, dstH)

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('toBlob returned null'))),
        'image/jpeg',
        jpegQuality
      )
    })

    // Only keep shrunk version if it's actually smaller than original or was a non-JPEG format
    const useShrunk = blob.size < file.size || file.type !== 'image/jpeg'
    if (!useShrunk) {
      return {
        blob: file,
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        contentHash,
        takenAt,
        width: srcW,
        height: srcH,
        wasShrunk: false,
      }
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return {
      blob,
      filename: `${baseName}.jpg`,
      mimeType: 'image/jpeg',
      contentHash,
      takenAt,
      width: dstW,
      height: dstH,
      wasShrunk: true,
    }
  } catch {
    // Fallback: browser couldn't decode (e.g., older browser + HEIC) — upload original untouched.
    return {
      blob: file,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      contentHash,
      takenAt,
      width: null,
      height: null,
      wasShrunk: false,
    }
  } finally {
    bitmap?.close()
    // Explicitly release iOS Safari canvas backing memory
    canvas.width = 0
    canvas.height = 0
  }
}
