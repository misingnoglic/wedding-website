'use client'

import Link from 'next/link'
import { useMemo, useOptimistic, useState, useTransition } from 'react'
import { buildAffinityMap, effectiveWeights, findSeatingWarnings, HEAD_SEATS, isInSeatingPool, partyPairConstraints } from '@/lib/seating'
import { FlatGuest, SeatingData } from '../../types'
import { applySeatingPatch, RunSeatingAction, SeatingState } from '../seating/state'
import GuestRatings from '../seating/GuestRatings'
import GroupsPanel from '../seating/GroupsPanel'

interface SeatingTabProps {
  guests: FlatGuest[]
  seating: SeatingData
  canEdit: boolean
}

type SeatingView = 'groups' | 'ratings'

export default function SeatingTab({ guests, seating, canEdit }: SeatingTabProps) {
  const [view, setView] = useState<SeatingView>(seating.groups.length === 0 ? 'groups' : 'ratings')
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const serverState = useMemo<SeatingState>(
    () => ({
      groups: seating.groups,
      links: seating.links,
      relationships: seating.relationships,
      excludedIds: new Set(guests.filter((g) => g.excludeFromSeating).map((g) => g.id)),
      headIds: new Set(guests.filter((g) => g.seatRequirement === 'HEAD').map((g) => g.id)),
      weights: new Map(guests.flatMap((g) => (g.seatingWeight !== null ? [[g.id, g.seatingWeight]] : []))),
    }),
    [seating, guests]
  )
  const [state, addPatch] = useOptimistic(serverState, applySeatingPatch)

  // Apply the edit locally right away, then persist it; revalidation replaces the optimistic copy
  const run: RunSeatingAction = (patch, action) => {
    if (!canEdit) {
      setError('Read-only admin access: seating changes are disabled.')
      return
    }
    setError(null)
    startTransition(async () => {
      if (patch) addPatch(patch)
      const result = await action()
      if ('error' in result) setError(result.error)
    })
  }

  const poolGuests = useMemo(
    () =>
      guests
        .filter((g) => isInSeatingPool({ ...g, excludeFromSeating: state.excludedIds.has(g.id) }))
        .sort((a, b) => a.familyName.localeCompare(b.familyName) || a.name.localeCompare(b.name)),
    [guests, state.excludedIds]
  )
  const excludedGuests = useMemo(
    () => guests.filter((g) => state.excludedIds.has(g.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [guests, state.excludedIds]
  )

  const affinityMap = useMemo(
    () => buildAffinityMap(poolGuests, state.groups, state.relationships, state.links),
    [poolGuests, state.groups, state.relationships, state.links]
  )
  const weights = useMemo(
    () => effectiveWeights(poolGuests.map((g) => ({ id: g.id, seatingWeight: state.weights.get(g.id) ?? null })), state.groups),
    [poolGuests, state.weights, state.groups]
  )
  // Parties of two sit together by default (the Seating Lab can turn this off)
  const impliedConstraints = useMemo(() => partyPairConstraints(poolGuests, state.relationships), [poolGuests, state.relationships])
  const warnings = useMemo(
    () => findSeatingWarnings(poolGuests.map((g) => g.id), affinityMap, [...state.relationships, ...impliedConstraints], [...state.headIds]),
    [poolGuests, affinityMap, state.relationships, impliedConstraints, state.headIds]
  )

  const poolIds = new Set(poolGuests.map((g) => g.id))
  const headCount = [...state.headIds].filter((id) => poolIds.has(id)).length
  const poolRelationships = state.relationships.filter((r) => poolIds.has(r.guestAId) && poolIds.has(r.guestBId))
  const stats = [
    { label: 'In seating pool', value: poolGuests.length },
    { label: 'Excluded', value: excludedGuests.length },
    { label: 'Groups', value: state.groups.length },
    { label: 'Links', value: state.links.length },
    { label: 'Explicit ratings', value: poolRelationships.filter((r) => r.affinity !== null).length },
    { label: 'Weighted guests', value: [...weights.values()].filter((w) => w.weight !== 1).length },
    { label: 'Hard constraints', value: poolRelationships.filter((r) => r.constraint !== null).length + impliedConstraints.length },
    { label: 'No strong tie', value: warnings.isolated.size, warn: warnings.isolated.size > 0 },
    { label: 'Over-constrained', value: warnings.overConstrained.size, warn: warnings.overConstrained.size > 0 },
    {
      label: `of ${HEAD_SEATS} head seats claimed`,
      value: headCount,
      warn: warnings.headConflicts.size > 0,
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center bg-white p-4 rounded-2xl border border-zinc-200/80 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {stats.map((s) => (
            <div
              key={s.label}
              className={`px-3 py-1.5 rounded-xl border text-xs font-karla ${
                s.warn ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-zinc-50 border-zinc-100 text-zinc-600'
              }`}
            >
              <span className="font-mono font-semibold text-sm mr-1.5">{s.value}</span>
              {s.label}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/admin/seating"
            className="px-4 py-2 rounded-xl bg-black text-white text-sm font-medium hover:bg-zinc-800 transition-colors"
          >
            Open Seating Lab →
          </Link>
          <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
            {(['groups', 'ratings'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-4 py-1.5 rounded-lg text-sm font-sans transition-all cursor-pointer ${
                  view === v ? 'bg-white text-black shadow-sm font-medium' : 'text-zinc-500 hover:text-black'
                }`}
              >
                {v === 'groups' ? 'Groups & Links' : 'Guest Ratings'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex justify-between items-center">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {view === 'groups' ? (
        <GroupsPanel groups={state.groups} links={state.links} poolGuests={poolGuests} allGuests={guests} run={run} />
      ) : (
        <GuestRatings
          poolGuests={poolGuests}
          excludedGuests={excludedGuests}
          headIds={state.headIds}
          ownWeights={state.weights}
          weights={weights}
          groups={state.groups}
          relationships={state.relationships}
          affinityMap={affinityMap}
          warnings={warnings}
          run={run}
        />
      )}
    </div>
  )
}
