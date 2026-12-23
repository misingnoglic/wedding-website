'use client'

import { useEffect, useState } from 'react'
import { extractTakenAt, hashFileSha256 } from '@/lib/clientResize'
import { WEDDING_EVENTS } from '@/lib/feedEvents'

// Photos are saved to the album after every batch, so a dropped connection or closed tab
// only ever costs the batch in flight.
const BATCH_SIZE = 25
const CONCURRENT_UPLOADS = 4
const MAX_ATTEMPTS = 4

interface QueuedFile {
  file: File
  sortOrder: number
}

interface FailedFile extends QueuedFile {
  error: string
}

interface UploadedItem {
  mediaId: string
  r2OriginalKey: string
  uploadTicket: string
  filename: string
  mimeType: string
  fileSizeBytes: number
  contentHash: string
  takenAt: string | null
  sortOrder: number
}

interface ImportProgress {
  total: number
  uploaded: number
  saved: number
  duplicates: number
}

// Retries dropped connections, rate limits, and server errors; other failures throw right away.
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const isLast = attempt >= MAX_ATTEMPTS
    const res = await fetch(url, init).catch((err: unknown) => {
      if (isLast) throw err
      return null
    })
    if (res?.ok) return res
    if (res && (isLast || (res.status !== 429 && res.status < 500))) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      throw new Error(body?.error || `Request failed (${res.status})`)
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt * attempt))
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await res.json()) as T
}

async function uploadOriginal(
  { file, sortOrder }: QueuedFile,
  contentHash: string
): Promise<UploadedItem> {
  const mimeType = file.type || 'image/jpeg'
  const takenAt = await extractTakenAt(file)
  const { mediaId, r2Key, uploadUrl, uploadTicket } = await postJson<{
    mediaId: string
    r2Key: string
    uploadUrl: string
    uploadTicket: string
  }>('/api/feed/upload-url', {
    filename: file.name,
    mimeType,
    fileSizeBytes: file.size,
    kind: 'photo',
  })
  await fetchWithRetry(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: file,
  })
  return {
    mediaId,
    r2OriginalKey: r2Key,
    uploadTicket,
    filename: file.name,
    mimeType,
    fileSizeBytes: file.size,
    contentHash,
    takenAt,
    sortOrder,
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Upload failed'
}

export default function ProAlbumTab({
  canEdit,
  onImported,
}: {
  canEdit: boolean
  onImported: () => Promise<void>
}) {
  const [credit, setCredit] = useState('Wedding Photographer')
  const [event, setEvent] = useState('')
  const [caption, setCaption] = useState('')
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [failed, setFailed] = useState<FailedFile[]>([])
  const [postId, setPostId] = useState<string | null>(null)

  useEffect(() => {
    if (!importing) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [importing])

  async function runImport(queue: QueuedFile[], existingPostId: string | null) {
    let albumPostId = existingPostId
    const seenHashes = new Set<string>()
    const bump = (key: keyof ImportProgress, by = 1) =>
      setProgress((prev) => (prev ? { ...prev, [key]: prev[key] + by } : prev))
    const fail = (item: QueuedFile, err: unknown) =>
      setFailed((prev) => [...prev, { ...item, error: errorMessage(err) }])

    setImporting(true)
    setFailed([])
    setPostId(existingPostId)
    setProgress({ total: queue.length, uploaded: 0, saved: 0, duplicates: 0 })

    try {
      for (let start = 0; start < queue.length; start += BATCH_SIZE) {
        const batch = queue.slice(start, start + BATCH_SIZE)

        // Hash one file at a time so only one original is held in memory here
        const hashed: Array<{ item: QueuedFile; hash: string }> = []
        for (const item of batch) {
          try {
            hashed.push({ item, hash: await hashFileSha256(item.file) })
          } catch (err) {
            fail(item, err)
          }
        }
        if (hashed.length === 0) continue

        let existing: Set<string>
        try {
          const { existingHashes } = await postJson<{ existingHashes: string[] }>(
            '/api/feed/check-duplicates',
            { hashes: hashed.map((h) => h.hash) }
          )
          existing = new Set(existingHashes)
        } catch (err) {
          hashed.forEach(({ item }) => fail(item, err))
          continue
        }

        const pending = hashed.filter(({ hash }) => {
          if (existing.has(hash) || seenHashes.has(hash)) {
            bump('duplicates')
            return false
          }
          seenHashes.add(hash)
          return true
        })

        const uploaded: Array<{ item: QueuedFile; record: UploadedItem }> = []
        let cursor = 0
        const worker = async () => {
          while (cursor < pending.length) {
            const { item, hash } = pending[cursor++]
            try {
              uploaded.push({ item, record: await uploadOriginal(item, hash) })
              bump('uploaded')
            } catch (err) {
              fail(item, err)
            }
          }
        }
        await Promise.all(Array.from({ length: CONCURRENT_UPLOADS }, worker))
        if (uploaded.length === 0) continue

        try {
          const saved = await postJson<{ postId: string }>('/api/admin/photos', {
            action: 'pro_import',
            postId: albumPostId,
            photographerCredit: credit,
            event: event || null,
            caption,
            items: uploaded.map((u) => u.record),
          })
          albumPostId = saved.postId
          setPostId(saved.postId)
          bump('saved', uploaded.length)
        } catch (err) {
          uploaded.forEach(({ item }) => fail(item, err))
        }
      }
    } finally {
      setImporting(false)
    }
    await onImported()
  }

  function handleSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? Array.from(e.target.files) : []
    e.target.value = ''
    if (files.length === 0 || !canEdit) return
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    void runImport(
      files.map((file, sortOrder) => ({ file, sortOrder })),
      null
    )
  }

  const handled = progress ? progress.saved + progress.duplicates + failed.length : 0
  const inputClass =
    'w-full px-3 py-2 rounded-lg border border-zinc-200 font-karla text-sm bg-white disabled:opacity-50'

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
      <div>
        <h2 className="font-sans text-xl text-black">Import a professional album</h2>
        <p className="font-karla text-sm text-zinc-600 mt-1">
          Uploads full-resolution photos as one post credited to your photographer, then runs face
          tagging. Built for hundreds of photos at once. Keep this page open until it finishes.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="font-karla text-xs text-zinc-500 space-y-1">
          <span>Photographer credit</span>
          <input
            type="text"
            value={credit}
            onChange={(e) => setCredit(e.target.value)}
            disabled={importing || !canEdit}
            maxLength={200}
            className={inputClass}
          />
        </label>
        <label className="font-karla text-xs text-zinc-500 space-y-1">
          <span>Event</span>
          <select
            value={event}
            onChange={(e) => setEvent(e.target.value)}
            disabled={importing || !canEdit}
            className={inputClass}
          >
            <option value="">No event tag</option>
            {WEDDING_EVENTS.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block font-karla text-xs text-zinc-500 space-y-1">
        <span>Caption (optional)</span>
        <input
          type="text"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          disabled={importing || !canEdit}
          maxLength={2000}
          className={inputClass}
        />
      </label>

      <label
        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-black text-white text-sm font-karla ${importing || !canEdit ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-zinc-800'}`}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={importing || !canEdit}
          onChange={handleSelect}
          className="hidden"
        />
        {importing ? 'Importing...' : '+ Choose photos'}
      </label>

      {progress && (
        <div className="space-y-2">
          <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
            <div
              className="h-full bg-sage transition-all"
              style={{ width: `${Math.round((handled / progress.total) * 100)}%` }}
            />
          </div>
          <p role="status" className="font-karla text-sm text-zinc-700">
            {importing
              ? `Uploaded ${progress.uploaded} of ${progress.total}, ${progress.saved} saved to the album`
              : `Finished: ${progress.saved} of ${progress.total} saved to the album`}
            {progress.duplicates > 0 && ` · ${progress.duplicates} already in the feed, skipped`}
            {failed.length > 0 && ` · ${failed.length} failed`}
          </p>
          {postId && !importing && (
            <a
              href={`/feed/posts/${postId}`}
              className="inline-block font-karla text-sm text-sage hover:underline"
            >
              View album
            </a>
          )}
        </div>
      )}

      {failed.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
          <ul className="font-karla text-xs text-red-700 max-h-40 overflow-y-auto">
            {failed.map((f) => (
              <li key={f.sortOrder}>
                {f.file.name}: {f.error}
              </li>
            ))}
          </ul>
          {!importing && (
            <button
              type="button"
              onClick={() =>
                void runImport(
                  failed.map(({ file, sortOrder }) => ({ file, sortOrder })),
                  postId
                )
              }
              className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-karla font-medium cursor-pointer"
            >
              Retry {failed.length} failed
            </button>
          )}
        </div>
      )}
    </div>
  )
}
