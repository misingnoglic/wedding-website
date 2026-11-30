'use client'

import { useState } from 'react'
import type { GuestDirectoryItem } from '@/lib/feedData'
import { WEDDING_EVENTS } from '@/lib/feedEvents'
import { downloadR2BatchAsZip, type ZipItem } from '@/lib/clientZip'

export interface FeedFilters {
  event: string
  kind: 'all' | 'photo' | 'video'
  source: 'all' | 'guest' | 'professional'
  takenByGuestId: string
  taggedGuestIds: string[]
}

export const EMPTY_FILTERS: FeedFilters = {
  event: 'ALL',
  kind: 'all',
  source: 'all',
  takenByGuestId: '',
  taggedGuestIds: [],
}

export default function FeedFiltersBar({
  filters,
  onChange,
  activeGuestId,
  guestDirectory,
}: {
  filters: FeedFilters
  onChange: (next: FeedFilters) => void
  activeGuestId: string | null
  guestDirectory: GuestDirectoryItem[]
}) {
  const [expanded, setExpanded] = useState(false)
  const [zipLoading, setZipLoading] = useState<string | null>(null)
  const [zipBatches, setZipBatches] = useState<{
    scope: 'me' | 'professional'
    total: number
    batches: Array<{ part: number; items: ZipItem[] }>
  } | null>(null)

  const isPhotosOfMe =
    Boolean(activeGuestId) &&
    filters.taggedGuestIds.length === 1 &&
    filters.taggedGuestIds[0] === activeGuestId &&
    filters.event === 'ALL' &&
    filters.kind === 'all' &&
    filters.source === 'all' &&
    !filters.takenByGuestId

  const hasAnyFilter =
    filters.event !== 'ALL' ||
    filters.kind !== 'all' ||
    filters.source !== 'all' ||
    Boolean(filters.takenByGuestId) ||
    filters.taggedGuestIds.length > 0

  async function openZipModal(scope: 'me' | 'professional') {
    setZipLoading('Preparing download list...')
    try {
      const qs = new URLSearchParams({ scope })
      if (scope === 'me' && activeGuestId) qs.set('guestId', activeGuestId)
      const res = await fetch(`/api/feed/download-manifest?${qs.toString()}`)
      if (!res.ok) return
      const data = (await res.json()) as {
        total: number
        batches: Array<{ part: number; items: ZipItem[] }>
      }
      if (data.batches.length === 1) {
        // Single batch (<= 50 photos) downloads immediately
        await downloadR2BatchAsZip(
          data.batches[0].items,
          scope === 'professional' ? 'wedding-professional-photos.zip' : 'my-wedding-photos.zip',
          (done, total) => setZipLoading(`Zipping ${done} / ${total}...`)
        )
        setZipBatches(null)
      } else {
        setZipBatches({ scope, total: data.total, batches: data.batches })
      }
    } finally {
      setZipLoading(null)
    }
  }

  async function downloadPart(part: number, items: ZipItem[], scope: 'me' | 'professional') {
    setZipLoading(`Zipping Part ${part} (0 / ${items.length})...`)
    try {
      await downloadR2BatchAsZip(
        items,
        `${scope === 'professional' ? 'wedding-pro' : 'my-wedding-photos'}-part-${part}.zip`,
        (done, total) => setZipLoading(`Zipping Part ${part} (${done} / ${total})...`)
      )
    } finally {
      setZipLoading(null)
    }
  }

  function toggleTaggedGuest(guestId: string) {
    const exists = filters.taggedGuestIds.includes(guestId)
    onChange({
      ...filters,
      taggedGuestIds: exists
        ? filters.taggedGuestIds.filter((id) => id !== guestId)
        : [...filters.taggedGuestIds, guestId],
    })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {activeGuestId && (
          <button
            type="button"
            onClick={() =>
              onChange(
                isPhotosOfMe
                  ? EMPTY_FILTERS
                  : { ...EMPTY_FILTERS, taggedGuestIds: [activeGuestId] }
              )
            }
            className={`px-3.5 py-1.5 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
              isPhotosOfMe
                ? 'bg-sage text-white'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage'
            }`}
          >
            Photos of me
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            onChange({
              ...filters,
              source: filters.source === 'professional' ? 'all' : 'professional',
            })
          }
          className={`px-3.5 py-1.5 rounded-full text-xs font-karla transition-colors cursor-pointer ${
            filters.source === 'professional'
              ? 'bg-black text-white'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage'
          }`}
        >
          Professional
        </button>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className={`px-3.5 py-1.5 rounded-full text-xs font-karla transition-colors cursor-pointer ${
            expanded || (hasAnyFilter && !isPhotosOfMe)
              ? 'bg-zinc-900 text-white'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage'
          }`}
        >
          Filters {hasAnyFilter ? '•' : '▾'}
        </button>

        {hasAnyFilter && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTERS)}
            className="text-xs font-karla text-zinc-500 hover:text-black cursor-pointer px-2"
          >
            Clear
          </button>
        )}

        <div className="ml-auto flex items-center gap-2">
          {isPhotosOfMe && (
            <button
              type="button"
              disabled={Boolean(zipLoading)}
              onClick={() => openZipModal('me')}
              className="px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-xs font-karla text-zinc-700 cursor-pointer disabled:opacity-50"
            >
              {zipLoading || '↓ Download photos of me'}
            </button>
          )}
          {filters.source === 'professional' && (
            <button
              type="button"
              disabled={Boolean(zipLoading)}
              onClick={() => openZipModal('professional')}
              className="px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-xs font-karla text-zinc-700 cursor-pointer disabled:opacity-50"
            >
              {zipLoading || '↓ Download pro album'}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
                Event
              </span>
              <select
                value={filters.event}
                onChange={(e) => onChange({ ...filters, event: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-karla"
              >
                <option value="ALL">All events</option>
                {WEDDING_EVENTS.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
                Type
              </span>
              <select
                value={filters.kind}
                onChange={(e) =>
                  onChange({ ...filters, kind: e.target.value as FeedFilters['kind'] })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-karla"
              >
                <option value="all">Photos &amp; videos</option>
                <option value="photo">Photos only</option>
                <option value="video">Videos only</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
                Taken by
              </span>
              <select
                value={filters.takenByGuestId}
                onChange={(e) => onChange({ ...filters, takenByGuestId: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-karla"
              >
                <option value="">Anyone</option>
                {guestDirectory.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
              People in photo (all selected must appear)
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {guestDirectory.map((g) => {
                const selected = filters.taggedGuestIds.includes(g.id)
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleTaggedGuest(g.id)}
                    className={`px-2.5 py-1 rounded-full text-xs font-karla cursor-pointer transition-colors ${
                      selected
                        ? 'bg-sage text-white'
                        : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    {g.name}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {zipBatches && (
        <div className="bg-white rounded-2xl border border-sage/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-sans text-sm text-black">
              {zipBatches.total} photos ready (split into {zipBatches.batches.length} zip parts for phone safety)
            </p>
            <button
              type="button"
              onClick={() => setZipBatches(null)}
              className="text-xs text-zinc-400 hover:text-black cursor-pointer"
            >
              ✕
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {zipBatches.batches.map((b) => (
              <button
                key={b.part}
                type="button"
                disabled={Boolean(zipLoading)}
                onClick={() => downloadPart(b.part, b.items, zipBatches.scope)}
                className="px-3.5 py-1.5 rounded-lg bg-black text-white text-xs font-karla hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
              >
                Download Part {b.part} ({b.items.length})
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
