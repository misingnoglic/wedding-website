'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { GuestDirectoryItem } from '@/lib/feedData'
import FaceCropThumb from '@/app/components/FaceCropThumb'

interface QuestionItem {
  faceId: string
  mediaId: string
  photoUrl: string | null
  boxX: number
  boxY: number
  boxW: number
  boxH: number
  photoCount: number
  suggestedGuestId: string | null
  suggestedGuestName: string | null
}

interface UploadSummaryResponse {
  done: boolean
  processed: number
  total: number
  foundGuests: Array<{ id: string; name: string }>
  questions: QuestionItem[]
}

export default function WhosInThisPanel({
  mediaIds,
  guestDirectory,
  onDismiss,
  onTagged,
}: {
  mediaIds: string[]
  guestDirectory: GuestDirectoryItem[]
  onDismiss: () => void
  onTagged?: () => void
}) {
  const [summary, setSummary] = useState<UploadSummaryResponse | null>(null)
  const [answeredFaceIds, setAnsweredFaceIds] = useState<Set<string>>(new Set())
  const [searchByFace, setSearchByFace] = useState<Record<string, string>>({})

  const mediaIdsKey = mediaIds.join(',')

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempts = 0
    const isBatch = mediaIdsKey.length > 0

    async function poll() {
      attempts++
      const url = isBatch
        ? `/api/feed/upload-summary?mediaIds=${encodeURIComponent(mediaIdsKey)}`
        : '/api/feed/upload-summary?mine=1&limit=2'
      const res = await fetch(url, { cache: 'no-store' })
      if (!cancelled && res.ok) {
        const data = (await res.json()) as UploadSummaryResponse
        setSummary(data)
        if (isBatch && !data.done) {
          timer = setTimeout(poll, attempts <= 8 ? 900 : 2500)
        }
      }
    }

    poll()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [mediaIdsKey])

  async function handleConfirm(q: QuestionItem, guestId: string) {
    setAnsweredFaceIds((prev) => new Set(prev).add(q.faceId))
    await fetch('/api/feed/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId: q.mediaId, guestId, faceId: q.faceId }),
    })
    onTagged?.()
  }

  async function handleDecline(q: QuestionItem) {
    setAnsweredFaceIds((prev) => new Set(prev).add(q.faceId))
    if (q.suggestedGuestId) {
      await fetch('/api/feed/faces/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ faceId: q.faceId, guestId: q.suggestedGuestId }),
      })
    }
  }

  async function handleNotAGuest(q: QuestionItem) {
    setAnsweredFaceIds((prev) => new Set(prev).add(q.faceId))
    await fetch('/api/feed/faces/not-a-guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ faceId: q.faceId }),
    })
  }

  if (!summary || !summary.done) {
    return null
  }

  const remainingQuestions = summary.questions.filter((q) => !answeredFaceIds.has(q.faceId))
  if (remainingQuestions.length === 0) {
    return null
  }

  return (
    <div className="bg-white/95 rounded-2xl border border-sage/40 p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-sans text-lg text-black">Tag your photos</h3>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-black cursor-pointer"
        >
          <span>Done</span>
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="space-y-2.5">
        {remainingQuestions.map((q) => {
          const query = (searchByFace[q.faceId] ?? '').toLowerCase().trim()
          const matches = query
            ? guestDirectory.filter((g) => g.name.toLowerCase().includes(query)).slice(0, 5)
            : []

          return (
            <div
              key={q.faceId}
              className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50 border border-zinc-200/70"
            >
              <FaceCropThumb
                photoUrl={q.photoUrl}
                boxX={q.boxX}
                boxY={q.boxY}
                boxW={q.boxW}
                boxH={q.boxH}
                className="w-16 h-16 rounded-xl"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                {q.suggestedGuestId && q.suggestedGuestName ? (
                  <>
                    <p className="font-karla text-sm text-black">
                      Is this <strong>{q.suggestedGuestName}</strong>?
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleConfirm(q, q.suggestedGuestId!)}
                        className="px-3 py-1 rounded-lg bg-sage text-white text-xs font-karla font-medium cursor-pointer"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecline(q)}
                        className="px-3 py-1 rounded-lg bg-white border border-zinc-200 text-xs font-karla text-zinc-700 cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      value={searchByFace[q.faceId] ?? ''}
                      onChange={(e) =>
                        setSearchByFace((prev) => ({ ...prev, [q.faceId]: e.target.value }))
                      }
                      placeholder="Who is this? Type a name..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-karla text-xs text-black"
                    />
                    {matches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {matches.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => handleConfirm(q, g.id)}
                            className="px-2.5 py-1 rounded-full bg-white border border-sage text-xs font-karla text-black hover:bg-sage hover:text-white cursor-pointer"
                          >
                            {g.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => handleNotAGuest(q)}
                  className="text-xs font-karla text-zinc-400 hover:text-black whitespace-nowrap cursor-pointer"
                >
                  Not a guest
                </button>
                <button
                  type="button"
                  onClick={() => setAnsweredFaceIds((prev) => new Set(prev).add(q.faceId))}
                  className="text-xs font-karla text-zinc-400 hover:text-black cursor-pointer"
                >
                  Skip
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
