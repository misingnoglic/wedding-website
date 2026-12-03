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
const MAX_DRAFT_ITEMS = 50

export interface UploadedRecord {
  mediaId: string
  kind: 'photo' | 'video'
  r2OriginalKey: string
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

export type DraftItemStatus =
  | 'queued'
  | 'preparing'
  | 'uploading'
  | 'ready'
  | 'duplicate'
  | 'error'

export interface DraftUploadItem {
  clientId: string
  file: File
  kind: 'photo' | 'video'
  previewUrl: string
  status: DraftItemStatus
  progress: number
  error: string | null
  uploaded: UploadedRecord | null
}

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

interface PublishDraftInput {
  caption: string
  event: string | null
  postedByGuestId: string
  onPostCreated?: (post: FeedPostItem, mediaIds: string[]) => void
}

interface UploadManagerContextValue {
  activeBatch: UploadBatchStatus | null
  draftItems: DraftUploadItem[]
  isPublishingDraft: boolean
  originalQuality: boolean
  setOriginalQuality: (value: boolean) => void
  addDraftFiles: (files: File[]) => void
  removeDraftItem: (clientId: string) => void
  clearDraft: () => void
  publishDraft: (input: PublishDraftInput) => Promise<boolean>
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

async function putWithRetry(
  url: string,
  blob: Blob,
  contentType: string,
  signal: AbortSignal,
  maxAttempts = 3
) {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: blob,
        signal,
      })
      if (!res.ok) {
        throw new Error(`Upload failed (${res.status})`)
      }
      return
    } catch (err) {
      if (signal.aborted) throw err
      lastErr = err
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800 * attempt * attempt))
      }
    }
  }
  throw lastErr
}

async function uploadVideoToR2Multipart(
  file: File,
  signal: AbortSignal,
  onProgress: (pct: number) => void
): Promise<{
  mediaId: string
  r2Key: string
  uploadTicket: string
  muxAssetId: string | null
  muxPlaybackId: string | null
}> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')

  const startRes = await fetch('/api/feed/video-upload/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'video/mp4',
    }),
    signal,
  })
  if (!startRes.ok) {
    const errData = (await startRes.json().catch(() => null)) as { error?: string } | null
    throw new Error(errData?.error || 'Could not start video upload')
  }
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
  let finishedParts = 0

  try {
    const uploadPartWorker = async () => {
      while (true) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        const idx = nextPart++
        if (idx >= totalParts) break
        const partNumber = idx + 1
        const chunk = file.slice(idx * partSize, Math.min(file.size, (idx + 1) * partSize))

        let etag: string | null = null
        let lastErr: unknown = null
        for (let attempt = 1; attempt <= 3; attempt++) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
          try {
            const urlRes = await fetch('/api/feed/video-upload/part-url', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, partNumber }),
              signal,
            })
            if (!urlRes.ok) throw new Error('Could not sign part URL')
            const { uploadUrl } = (await urlRes.json()) as { uploadUrl: string }

            const putRes = await fetch(uploadUrl, { method: 'PUT', body: chunk, signal })
            if (!putRes.ok) throw new Error(`Part ${partNumber} failed (${putRes.status})`)
            etag = putRes.headers.get('etag') || putRes.headers.get('ETag')
            if (!etag) throw new Error('Missing ETag header from R2 (check R2 CORS ExposeHeaders)')
            break
          } catch (err) {
            if (signal.aborted) throw err
            lastErr = err
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, 800 * attempt * attempt))
            }
          }
        }
        if (!etag) throw lastErr ?? new Error(`Part ${partNumber} failed`)
        parts[idx] = { PartNumber: partNumber, ETag: etag }
        finishedParts++
        onProgress(Math.min(92, Math.round((finishedParts / totalParts) * 90)))
      }
    }

    const concurrency = Math.min(3, totalParts)
    await Promise.all(Array.from({ length: concurrency }, () => uploadPartWorker()))

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    onProgress(95)

    const completeRes = await fetch('/api/feed/video-upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, parts }),
      signal,
    })
    if (!completeRes.ok) throw new Error('Could not finalize video upload')
    onProgress(100)
    return (await completeRes.json()) as {
      mediaId: string
      r2Key: string
      uploadTicket: string
      muxAssetId: string | null
      muxPlaybackId: string | null
    }
  } catch (err) {
    // Best-effort abort multipart upload in R2 (do not pass aborted signal)
    fetch('/api/feed/video-upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId, r2Key, uploadId, multipartTicket, abort: true }),
    }).catch(() => {})
    throw err
  }
}

export default function UploadManagerProvider({ children }: { children: React.ReactNode }) {
  const [activeBatch, setActiveBatch] = useState<UploadBatchStatus | null>(null)
  const [draftItems, setDraftItems] = useState<DraftUploadItem[]>([])
  const [isPublishingDraft, setIsPublishingDraft] = useState(false)
  const [originalQuality, setOriginalQualityState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    try {
      return localStorage.getItem(ORIGINAL_QUALITY_KEY) === 'true'
    } catch {
      return false
    }
  })

  const draftItemsRef = useRef<DraftUploadItem[]>([])
  const controllersRef = useRef<Map<string, AbortController>>(new Map())
  const promisesRef = useRef<Map<string, Promise<void>>>(new Map())
  const seenHashesRef = useRef<Set<string>>(new Set())
  // Sequential canvas resize chain so iOS Safari never OOMs when adding batches
  const resizeChainRef = useRef<Promise<void>>(Promise.resolve())
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null)

  const syncDraftItems = useCallback(
    (updater: (prev: DraftUploadItem[]) => DraftUploadItem[]) => {
      setDraftItems((prev) => {
        const next = updater(prev)
        draftItemsRef.current = next
        return next
      })
    },
    []
  )

  const updateItem = useCallback(
    (clientId: string, patch: Partial<DraftUploadItem>) => {
      syncDraftItems((prev) =>
        prev.map((item) => (item.clientId === clientId ? { ...item, ...patch } : item))
      )
    },
    [syncDraftItems]
  )

  const setOriginalQuality = useCallback((value: boolean) => {
    setOriginalQualityState(value)
    try {
      localStorage.setItem(ORIGINAL_QUALITY_KEY, value ? 'true' : 'false')
    } catch {}
  }, [])

  const acquireWakeLock = useCallback(async () => {
    if (wakeLockRef.current) return
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
      }
      if (nav.wakeLock) {
        wakeLockRef.current = await nav.wakeLock.request('screen')
      }
    } catch {}
  }, [])

  const releaseWakeLockIfIdle = useCallback(() => {
    if (promisesRef.current.size > 0) return
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
  }, [])

  useEffect(() => {
    const controllers = controllersRef.current
    return () => {
      controllers.forEach((c) => c.abort())
      draftItemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {})
        wakeLockRef.current = null
      }
    }
  }, [])

  const dismissBatch = useCallback(() => {
    setActiveBatch(null)
  }, [])

  // Auto-dismiss clean success toasts after 4 seconds (keep errors/partial failures sticky)
  useEffect(() => {
    if (!activeBatch || activeBatch.phase !== 'done' || activeBatch.failed > 0) return
    const timer = setTimeout(() => setActiveBatch(null), 4000)
    return () => clearTimeout(timer)
  }, [activeBatch])

  // Warn before closing/reloading the tab while photos or videos are actively uploading
  const hasActiveUploads =
    isPublishingDraft ||
    activeBatch?.phase === 'uploading' ||
    draftItems.some(
      (i) => i.status === 'queued' || i.status === 'preparing' || i.status === 'uploading'
    )
  useEffect(() => {
    if (!hasActiveUploads) return
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasActiveUploads])

  const startPhotoTask = useCallback(
    async (item: DraftUploadItem, precomputedHash: string, useOriginal: boolean) => {
      const controller = controllersRef.current.get(item.clientId)
      if (!controller || controller.signal.aborted) return

      try {
        // Sequential <canvas> resize (1 photo at a time) for iOS Safari stability
        let prepared: PreparedPhoto | null = null
        const prevChain = resizeChainRef.current
        const resizePromise = prevChain.then(async () => {
          if (controller.signal.aborted) return
          updateItem(item.clientId, { status: 'preparing', progress: 15 })
          prepared = await preparePhotoForUpload(item.file, {
            originalQuality: useOriginal,
            precomputedHash,
          })
        })
        resizeChainRef.current = resizePromise.catch(() => {})
        await resizePromise

        if (controller.signal.aborted || !prepared) return
        const readyPhoto: PreparedPhoto = prepared
        updateItem(item.clientId, { status: 'uploading', progress: 45 })

        const signRes = await fetch('/api/feed/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: readyPhoto.filename,
            mimeType: readyPhoto.mimeType,
            fileSizeBytes: readyPhoto.blob.size,
            kind: 'photo',
          }),
          signal: controller.signal,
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

        updateItem(item.clientId, { progress: 65 })
        await putWithRetry(uploadUrl, readyPhoto.blob, readyPhoto.mimeType, controller.signal)
        if (controller.signal.aborted) return

        // Fire-and-forget stateless face pre-compute (warms Python & caches embeddings in Redis)
        fetch('/api/feed/precompute-faces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mediaId, r2Key, uploadTicket }),
        }).catch(() => {})

        updateItem(item.clientId, {
          status: 'ready',
          progress: 100,
          uploaded: {
            mediaId,
            kind: 'photo',
            r2OriginalKey: r2Key,
            uploadTicket,
            originalFilename: readyPhoto.filename,
            mimeType: readyPhoto.mimeType,
            fileSizeBytes: readyPhoto.blob.size,
            contentHash: readyPhoto.contentHash,
            takenAt: readyPhoto.takenAt,
            width: readyPhoto.width,
            height: readyPhoto.height,
            wasShrunk: readyPhoto.wasShrunk,
          },
        })
      } catch (err) {
        if (controller.signal.aborted) return
        updateItem(item.clientId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Upload failed',
        })
      }
    },
    [updateItem]
  )

  const startVideoTask = useCallback(
    async (item: DraftUploadItem) => {
      const controller = controllersRef.current.get(item.clientId)
      if (!controller || controller.signal.aborted) return

      try {
        updateItem(item.clientId, { status: 'uploading', progress: 5 })
        const { mediaId, r2Key, uploadTicket, muxAssetId, muxPlaybackId } =
          await uploadVideoToR2Multipart(item.file, controller.signal, (pct) => {
            if (!controller.signal.aborted) {
              updateItem(item.clientId, { progress: pct })
            }
          })
        if (controller.signal.aborted) return

        updateItem(item.clientId, {
          status: 'ready',
          progress: 100,
          uploaded: {
            mediaId,
            kind: 'video',
            r2OriginalKey: r2Key,
            uploadTicket,
            muxAssetId,
            muxPlaybackId,
            originalFilename: item.file.name,
            mimeType: item.file.type || 'video/mp4',
            fileSizeBytes: item.file.size,
            takenAt: null,
            width: null,
            height: null,
            wasShrunk: false,
          },
        })
      } catch (err) {
        if (controller.signal.aborted) return
        updateItem(item.clientId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Video upload failed',
        })
      }
    },
    [updateItem]
  )

  const addDraftFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return

      const remainingSlots = Math.max(0, MAX_DRAFT_ITEMS - draftItemsRef.current.length)
      const accepted = incoming.slice(0, remainingSlots)
      if (accepted.length === 0) return

      const newItems: DraftUploadItem[] = accepted.map((file, i) => {
        const clientId = `draft_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`
        const controller = new AbortController()
        controllersRef.current.set(clientId, controller)
        return {
          clientId,
          file,
          kind: file.type.startsWith('video/') ? 'video' : 'photo',
          previewUrl: URL.createObjectURL(file),
          status: 'queued',
          progress: 0,
          error: null,
          uploaded: null,
        }
      })

      syncDraftItems((prev) => [...prev, ...newItems])
      void acquireWakeLock()

      const useOriginal = originalQuality
      const photoItems = newItems.filter((i) => i.kind === 'photo')
      const videoItems = newItems.filter((i) => i.kind === 'video')

      // Launch video uploads immediately
      for (const vItem of videoItems) {
        const task = startVideoTask(vItem).finally(() => {
          promisesRef.current.delete(vItem.clientId)
          releaseWakeLockIfIdle()
        })
        promisesRef.current.set(vItem.clientId, task)
      }

      // Hash & duplicate-check photos, then upload up to 4 concurrently
      if (photoItems.length > 0) {
        const batchPhotoTask = (async () => {
          const hashes: Array<{ item: DraftUploadItem; hash: string }> = []
          for (const pItem of photoItems) {
            const ctrl = controllersRef.current.get(pItem.clientId)
            if (!ctrl || ctrl.signal.aborted) continue
            updateItem(pItem.clientId, { status: 'preparing', progress: 5 })
            const h = await hashFileSha256(pItem.file)
            hashes.push({ item: pItem, hash: h })
          }

          let existingSet = new Set<string>()
          if (hashes.length > 0) {
            try {
              const dupRes = await fetch('/api/feed/check-duplicates', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ hashes: hashes.map((x) => x.hash) }),
              })
              if (dupRes.ok) {
                const dupData = (await dupRes.json()) as { existingHashes?: string[] }
                existingSet = new Set(dupData.existingHashes ?? [])
              }
            } catch {}
          }

          const toUpload: Array<{ item: DraftUploadItem; hash: string }> = []
          for (const entry of hashes) {
            if (existingSet.has(entry.hash) || seenHashesRef.current.has(entry.hash)) {
              updateItem(entry.item.clientId, { status: 'duplicate', progress: 100 })
            } else {
              seenHashesRef.current.add(entry.hash)
              toUpload.push(entry)
            }
          }

          let cursor = 0
          const worker = async () => {
            while (true) {
              const idx = cursor++
              if (idx >= toUpload.length) break
              const { item, hash } = toUpload[idx]
              await startPhotoTask(item, hash, useOriginal)
            }
          }
          const concurrency = Math.min(4, toUpload.length)
          await Promise.all(Array.from({ length: concurrency }, () => worker()))
        })()

        for (const pItem of photoItems) {
          const tracked = batchPhotoTask.finally(() => {
            promisesRef.current.delete(pItem.clientId)
            releaseWakeLockIfIdle()
          })
          promisesRef.current.set(pItem.clientId, tracked)
        }
      }
    },
    [
      acquireWakeLock,
      originalQuality,
      releaseWakeLockIfIdle,
      startPhotoTask,
      startVideoTask,
      syncDraftItems,
      updateItem,
    ]
  )

  const removeDraftItem = useCallback(
    (clientId: string) => {
      const controller = controllersRef.current.get(clientId)
      if (controller) {
        controller.abort()
        controllersRef.current.delete(clientId)
      }
      promisesRef.current.delete(clientId)

      const target = draftItemsRef.current.find((i) => i.clientId === clientId)
      if (target) {
        URL.revokeObjectURL(target.previewUrl)
        if (target.uploaded?.contentHash) {
          seenHashesRef.current.delete(target.uploaded.contentHash)
        }
      }
      syncDraftItems((prev) => prev.filter((i) => i.clientId !== clientId))
      releaseWakeLockIfIdle()
    },
    [releaseWakeLockIfIdle, syncDraftItems]
  )

  const clearDraft = useCallback(() => {
    controllersRef.current.forEach((c) => c.abort())
    controllersRef.current.clear()
    promisesRef.current.clear()
    seenHashesRef.current.clear()
    draftItemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    syncDraftItems(() => [])
    releaseWakeLockIfIdle()
  }, [releaseWakeLockIfIdle, syncDraftItems])

  const publishDraft = useCallback(
    async ({ caption, event, postedByGuestId, onPostCreated }: PublishDraftInput) => {
      if (isPublishingDraft || draftItemsRef.current.length === 0) return false
      setIsPublishingDraft(true)

      const batchId = `batch_${Date.now()}`
      try {
        // Wait for any in-flight eager uploads to finish before creating the post
        const pending = Array.from(promisesRef.current.values())
        if (pending.length > 0) {
          await Promise.allSettled(pending)
        }

        const current = draftItemsRef.current
        const successful = current
          .map((i) => i.uploaded)
          .filter((u): u is UploadedRecord => u !== null)
        const skippedDuplicates = current.filter((i) => i.status === 'duplicate').length
        const failedItems = current.filter((i) => i.status === 'error')
        const failed = failedItems.length
        const lastFailureMessage = failedItems[failedItems.length - 1]?.error ?? null

        if (successful.length === 0) {
          if (skippedDuplicates > 0 && failed === 0) {
            setActiveBatch({
              id: batchId,
              phase: 'done',
              total: current.length,
              completed: 0,
              skippedDuplicates,
              failed: 0,
              photoCount: current.filter((i) => i.kind === 'photo').length,
              videoCount: current.filter((i) => i.kind === 'video').length,
              error: null,
              createdPostId: null,
              createdMediaIds: [],
            })
            clearDraft()
            return true
          }
          throw new Error(
            lastFailureMessage || 'Uploads failed. Please check your connection and try again.'
          )
        }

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
          total: successful.length + failed,
          completed: successful.length,
          skippedDuplicates,
          failed,
          photoCount: successful.filter((u) => u.kind === 'photo').length,
          videoCount: successful.filter((u) => u.kind === 'video').length,
          error: failed > 0 ? lastFailureMessage : null,
          createdPostId: postData.postId,
          createdMediaIds: postData.mediaIds,
        })

        clearDraft()
        return true
      } catch (err) {
        setActiveBatch({
          id: batchId,
          phase: 'error',
          total: draftItemsRef.current.length,
          completed: 0,
          skippedDuplicates: 0,
          failed: draftItemsRef.current.length,
          photoCount: draftItemsRef.current.filter((i) => i.kind === 'photo').length,
          videoCount: draftItemsRef.current.filter((i) => i.kind === 'video').length,
          error: err instanceof Error ? err.message : 'Could not publish post',
          createdPostId: null,
          createdMediaIds: [],
        })
        return false
      } finally {
        setIsPublishingDraft(false)
      }
    },
    [clearDraft, isPublishingDraft]
  )

  return (
    <UploadManagerContext.Provider
      value={{
        activeBatch,
        draftItems,
        isPublishingDraft,
        originalQuality,
        setOriginalQuality,
        addDraftFiles,
        removeDraftItem,
        clearDraft,
        publishDraft,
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
                : `Skipped ${batch.skippedDuplicates} already-uploaded ${unitNoun(batch.skippedDuplicates)}`)}
            {batch.phase === 'error' && 'Upload interrupted'}
          </p>
          {isBusy && (
            <p className="font-karla text-xs text-zinc-500 mt-0.5">
              Keep this screen open while uploading · Wi-Fi recommended
            </p>
          )}
          {hasPartialFailure && (
            <p className="font-karla text-xs text-amber-700 mt-0.5">
              {batch.error || 'Some items could not be uploaded. Try re-selecting the batch — already-uploaded items will be skipped.'}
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
