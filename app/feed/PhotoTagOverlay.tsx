'use client'

import { useRef, useState } from 'react'
import MuxPlayer from '@mux/mux-player-react'
import { Check, UserPlus, X } from 'lucide-react'
import type { FeedFaceItem, FeedMediaItem, FeedTagItem, GuestDirectoryItem } from '@/lib/feedData'
import { MUX_PLAYER_BRAND_PROPS, MUX_PLAYER_CLEAN_STYLE } from './muxPlayerTheme'

export default function PhotoTagOverlay({
  media,
  guestDirectory,
  onTagAdded,
  onTagRemoved,
}: {
  media: FeedMediaItem
  guestDirectory: GuestDirectoryItem[]
  onTagAdded: (mediaId: string, tag: FeedTagItem) => void
  onTagRemoved: (mediaId: string, guestId: string, faceId: string | null) => void
}) {
  const [taggingMode, setTaggingMode] = useState(false)
  const [activeFace, setActiveFace] = useState<FeedFaceItem | null>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [localDeclines, setLocalDeclines] = useState<Record<string, string[]>>({})
  const searchInputRef = useRef<HTMLInputElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [undoInfo, setUndoInfo] = useState<{
    mediaId: string
    guestId: string
    guestName: string
    faceId: string | null
  } | null>(null)

  const tagByFaceId = new Map(
    media.tags.filter((t) => t.faceId).map((t) => [t.faceId!, t])
  )
  const taggedGuestIds = new Set(media.tags.map((t) => t.guestId))

  function getSuggestedGuest(face: FeedFaceItem): { id: string; name: string } | null {
    if (tagByFaceId.has(face.id)) return null
    if (!face.groupGuestId || !face.groupGuestName) return null
    if (taggedGuestIds.has(face.groupGuestId)) return null
    if (face.declinedGuestIds.includes(face.groupGuestId)) return null
    if (localDeclines[face.id]?.includes(face.groupGuestId)) return null
    return { id: face.groupGuestId, name: face.groupGuestName }
  }

  const activeSuggestion = activeFace ? getSuggestedGuest(activeFace) : null

  const filteredGuests = search.trim()
    ? guestDirectory
        .filter((g) => g.name.toLowerCase().includes(search.toLowerCase().trim()))
        .slice(0, 6)
    : guestDirectory.slice(0, 6)

  async function assignTag(guestId: string, faceId: string | null) {
    setBusy(true)
    try {
      const res = await fetch('/api/feed/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId: media.id, guestId, faceId }),
      })
      if (res.ok) {
        const data = (await res.json()) as { tag: FeedTagItem }
        if (faceId) {
          setLocalDeclines((prev) => {
            const list = prev[faceId]
            if (!list?.includes(guestId)) return prev
            return { ...prev, [faceId]: list.filter((id) => id !== guestId) }
          })
        }
        onTagAdded(media.id, data.tag)
        setActiveFace(null)
        setSearch('')
        setUndoInfo(null)
      }
    } finally {
      setBusy(false)
    }
  }

  async function declineSuggestion(faceId: string, guestId: string) {
    setLocalDeclines((prev) => ({
      ...prev,
      [faceId]: prev[faceId]?.includes(guestId) ? prev[faceId] : [...(prev[faceId] ?? []), guestId],
    }))
    requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })
    await fetch('/api/feed/faces/decline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ faceId, guestId }),
    }).catch(() => {})
  }

  async function removeTag(tag: FeedTagItem) {
    const res = await fetch('/api/feed/tags', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId: media.id, guestId: tag.guestId }),
    })
    if (res.ok) {
      if (tag.faceId) {
        const fid = tag.faceId
        setLocalDeclines((prev) => ({
          ...prev,
          [fid]: prev[fid]?.includes(tag.guestId) ? prev[fid] : [...(prev[fid] ?? []), tag.guestId],
        }))
      }
      onTagRemoved(media.id, tag.guestId, tag.faceId)
      setUndoInfo({
        mediaId: media.id,
        guestId: tag.guestId,
        guestName: tag.guestName,
        faceId: tag.faceId,
      })
    }
  }

  return (
    <div className="w-full space-y-3">
      {/* Video player OR image with clickable face boxes */}
      {media.kind === 'video' ? (
        <div className="w-full max-w-3xl mx-auto rounded-xl overflow-hidden bg-black">
          {media.muxPlaybackId && media.muxStatus === 'ready' ? (
            <MuxPlayer
              {...MUX_PLAYER_BRAND_PROPS}
              playbackId={media.muxPlaybackId}
              tokens={
                media.muxPlaybackToken
                  ? {
                      playback: media.muxPlaybackToken,
                      ...(media.muxThumbToken ? { thumbnail: media.muxThumbToken } : {}),
                    }
                  : undefined
              }
              streamType="on-demand"
              playsInline
              onPlay={(e) => {
                document.querySelectorAll('mux-player').forEach((el) => {
                  if (
                    el !== e.currentTarget &&
                    typeof (el as unknown as HTMLMediaElement).pause === 'function'
                  ) {
                    ;(el as unknown as HTMLMediaElement).pause()
                  }
                })
              }}
              style={{
                ...MUX_PLAYER_CLEAN_STYLE,
                width: '100%',
                height: 'min(68vh, 38rem)',
                '--media-object-fit': 'contain',
              }}
            />
          ) : (
            <div className="py-24 px-4 flex flex-col items-center justify-center gap-3 text-center text-zinc-300 font-karla text-sm">
              {media.muxStatus === 'errored' ? (
                <span>Video could not be processed. You can still download the original file above.</span>
              ) : (
                <>
                  <span className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  <span>Processing video… it will be playable in a few seconds.</span>
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex justify-center w-full">
          <div className="relative inline-block max-w-full">
            {media.displayUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={media.displayUrl}
                alt="Wedding photo"
                draggable={false}
                className="max-h-[68vh] w-auto max-w-full rounded-lg object-contain mx-auto"
              />
            )}
          {taggingMode &&
            media.faces.map((face) => {
              const tag = tagByFaceId.get(face.id)
              const suggestion = getSuggestedGuest(face)
              return (
                <button
                  key={face.id}
                  type="button"
                  onClick={() => {
                    setActiveFace(face)
                    setSearch('')
                    if (suggestion) {
                      requestAnimationFrame(() => {
                        popoverRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      })
                    } else {
                      requestAnimationFrame(() => {
                        searchInputRef.current?.focus()
                        searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      })
                    }
                  }}
                  style={{
                    left: `${face.boxX * 100}%`,
                    top: `${face.boxY * 100}%`,
                    width: `${face.boxW * 100}%`,
                    height: `${face.boxH * 100}%`,
                  }}
                  className={`absolute rounded-md border-2 transition-colors cursor-pointer ${
                    activeFace?.id === face.id
                      ? 'border-sage bg-sage/15'
                      : tag
                        ? 'border-white/70 hover:border-sage'
                        : 'border-amber-300/80 border-dashed hover:border-amber-200'
                  }`}
                  title={
                    tag
                      ? tag.guestName
                      : suggestion
                        ? `Is this ${suggestion.name}?`
                        : 'Tap to tag'
                  }
                >
                  {tag ? (
                    <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-full bg-black/75 text-white text-[11px] font-karla">
                      {tag.guestName}
                    </span>
                  ) : suggestion ? (
                    <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-full bg-amber-950/85 border border-amber-300/50 text-amber-100 text-[11px] font-karla">
                      {suggestion.name}?
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Tag pills + manual "+ Tag someone" button */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {media.tags.map((t) => (
          <span
            key={t.id}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-white text-xs font-karla"
          >
            {t.guestName}
            <button
              type="button"
              onClick={() => removeTag(t)}
              className="text-white/70 hover:text-white cursor-pointer"
              aria-label={`Remove ${t.guestName}`}
            >
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => {
            setTaggingMode((v) => !v)
            setActiveFace(null)
            setSearch('')
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-karla hover:opacity-90 cursor-pointer ${
            taggingMode ? 'bg-white text-black font-medium' : 'bg-sage text-white'
          }`}
        >
          {taggingMode ? (
            <>
              <Check className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Done tagging</span>
            </>
          ) : (
            <>
              <UserPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Tag someone</span>
            </>
          )}
        </button>
      </div>

      {/* Undo toast after removing a tag */}
      {undoInfo && (
        <div className="mx-auto max-w-sm bg-zinc-800 text-white rounded-xl px-4 py-2 flex items-center justify-between text-xs font-karla">
          <span>Removed {undoInfo.guestName}</span>
          <button
            type="button"
            onClick={() => assignTag(undoInfo.guestId, undoInfo.faceId)}
            className="text-sage font-semibold hover:underline cursor-pointer"
          >
            Undo
          </button>
        </div>
      )}

      {/* Tag picker popover (for a tapped face OR manual tag-without-face) */}
      {taggingMode && (
        <div
          ref={popoverRef}
          className="mx-auto max-w-sm bg-white rounded-xl p-3.5 text-left space-y-2.5 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <span className="font-sans text-xs uppercase tracking-wider text-zinc-600">
              {activeFace && activeSuggestion
                ? 'Confirm face'
                : activeFace
                  ? 'Who is this face?'
                  : media.faces.length > 0
                    ? 'Tap a face above, or tag someone'
                    : 'Tag someone in this item'}
            </span>
            <button
              type="button"
              onClick={() => {
                setTaggingMode(false)
                setActiveFace(null)
                setSearch('')
              }}
              className="text-zinc-400 hover:text-black cursor-pointer"
              aria-label="Close tag picker"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
          {activeFace && activeSuggestion ? (
            <div className="space-y-2.5">
              <p className="font-karla text-sm text-black">
                Is this <strong>{activeSuggestion.name}</strong>?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => assignTag(activeSuggestion.id, activeFace.id)}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-sage text-white text-xs font-karla font-medium hover:opacity-90 cursor-pointer disabled:opacity-60"
                >
                  Yes
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => declineSuggestion(activeFace.id, activeSuggestion.id)}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-karla text-zinc-800 cursor-pointer disabled:opacity-60"
                >
                  No, someone else
                </button>
              </div>
            </div>
          ) : (
            <>
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guest name..."
                autoFocus
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 focus:border-sage focus:ring-2 focus:ring-sage/30 focus:outline-none font-karla text-sm text-black"
              />
              <div className="flex flex-wrap gap-1.5">
                {filteredGuests.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    disabled={busy}
                    onClick={() => assignTag(g.id, activeFace?.id ?? null)}
                    className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-sage hover:text-white text-xs font-karla text-black cursor-pointer disabled:opacity-60"
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
