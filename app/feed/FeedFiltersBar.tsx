'use client'

import { useMemo, useRef, useState } from 'react'
import { ArrowUpDown, Search, SlidersHorizontal, Sparkles, User, Users, X } from 'lucide-react'
import type { FeedSort, GridSort, GuestDirectoryItem } from '@/lib/feedData'
import { eventLabel, WEDDING_EVENTS } from '@/lib/feedEvents'
import type { PeopleMatch } from '@/lib/feedPeopleFilter'

export interface FeedFilters {
  event: string
  kind: 'all' | 'photo' | 'video'
  takenByGuestId: string
  taggedGuestIds: string[]
  /** With several people: photos with any of them, or only photos with all of them */
  peopleMatch: PeopleMatch
  /** Only photos where the selected people's faces are clear */
  clearFacesOnly: boolean
}

export const EMPTY_FILTERS: FeedFilters = {
  event: 'ALL',
  kind: 'all',
  takenByGuestId: '',
  taggedGuestIds: [],
  peopleMatch: 'any',
  clearFacesOnly: false,
}

const PEOPLE_MATCH_OPTIONS: Array<{ value: PeopleMatch; label: string }> = [
  { value: 'any', label: 'Any of them' },
  { value: 'all', label: 'All together' },
]

export function hasActiveFilters(filters: FeedFilters): boolean {
  return (
    filters.event !== 'ALL' ||
    filters.kind !== 'all' ||
    Boolean(filters.takenByGuestId) ||
    filters.taggedGuestIds.length > 0
  )
}

const FEED_SORT_OPTIONS: Array<{ value: FeedSort; label: string }> = [
  { value: 'posted_desc', label: 'Date posted (newest)' },
  { value: 'posted_asc', label: 'Date posted (oldest)' },
  { value: 'taken_desc', label: 'Date taken (newest)' },
  { value: 'taken_asc', label: 'Date taken (oldest)' },
]

const GRID_SORT_OPTIONS: Array<{ value: GridSort; label: string }> = [
  { value: 'posted_desc', label: 'Date posted (newest)' },
  { value: 'posted_asc', label: 'Date posted (oldest)' },
  { value: 'taken_desc', label: 'Date taken (newest)' },
  { value: 'taken_asc', label: 'Date taken (oldest)' },
  { value: 'people_desc', label: 'People (most)' },
  { value: 'people_asc', label: 'People (fewest)' },
]

export default function FeedFiltersBar({
  filters,
  onChange,
  viewMode,
  feedSort,
  gridSort,
  onFeedSortChange,
  onGridSortChange,
  activeGuestId,
  guestDirectory,
  gridTotalCount,
}: {
  filters: FeedFilters
  onChange: (next: FeedFilters) => void
  viewMode: 'feed' | 'grid'
  feedSort: FeedSort
  gridSort: GridSort
  onFeedSortChange: (next: FeedSort) => void
  onGridSortChange: (next: GridSort) => void
  activeGuestId: string | null
  guestDirectory: GuestDirectoryItem[]
  gridTotalCount: number | null
}) {
  const [expanded, setExpanded] = useState(false)
  const [personQuery, setPersonQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)

  const guestById = useMemo(
    () => new Map(guestDirectory.map((g) => [g.id, g])),
    [guestDirectory]
  )

  const isPhotosOfMe =
    Boolean(activeGuestId) &&
    filters.taggedGuestIds.length === 1 &&
    filters.taggedGuestIds[0] === activeGuestId &&
    filters.event === 'ALL' &&
    filters.kind === 'all' &&
    !filters.takenByGuestId

  const activeFilterCount =
    (filters.event !== 'ALL' ? 1 : 0) +
    (filters.kind !== 'all' ? 1 : 0) +
    (filters.takenByGuestId ? 1 : 0) +
    filters.taggedGuestIds.length

  const anyFilter = activeFilterCount > 0

  const filteredGuests = useMemo(() => {
    const q = personQuery.trim().toLowerCase()
    const unselected = guestDirectory.filter((g) => !filters.taggedGuestIds.includes(g.id))
    if (!q) return unselected
    return unselected.filter((g) => g.name.toLowerCase().includes(q))
  }, [guestDirectory, filters.taggedGuestIds, personQuery])

  function toggleTaggedGuest(guestId: string) {
    const taggedGuestIds = filters.taggedGuestIds.includes(guestId)
      ? filters.taggedGuestIds.filter((id) => id !== guestId)
      : [...filters.taggedGuestIds, guestId]
    onChange({
      ...filters,
      taggedGuestIds,
      // These controls are hidden when they don't apply, so don't leave them switched on
      peopleMatch: taggedGuestIds.length > 1 ? filters.peopleMatch : 'any',
      clearFacesOnly: taggedGuestIds.length > 0 && filters.clearFacesOnly,
    })
  }

  function handleClearAll() {
    setPersonQuery('')
    onChange(EMPTY_FILTERS)
  }

  function handleOpenPeopleSearch() {
    setExpanded(true)
    requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })
  }

  return (
    <div className="space-y-3">
      {/* Quick filter pills + Sort */}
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
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
              isPhotosOfMe
                ? 'bg-sage text-white border border-sage'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage hover:text-black'
            }`}
          >
            <User className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Photos of me</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleOpenPeopleSearch}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
            filters.taggedGuestIds.length > 0 && !isPhotosOfMe
              ? 'bg-sage text-white border border-sage'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage hover:text-black'
          }`}
        >
          <Users className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>
            {filters.taggedGuestIds.length > 0 && !isPhotosOfMe
              ? `People (${filters.taggedGuestIds.length})`
              : 'Search by person'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
            expanded || (anyFilter && !isPhotosOfMe)
              ? 'bg-black text-white border border-black'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage hover:text-black'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>{expanded ? 'Hide filters' : 'Filters'}</span>
          {activeFilterCount > 0 && !expanded && (
            <span className="inline-flex items-center justify-center min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-white/20 text-[10px] font-semibold leading-none">
              {activeFilterCount}
            </span>
          )}
        </button>

        {anyFilter && (
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-karla text-zinc-500 hover:text-black transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Clear</span>
          </button>
        )}

        {/* Sort selector */}
        <div className="sm:ml-auto flex items-center gap-2">
          {viewMode === 'grid' && gridTotalCount !== null && (
            <span className="text-xs font-karla text-zinc-400">
              {gridTotalCount} {gridTotalCount === 1 ? 'item' : 'items'}
            </span>
          )}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-xs font-karla text-zinc-700 transition-colors">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.75} />
            <span className="sr-only">Sort by</span>
            {viewMode === 'grid' ? (
              <select
                value={gridSort}
                onChange={(e) => onGridSortChange(e.target.value as GridSort)}
                aria-label="Sort grid"
                className="bg-transparent text-xs font-karla text-zinc-700 focus:outline-none cursor-pointer pr-1"
              >
                {GRID_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={feedSort}
                onChange={(e) => onFeedSortChange(e.target.value as FeedSort)}
                aria-label="Sort feed"
                className="bg-transparent text-xs font-karla text-zinc-700 focus:outline-none cursor-pointer pr-1"
              >
                {FEED_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </label>
        </div>
      </div>

      {/* How to match the selected people */}
      {filters.taggedGuestIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {filters.taggedGuestIds.length > 1 && (
            <div
              role="group"
              aria-label="Which photos to show"
              className="inline-flex rounded-full bg-white border border-zinc-200 p-0.5"
            >
              {PEOPLE_MATCH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={filters.peopleMatch === opt.value}
                  onClick={() => {
                    if (filters.peopleMatch !== opt.value) {
                      onChange({ ...filters, peopleMatch: opt.value })
                    }
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
                    filters.peopleMatch === opt.value
                      ? 'bg-sage text-white'
                      : 'text-zinc-700 hover:text-black'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            aria-pressed={filters.clearFacesOnly}
            onClick={() => onChange({ ...filters, clearFacesOnly: !filters.clearFacesOnly })}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-karla font-medium transition-colors cursor-pointer ${
              filters.clearFacesOnly
                ? 'bg-sage text-white border border-sage'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage hover:text-black'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Best photos only</span>
          </button>
        </div>
      )}

      {/* Active filter chips when collapsed */}
      {anyFilter && !expanded && !isPhotosOfMe && (
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.taggedGuestIds.map((gid) => {
            const name = guestById.get(gid)?.name ?? 'Guest'
            return (
              <button
                key={gid}
                type="button"
                onClick={() => toggleTaggedGuest(gid)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sage/15 text-sage text-xs font-karla font-medium hover:bg-sage/25 transition-colors cursor-pointer"
              >
                <span>{name}</span>
                <X className="w-3 h-3" strokeWidth={2} />
              </button>
            )
          })}
          {filters.event !== 'ALL' && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, event: 'ALL' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 text-xs font-karla hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <span>{eventLabel(filters.event)}</span>
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          )}
          {filters.kind !== 'all' && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, kind: 'all' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 text-xs font-karla hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <span>{filters.kind === 'photo' ? 'Photos only' : 'Videos only'}</span>
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          )}
          {filters.takenByGuestId && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, takenByGuestId: '' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 text-xs font-karla hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <span>
                Posted by {guestById.get(filters.takenByGuestId)?.name ?? 'Guest'}
              </span>
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          )}
        </div>
      )}

      {/* Expanded filters panel */}
      {expanded && (
        <div className="bg-white/95 rounded-2xl border border-zinc-200/80 shadow-sm p-4 space-y-4">
          {/* Search by person */}
          <div className="space-y-2">
            <span className="block text-[11px] font-karla uppercase tracking-wider text-zinc-500">
              People in photo
            </span>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={personQuery}
                onChange={(e) => setPersonQuery(e.target.value)}
                placeholder="Search guests by name..."
                className="w-full pl-8 pr-8 py-2 rounded-xl border border-zinc-200 focus:border-sage focus:outline-none bg-white text-xs font-karla text-black placeholder:text-zinc-400"
              />
              {personQuery && (
                <button
                  type="button"
                  onClick={() => setPersonQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>

            {/* Selected people chips */}
            {filters.taggedGuestIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {filters.taggedGuestIds.map((gid) => {
                  const name = guestById.get(gid)?.name ?? 'Guest'
                  return (
                    <button
                      key={gid}
                      type="button"
                      onClick={() => toggleTaggedGuest(gid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sage text-white text-xs font-karla font-medium hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <span>{name}</span>
                      <X className="w-3 h-3" strokeWidth={2} />
                    </button>
                  )
                })}
              </div>
            )}

            {/* Matching guest pills */}
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pt-0.5">
              {filteredGuests.length > 0 ? (
                filteredGuests.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      toggleTaggedGuest(g.id)
                      setPersonQuery('')
                    }}
                    className="px-2.5 py-1 rounded-full text-xs font-karla bg-zinc-100 text-zinc-700 hover:bg-zinc-200 hover:text-black cursor-pointer transition-colors"
                  >
                    {g.name}
                  </button>
                ))
              ) : (
                <p className="text-xs font-karla text-zinc-400 py-1">
                  No guests matching &ldquo;{personQuery}&rdquo;
                </p>
              )}
            </div>
          </div>

          {/* Event, Type, Posted by */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-100">
            <label className="block space-y-1">
              <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
                Event
              </span>
              <select
                value={filters.event}
                onChange={(e) => onChange({ ...filters, event: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 focus:border-sage focus:outline-none bg-white text-xs font-karla text-black"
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
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 focus:border-sage focus:outline-none bg-white text-xs font-karla text-black"
              >
                <option value="all">Photos &amp; videos</option>
                <option value="photo">Photos only</option>
                <option value="video">Videos only</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-karla uppercase tracking-wider text-zinc-500">
                Posted by
              </span>
              <select
                value={filters.takenByGuestId}
                onChange={(e) => onChange({ ...filters, takenByGuestId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 focus:border-sage focus:outline-none bg-white text-xs font-karla text-black"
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
        </div>
      )}
    </div>
  )
}
