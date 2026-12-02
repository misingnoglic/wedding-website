'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { hashFileSha256, preparePhotoForUpload, type PreparedPhoto } from '@/lib/clientResize'
import type { FeedPostItem } from '@/lib/feedData'

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true
  return /\.(mp4|mov|m4v|webm|hevc)$/i.test(file.name)
}

async function uploadVideoToR2Multipart(file: File): Promise<{
  mediaId: string
  r2Key: string
  uploadTicket: string
  muxAssetId: string | null
  muxPlaybackId: string | null
}> {
  const startRes = await fetch('/api/feed/video-upload/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'video/mp4',
    }),
  })
  if (!startRes.ok) throw new Error('Could not start video upload')
  const { mediaId, r2Key, uploadId, multipartTicket, partSize } = (await startRes.json()) as {
    mediaId: string
    r2Key: string
    uploadId: string
    multipartTicket: string
    partSize: number
  }

  const totalParts = Math.max(1, Math.ceil(file.size / partSize))
  const parts: Array<{ PartNumber: number; ETag: string }> = new Array(totalParts)
  let nextPart = 0

  try {
    const uploadPartWorker = async () => {
      while (true) {
        const idx = nextPart++
        if (idx >= totalParts) break
        const partNumber = idx + 1
        const chunk = file.slice(idx * partSize, Math.min(file.size, (idx + 1) * partSize))

        let etag: string | null = null
        let lastErr: unknown = null
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const urlRes = await fetch('/api/feed/video-upload/part-url', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, partNumber }),
            })
            if (!urlRes.ok) throw new Error('Could not sign part URL')
            const { uploadUrl } = (await urlRes.json()) as { uploadUrl: string }

            const putRes = await fetch(uploadUrl, { method: 'PUT', body: chunk })
            if (!putRes.ok) throw new Error(`Part ${partNumber} failed (${putRes.status})`)
            etag = putRes.headers.get('etag') || putRes.headers.get('ETag')
            if (!etag) throw new Error('Missing ETag header from R2 (check R2 CORS ExposeHeaders)')
            break
          } catch (err) {
            lastErr = err
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, 800 * attempt * attempt))
            }
          }
        }
        if (!etag) throw lastErr ?? new Error(`Part ${partNumber} failed`)
        parts[idx] = { PartNumber: partNumber, ETag: etag }
      }
    }

    const concurrency = Math.min(3, totalParts)
    await Promise.all(Array.from({ length: concurrency }, () => uploadPartWorker()))

    const completeRes = await fetch('/api/feed/video-upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, parts }),
    })
    if (!completeRes.ok) throw new Error('Could not finalize video upload')
    return (await completeRes.json()) as {
      mediaId: string
      r2Key: string
      uploadTicket: string
      muxAssetId: string | null
      muxPlaybackId: string | null
    }
  } catch (err) {
    await fetch('/api/feed/video-upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, abort: true }),
    }).catch(() => {})
    throw err
  }
}

const ORIGINAL_QUALITY_KEY = 'wedding_original_quality'

export interface UploadBatchStatus {
  id: string
  phase: 'preparing' | 'uploading' | 'saving' | 'done' | 'error'
  total: number
  completed: number
  skippedDuplicates: number
  failed: number
  photoCount: number
  videoCount: number
  error: string | null
  createdPostId: string | null
  createdMediaIds: string[]
}

interface StartUploadInput {
  files: File[]
  caption: string
  event: string | null
  postedByGuestId: string
  originalQuality: boolean
  onPostCreated?: (post: FeedPostItem, mediaIds: string[]) => void
}

interface UploadManagerContextValue {
  activeBatch: UploadBatchStatus | null
  originalQuality: boolean
  setOriginalQuality: (value: boolean) => void
  startPhotoUpload: (input: StartUploadInput) => Promise<void>
  dismissBatch: () => void
}

const UploadManagerContext = createContext<UploadManagerContextValue | null>(null)

export function useUploadManager(): UploadManagerContextValue {
  const ctx = useContext(UploadManagerContext)
  if (!ctx) {
    throw new Error('useUploadManager must be used within UploadManagerProvider')
  }
  return ctx
}

async function putWithRetry(url: string, blob: Blob, contentType: string, maxAttempts = 3) {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: blob,
      })
      if (!res.ok) {
        throw new Error(`Upload failed (${res.status})`)
      }
      return
    } catch (err) {
      lastErr = err
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800 * attempt * attempt))
      }
    }
  }
  throw lastErr
}

export default function UploadManagerProvider({ children }: { children: React.ReactNode }) {
  const [activeBatch, setActiveBatch] = useState<UploadBatchStatus | null>(null)
  const [originalQuality, setOriginalQualityState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    try {
      return localStorage.getItem(ORIGINAL_QUALITY_KEY) === 'true'
    } catch {
      return false
    }
  })

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null)

  const setOriginalQuality = useCallback((value: boolean) => {
    setOriginalQualityState(value)
    try {
      localStorage.setItem(ORIGINAL_QUALITY_KEY, value ? 'true' : 'false')
    } catch {}
  }, [])

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
  }, [])

  useEffect(() => releaseWakeLock, [releaseWakeLock])

  const dismissBatch = useCallback(() => {
    setActiveBatch(null)
  }, [])

  const startPhotoUpload = useCallback(
    async ({
      files,
      caption,
      event,
      postedByGuestId,
      originalQuality: useOriginal,
      onPostCreated,
    }: StartUploadInput) => {
      if (files.length === 0) return

      const batchId = `batch_${Date.now()}`
      const initialVideoCount = files.filter((f) => f.type.startsWith('video/')).length
      const initialPhotoCount = files.length - initialVideoCount
      setActiveBatch({
        id: batchId,
        phase: 'preparing',
        total: files.length,
        completed: 0,
        skippedDuplicates: 0,
        failed: 0,
        photoCount: initialPhotoCount,
        videoCount: initialVideoCount,
        error: null,
        createdPostId: null,
        createdMediaIds: [],
      })

      // Keep phone screen awake during batch upload where supported
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
        }
        if (nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request('screen')
        }
      } catch {}

      try {
        // Separate photos and videos (unlimited-length videos go straight to Mux Direct Upload)
        const photoFiles: File[] = []
        const videoFiles: File[] = []
        for (const f of files) {
          if (isVideoFile(f)) videoFiles.push(f)
          else photoFiles.push(f)
        }

        // 1. Fingerprint photo originals first so duplicates are skipped before any resizing
        const hashes: string[] = []
        for (const file of photoFiles) {
          hashes.push(await hashFileSha256(file))
        }

        let existingSet = new Set<string>()
        if (hashes.length > 0) {
          try {
            const dupRes = await fetch('/api/feed/check-duplicates', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ hashes }),
            })
            if (dupRes.ok) {
              const dupData = (await dupRes.json()) as { existingHashes?: string[] }
              existingSet = new Set(dupData.existingHashes ?? [])
            }
          } catch {}
        }

        const seenInBatch = new Set<string>()
        const toProcessPhotos: Array<{ file: File; hash: string }> = []
        let skippedDuplicates = 0

        photoFiles.forEach((file, idx) => {
          const h = hashes[idx]
          if (existingSet.has(h) || seenInBatch.has(h)) {
            skippedDuplicates++
          } else {
            seenInBatch.add(h)
            toProcessPhotos.push({ file, hash: h })
          }
        })

        if (toProcessPhotos.length === 0 && videoFiles.length === 0) {
          setActiveBatch({
            id: batchId,
            phase: 'done',
            total: files.length,
            completed: 0,
            skippedDuplicates,
            failed: 0,
            photoCount: initialPhotoCount,
            videoCount: initialVideoCount,
            error: null,
            createdPostId: null,
            createdMediaIds: [],
          })
          return
        }

        // 2. Resize photos SEQUENTIALLY (1 photo at a time) so iOS Safari never OOMs <canvas>
        const prepared: PreparedPhoto[] = []
        for (const entry of toProcessPhotos) {
          prepared.push(
            await preparePhotoForUpload(entry.file, {
              originalQuality: useOriginal,
              precomputedHash: entry.hash,
            })
          )
        }

        const totalToUpload = prepared.length + videoFiles.length
        setActiveBatch((prev) =>
          prev
            ? {
                ...prev,
                phase: 'uploading',
                total: totalToUpload,
                skippedDuplicates,
              }
            : null
        )

        // 3. Upload photos (4-at-a-time to R2) and videos (resumable UpChunk to Mux)
        interface UploadedRecord {
          mediaId: string
          kind: 'photo' | 'video'
          r2OriginalKey?: string | null
          uploadTicket: string
          muxAssetId?: string | null
          muxPlaybackId?: string | null
          originalFilename: string
          mimeType: string
          fileSizeBytes: number
          contentHash?: string | null
          takenAt: string | null
          width: number | null
          height: number | null
          wasShrunk: boolean
        }

        const uploaded: Array<UploadedRecord | null> = new Array(totalToUpload).fill(null)
        let cursor = 0
        let completed = 0
        let failed = 0
        let lastFailureMessage: string | null = null

        const photoWorker = async () => {
          while (true) {
            const index = cursor++
            if (index >= prepared.length) break
            const item = prepared[index]
            try {
              const signRes = await fetch('/api/feed/upload-url', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  filename: item.filename,
                  mimeType: item.mimeType,
                  fileSizeBytes: item.blob.size,
                  kind: 'photo',
                }),
              })
              if (!signRes.ok) {
                const errData = (await signRes.json().catch(() => null)) as { error?: string } | null
                throw new Error(errData?.error || `Could not get upload URL (${signRes.status})`)
              }
              const { mediaId, r2Key, uploadUrl, uploadTicket } = (await signRes.json()) as {
                mediaId: string
                r2Key: string
                uploadUrl: string
                uploadTicket: string
              }
              await putWithRetry(uploadUrl, item.blob, item.mimeType)
              uploaded[index] = {
                mediaId,
                kind: 'photo',
                r2OriginalKey: r2Key,
                uploadTicket,
                originalFilename: item.filename,
                mimeType: item.mimeType,
                fileSizeBytes: item.blob.size,
                contentHash: item.contentHash,
                takenAt: item.takenAt,
                width: item.width,
                height: item.height,
                wasShrunk: item.wasShrunk,
              }
              completed++
            } catch (err) {
              failed++
              if (err instanceof Error && err.message) {
                lastFailureMessage = err.message
              }
            }
            setActiveBatch((prev) =>
              prev ? { ...prev, completed, failed } : null
            )
          }
        }

        if (prepared.length > 0) {
          const concurrency = Math.min(4, prepared.length)
          await Promise.all(Array.from({ length: concurrency }, () => photoWorker()))
        }

        // Upload original videos to R2 via resumable multipart chunks, then Mux pulls from R2
        for (let vIdx = 0; vIdx < videoFiles.length; vIdx++) {
          const file = videoFiles[vIdx]
          try {
            const { mediaId, r2Key, uploadTicket, muxAssetId, muxPlaybackId } =
              await uploadVideoToR2Multipart(file)
            uploaded[prepared.length + vIdx] = {
              mediaId,
              kind: 'video',
              r2OriginalKey: r2Key,
              uploadTicket,
              muxAssetId,
              muxPlaybackId,
              originalFilename: file.name,
              mimeType: file.type || 'video/mp4',
              fileSizeBytes: file.size,
              takenAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
              width: null,
              height: null,
              wasShrunk: false,
            }
            completed++
          } catch (err) {
            failed++
            if (err instanceof Error && err.message) {
              lastFailureMessage = err.message
            }
          }
          setActiveBatch((prev) => (prev ? { ...prev, completed, failed } : null))
        }

        const successful = uploaded.filter((u): u is UploadedRecord => u !== null)
        if (successful.length === 0) {
          throw new Error(
            lastFailureMessage || 'Uploads failed. Please check your connection and try again.'
          )
        }

        // 4. Save Post & Media rows
        setActiveBatch((prev) => (prev ? { ...prev, phase: 'saving' } : null))
        const postRes = await fetch('/api/feed/posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caption,
            event,
            postedByGuestId,
            media: successful,
          }),
        })
        if (!postRes.ok) {
          const errBody = (await postRes.json().catch(() => null)) as { error?: string } | null
          throw new Error(errBody?.error || 'Failed to save post')
        }
        const postData = (await postRes.json()) as {
          postId: string
          mediaIds: string[]
          post: FeedPostItem | null
        }

        if (postData.post && onPostCreated) {
          onPostCreated(postData.post, postData.mediaIds)
        }

        setActiveBatch({
          id: batchId,
          phase: 'done',
          total: totalToUpload,
          completed: successful.length,
          skippedDuplicates,
          failed,
          photoCount: successful.filter((u) => u.kind === 'photo').length,
          videoCount: successful.filter((u) => u.kind === 'video').length,
          error: failed > 0 ? lastFailureMessage : null,
          createdPostId: postData.postId,
          createdMediaIds: postData.mediaIds,
        })
      } catch (err) {
        setActiveBatch((prev) =>
          prev
            ? {
                ...prev,
                phase: 'error',
                error: err instanceof Error ? err.message : 'Upload failed',
              }
            : null
        )
      } finally {
        releaseWakeLock()
      }
    },
    [releaseWakeLock]
  )

  return (
    <UploadManagerContext.Provider
      value={{
        activeBatch,
        originalQuality,
        setOriginalQuality,
        startPhotoUpload,
        dismissBatch,
      }}
    >
      {children}
      {activeBatch && <FloatingUploadBanner batch={activeBatch} onDismiss={dismissBatch} />}
    </UploadManagerContext.Provider>
  )
}

function FloatingUploadBanner({
  batch,
  onDismiss,
}: {
  batch: UploadBatchStatus
  onDismiss: () => void
}) {
  const isBusy =
    batch.phase === 'preparing' || batch.phase === 'uploading' || batch.phase === 'saving'
  const pct =
    batch.total > 0 ? Math.min(100, Math.round((batch.completed / batch.total) * 100)) : 0

  const hasPartialFailure = batch.phase === 'done' && batch.failed > 0
  const unitNoun = (count: number) => {
    if (batch.videoCount > 0 && batch.photoCount === 0) {
      return count === 1 ? 'video' : 'videos'
    }
    if (batch.photoCount > 0 && batch.videoCount === 0) {
      return count === 1 ? 'photo' : 'photos'
    }
    return count === 1 ? 'item' : 'items'
  }

  return (
    <div
      className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 bg-white/95 backdrop-blur-md border shadow-xl rounded-2xl p-4 z-[90] ${
        hasPartialFailure ? 'border-amber-300' : 'border-zinc-200'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-sans text-sm font-medium text-black">
            {batch.phase === 'preparing' && `Preparing ${batch.total} ${unitNoun(batch.total)}...`}
            {batch.phase === 'uploading' &&
              `Uploading ${batch.completed} of ${batch.total}...${batch.failed > 0 ? ` (${batch.failed} failed)` : ''}`}
            {batch.phase === 'saving' && 'Posting to feed...'}
            {batch.phase === 'done' &&
              (batch.completed > 0
                ? hasPartialFailure
                  ? `Posted ${batch.completed} of ${batch.total} ${unitNoun(batch.total)} (${batch.failed} failed)`
                  : `Posted ${batch.completed} ${unitNoun(batch.completed)}${batch.skippedDuplicates > 0 ? ` (${batch.skippedDuplicates} duplicate${batch.skippedDuplicates === 1 ? '' : 's'} skipped)` : ''}`
                : `Skipped ${batch.skippedDuplicates} already-uploaded photo${batch.skippedDuplicates === 1 ? '' : 's'}`)}
            {batch.phase === 'error' && 'Upload interrupted'}
          </p>
          {isBusy && (
            <p className="font-karla text-xs text-zinc-500 mt-0.5">
              Keep this screen open while uploading · Wi-Fi recommended
            </p>
          )}
          {hasPartialFailure && (
            <p className="font-karla text-xs text-amber-700 mt-0.5">
              {batch.error || 'Some photos could not be uploaded. Try re-selecting the batch — already-uploaded photos will be skipped.'}
            </p>
          )}
          {batch.phase === 'error' && batch.error && (
            <p className="font-karla text-xs text-red-600 mt-0.5">{batch.error}</p>
          )}
        </div>
        {!isBusy && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-zinc-400 hover:text-black text-xs font-karla cursor-pointer"
            aria-label="Dismiss"
          >
            ✕
          </button>
        )}
      </div>

      {isBusy && (
        <div className="mt-3 h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-sage transition-all duration-300"
            style={{ width: `${batch.phase === 'preparing' ? 12 : batch.phase === 'saving' ? 95 : Math.max(15, pct)}%` }}
          />
        </div>
      )}
    </div>
  )
}
