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

const ORIGINAL_QUALITY_KEY = 'wedding_original_quality'

export interface UploadBatchStatus {
  id: string
  phase: 'preparing' | 'uploading' | 'saving' | 'done' | 'error'
  total: number
  completed: number
  skippedDuplicates: number
  failed: number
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
      setActiveBatch({
        id: batchId,
        phase: 'preparing',
        total: files.length,
        completed: 0,
        skippedDuplicates: 0,
        failed: 0,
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
        // 1. Fingerprint originals first so duplicates are skipped before any resizing
        const hashes: string[] = []
        for (const file of files) {
          hashes.push(await hashFileSha256(file))
        }

        let existingSet = new Set<string>()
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

        const seenInBatch = new Set<string>()
        const toProcess: Array<{ file: File; hash: string }> = []
        let skippedDuplicates = 0

        files.forEach((file, idx) => {
          const h = hashes[idx]
          if (existingSet.has(h) || seenInBatch.has(h)) {
            skippedDuplicates++
          } else {
            seenInBatch.add(h)
            toProcess.push({ file, hash: h })
          }
        })

        if (toProcess.length === 0) {
          setActiveBatch({
            id: batchId,
            phase: 'done',
            total: files.length,
            completed: 0,
            skippedDuplicates,
            failed: 0,
            error: null,
            createdPostId: null,
            createdMediaIds: [],
          })
          return
        }

        // 2. Resize SEQUENTIALLY (1 photo at a time) so iOS Safari never OOMs <canvas>
        const prepared: PreparedPhoto[] = []
        for (const entry of toProcess) {
          prepared.push(
            await preparePhotoForUpload(entry.file, {
              originalQuality: useOriginal,
              precomputedHash: entry.hash,
            })
          )
        }

        setActiveBatch((prev) =>
          prev
            ? {
                ...prev,
                phase: 'uploading',
                total: prepared.length,
                skippedDuplicates,
              }
            : null
        )

        // 3. Upload up to 4 blobs in parallel to R2 with retry
        interface UploadedRecord {
          mediaId: string
          r2OriginalKey: string
          uploadTicket: string
          originalFilename: string
          mimeType: string
          fileSizeBytes: number
          contentHash: string
          takenAt: string | null
          width: number | null
          height: number | null
          wasShrunk: boolean
        }

        const uploaded: Array<UploadedRecord | null> = new Array(prepared.length).fill(null)
        let cursor = 0
        let completed = 0
        let failed = 0
        let lastFailureMessage: string | null = null

        const worker = async () => {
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

        const concurrency = Math.min(4, prepared.length)
        await Promise.all(Array.from({ length: concurrency }, () => worker()))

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
          total: prepared.length,
          completed: successful.length,
          skippedDuplicates,
          failed,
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

  return (
    <div
      className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 bg-white/95 backdrop-blur-md border shadow-xl rounded-2xl p-4 z-[90] ${
        hasPartialFailure ? 'border-amber-300' : 'border-zinc-200'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-sans text-sm font-medium text-black">
            {batch.phase === 'preparing' && `Preparing ${batch.total} photo${batch.total === 1 ? '' : 's'}...`}
            {batch.phase === 'uploading' &&
              `Uploading ${batch.completed} of ${batch.total}...${batch.failed > 0 ? ` (${batch.failed} failed)` : ''}`}
            {batch.phase === 'saving' && 'Posting to feed...'}
            {batch.phase === 'done' &&
              (batch.completed > 0
                ? hasPartialFailure
                  ? `Posted ${batch.completed} of ${batch.total} photo${batch.total === 1 ? '' : 's'} (${batch.failed} failed)`
                  : `Posted ${batch.completed} photo${batch.completed === 1 ? '' : 's'}${batch.skippedDuplicates > 0 ? ` (${batch.skippedDuplicates} duplicate${batch.skippedDuplicates === 1 ? '' : 's'} skipped)` : ''}`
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
