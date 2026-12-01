'use client'

import { useEffect, useState } from 'react'
import type { GuestDirectoryItem } from '@/lib/feedData'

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

  useEffect(() => {
    if (mediaIds.length === 0) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    async function poll() {
      const res = await fetch(
        `/api/feed/upload-summary?mediaIds=${encodeURIComponent(mediaIds.join(','))}`
      )
      if (!cancelled && res.ok) {
        const data = (await res.json()) as UploadSummaryResponse
        setSummary(data)
        if (!data.done) {
          timer = setTimeout(poll, 2500)
        }
      }
    }

    poll()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [mediaIds])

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

  if (!summary) {
    return (
      <div className="bg-white/95 rounded-2xl border border-sage/30 p-5 shadow-sm">
        <p className="font-karla text-sm text-zinc-600">Scanning uploaded photos for faces...</p>
      </div>
    )
  }

  const remainingQuestions = summary.questions.filter((q) => !answeredFaceIds.has(q.faceId))
  const foundNames = summary.foundGuests.map((g) => g.name)

  return (
    <div className="bg-white/95 rounded-2xl border border-sage/40 p-5 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-sans text-lg text-black">What your photos did</h3>
          {foundNames.length > 0 ? (
            <p className="font-karla text-sm text-zinc-600 mt-0.5">
              Found{' '}
              <strong className="text-black">
                {foundNames.slice(0, 3).join(', ')}
                {foundNames.length > 3 ? ` and ${foundNames.length - 3} others` : ''}
              </strong>
              . These are now in their Photos of me.
            </p>
          ) : (
            <p className="font-karla text-sm text-zinc-500 mt-0.5">
              {summary.done
                ? 'Your upload is live in the feed!'
                : `Matching faces (${summary.processed} / ${summary.total} finished)...`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-karla text-zinc-400 hover:text-black cursor-pointer"
        >
          Done ✕
        </button>
      </div>

      {remainingQuestions.length > 0 && (
        <div className="space-y-3 pt-3 border-t border-zinc-100">
          <p className="font-sans text-xs uppercase tracking-widest text-zinc-500">
            Who&apos;s in this? (optional — skip anytime)
          </p>
          <div className="space-y-2.5">
            {remainingQuestions.map((q) => {
              const cx = Math.min(100, Math.max(0, (q.boxX + q.boxW / 2) * 100))
              const cy = Math.min(100, Math.max(0, (q.boxY + q.boxH / 2) * 100))
              const query = (searchByFace[q.faceId] ?? '').toLowerCase().trim()
              const matches = query
                ? guestDirectory.filter((g) => g.name.toLowerCase().includes(query)).slice(0, 5)
                : []

              return (
                <div
                  key={q.faceId}
                  className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50 border border-zinc-200/70"
                >
                  {q.photoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={q.photoUrl}
                      alt=""
                      className="w-14 h-14 rounded-xl object-cover shrink-0 bg-zinc-200"
                      style={{ objectPosition: `${cx}% ${cy}%` }}
                    />
                  )}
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
                  <button
                    type="button"
                    onClick={() => setAnsweredFaceIds((prev) => new Set(prev).add(q.faceId))}
                    className="text-xs font-karla text-zinc-400 hover:text-black shrink-0 cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
