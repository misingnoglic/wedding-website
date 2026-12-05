'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import {
  deleteItineraryEntry,
  deleteItineraryGroup,
  EntryInput,
  saveItineraryEntry,
  saveItineraryGroup,
  setEntryGuest,
  setFamilyPersianTime,
  setGroupMember,
} from '@/app/actions/itinerary'
import { compareEntries, describeAudience, EntryData, formatDate, formatTimeRange, lastNameKey, RSVP_EVENT_LABELS, RSVP_EVENTS, RsvpEvent } from '@/lib/itinerary'
import EntryEditor from './EntryEditor'
import PeoplePicker from './PeoplePicker'
import { AdminFamily, AdminGroup, allMembers } from './types'

interface Props {
  entries: EntryData[]
  groups: AdminGroup[]
  families: AdminFamily[]
  canEdit?: boolean
}

type View = 'events' | 'guests' | 'groups'
type Run = (fn: () => Promise<{ error?: string }>, after?: () => void) => void

export default function ItineraryAdmin({ entries, groups, families, canEdit = true }: Props) {
  const router = useRouter()
  const [view, setView] = useState<View>('events')
  const [busy, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const run: Run = (fn, after) => {
    if (!canEdit) {
      setError('Read-only admin access: itinerary edits are disabled.')
      return
    }
    setError(null)
    startTransition(async () => {
      const res = await fn()
      if (res.error) {
        setError(res.error)
        return
      }
      after?.()
      router.refresh()
    })
  }

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 animate-fade-in font-karla">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <Link href="/admin" className="text-xs text-zinc-500 hover:text-black">
            ← Admin
          </Link>
          <h1 className="text-3xl font-sans text-black mt-1">Itinerary</h1>
          <p className="text-sm text-zinc-500">Who sees what on the itinerary page.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/itinerary" className="px-4 py-2 rounded-xl border border-zinc-200 text-sm hover:border-black">
            Preview page →
          </Link>
          <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
            {(
              [
                ['events', 'By event'],
                ['guests', 'By guest'],
                ['groups', 'Groups'],
              ] as const
            ).map(([id, text]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`px-4 py-1.5 rounded-lg text-sm font-sans cursor-pointer ${
                  view === id ? 'bg-white text-black shadow-sm font-medium' : 'text-zinc-500 hover:text-black'
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm flex justify-between">
          {error}
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {view === 'events' && <EventsView entries={entries} groups={groups} families={families} busy={busy} run={run} />}
      {view === 'guests' && <GuestsView entries={entries} groups={groups} families={families} busy={busy} run={run} />}
      {view === 'groups' && <GroupsView groups={groups} families={families} busy={busy} run={run} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// By event
// ---------------------------------------------------------------------------

function EventsView({ entries, groups, families, busy, run }: Props & { busy: boolean; run: Run }) {
  // Which entry is open: an entry id, or "new:<parentId|root>"
  const [editing, setEditing] = useState<string | null>(null)
  const sorted = useMemo(() => [...entries].sort(compareEntries), [entries])
  const events = sorted.filter((e) => !e.parentId)
  const groupNames = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups])
  const guestNames = useMemo(() => new Map(families.flatMap((f) => f.guests.map((g) => [g.id, g.name]))), [families])

  const save = (input: EntryInput) => run(() => saveItineraryEntry(input), () => setEditing(null))
  const remove = (e: EntryData) => {
    const steps = sorted.filter((c) => c.parentId === e.id).length
    if (!confirm(`Delete "${e.title}"${steps ? ` and its ${steps} steps` : ''}? This can't be undone.`)) return
    run(() => deleteItineraryEntry(e.id), () => setEditing(null))
  }
  const editor = (entry: EntryData | null, parentId: string | null, defaults?: Partial<EntryInput>) => (
    <EntryEditor
      entry={entry}
      parentId={parentId}
      defaults={defaults}
      families={families}
      groups={groups}
      busy={busy}
      onSave={save}
      onDelete={entry ? () => remove(entry) : undefined}
      onCancel={() => setEditing(null)}
    />
  )

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setEditing('new:root')}
          className="px-4 py-2 rounded-xl bg-black text-white text-sm hover:bg-sage cursor-pointer"
        >
          + Add event
        </button>
      </div>
      {editing === 'new:root' && editor(null, null, { dressCode: 'TBD' })}

      {events.map((event, i) => {
        const steps = sorted.filter((c) => c.parentId === event.id)
        const showDate = i === 0 || event.date !== events[i - 1].date
        return (
          <div key={event.id}>
            {showDate && event.date && (
              <h2 className="mt-6 mb-2 text-xs font-sans uppercase tracking-widest text-sage">{formatDate(event.date)}</h2>
            )}
            <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden">
              {editing === event.id ? (
                editor(event, null)
              ) : (
                <EntryRow entry={event} note={describeAudience(event, groupNames, guestNames)} onEdit={() => setEditing(event.id)} big />
              )}
              <div className="border-t border-zinc-100 divide-y divide-zinc-100">
                {steps.map((step) =>
                  editing === step.id ? (
                    <div key={step.id} className="p-2">
                      {editor(step, event.id)}
                    </div>
                  ) : (
                    <EntryRow
                      key={step.id}
                      entry={step}
                      note={describeAudience(step, groupNames, guestNames)}
                      onEdit={() => setEditing(step.id)}
                    />
                  ),
                )}
                {editing === `new:${event.id}` ? (
                  <div className="p-2">{editor(null, event.id, { audience: event.audience, rsvpEvent: event.rsvpEvent })}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(`new:${event.id}`)}
                    className="w-full text-left pl-14 pr-4 py-2 text-sm text-zinc-500 hover:text-black hover:bg-zinc-50 cursor-pointer"
                  >
                    + Add step
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {!events.length && <p className="text-sm text-zinc-500">No events yet.</p>}
    </div>
  )
}

function EntryRow({ entry, note, onEdit, big }: { entry: EntryData; note: string; onEdit: () => void; big?: boolean }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      className={`w-full text-left flex gap-4 hover:bg-zinc-50 cursor-pointer ${big ? 'p-4' : 'pl-14 pr-4 py-2.5'}`}
    >
      <span className={`shrink-0 font-mono text-zinc-500 ${big ? 'w-36 text-sm' : 'w-32 text-xs pt-0.5'}`}>
        {formatTimeRange(entry.startTime, entry.endTime)}
      </span>
      <span className="min-w-0">
        <span className={`block text-black ${big ? 'font-sans text-lg' : 'text-sm'}`}>{entry.title}</span>
        <span className="block text-xs text-zinc-500">{note}</span>
      </span>
    </button>
  )
}

// ---------------------------------------------------------------------------
// By guest
// ---------------------------------------------------------------------------

function GuestsView({ entries, groups, families, busy, run }: Props & { busy: boolean; run: Run }) {
  const [query, setQuery] = useState('')
  const [guestId, setGuestId] = useState<string | null>(null)
  const guests = useMemo(
    () =>
      families
        .flatMap((f) => f.guests.filter((g) => !g.declined).map((g) => ({ ...g, family: f })))
        .sort((a, b) => lastNameKey(a.name).localeCompare(lastNameKey(b.name))),
    [families],
  )
  const q = query.trim().toLowerCase()
  const matches = guests.filter((g) => !q || g.name.toLowerCase().includes(q) || g.family.name.toLowerCase().includes(q))
  const guest = guests.find((g) => g.id === guestId)

  const sorted = useMemo(() => [...entries].sort(compareEntries), [entries])
  const selectedEntries = sorted.filter((e) => e.audience === 'SELECTED')
  const titleOf = (e: EntryData) => {
    const parent = e.parentId ? entries.find((p) => p.id === e.parentId) : null
    return parent ? `${parent.title} › ${e.title}` : e.title
  }
  const dateOf = (e: EntryData) => (e.parentId ? entries.find((p) => p.id === e.parentId)?.date : e.date) || ''

  return (
    <div className="grid grid-cols-1 md:grid-cols-[18rem_1fr] gap-4">
      <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden self-start">
        <div className="p-2 border-b border-zinc-100">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guests…"
            className="w-full px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-sm outline-none focus:border-sage"
          />
        </div>
        <div className="max-h-[70vh] overflow-y-auto">
          {matches.map((g) => {
            const count = groups.filter((gr) => allMembers(gr).has(g.id)).length + selectedEntries.filter((e) => e.guestIds.includes(g.id)).length
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGuestId(g.id)}
                className={`w-full text-left px-3 py-2 text-sm flex justify-between gap-2 cursor-pointer ${
                  g.id === guestId ? 'bg-black text-white' : 'hover:bg-zinc-50'
                }`}
              >
                <span className="truncate">{g.name}</span>
                {count > 0 && <span className={`text-xs ${g.id === guestId ? 'text-white/70' : 'text-sage'}`}>{count}</span>}
              </button>
            )
          })}
        </div>
      </div>

      {!guest ? (
        <p className="text-sm text-zinc-500 p-4">Pick a guest to see and change what they&rsquo;re part of.</p>
      ) : (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-sans text-black">{guest.name}</h2>
              <p className="text-xs text-zinc-500">{guest.family.name}</p>
            </div>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={guest.family.persianTime}
                  disabled={busy}
                  onChange={(e) => run(() => setFamilyPersianTime(guest.family.id, e.target.checked))}
                  className="accent-sage w-4 h-4"
                />
                Persian Time <span className="text-xs text-zinc-400">(whole family)</span>
              </label>
              <Link href={`/itinerary?as=${guest.family.id}`} className="text-sm underline underline-offset-4 hover:text-sage">
                Preview their page
              </Link>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-4">
            <h3 className="text-xs font-sans uppercase tracking-wider text-zinc-500 mb-2">Groups</h3>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {groups.map((g) => {
                const auto = g.autoMemberIds.includes(guest.id)
                return (
                  <label key={g.id} className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auto || g.memberIds.includes(guest.id)}
                      disabled={busy || auto}
                      onChange={(e) => run(() => setGroupMember(g.id, guest.id, e.target.checked))}
                      className="accent-sage w-4 h-4"
                    />
                    {g.name}
                    {auto && <span className="text-xs text-zinc-400">(RSVP&rsquo;d yes)</span>}
                  </label>
                )
              })}
              {!groups.length && <span className="text-sm text-zinc-500">No groups yet.</span>}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-4">
            <h3 className="text-xs font-sans uppercase tracking-wider text-zinc-500 mb-1">Events for selected people</h3>
            <p className="text-xs text-zinc-400 mb-3">Events for everyone aren&rsquo;t listed. A grayed-out check means a group already includes them.</p>
            <div className="divide-y divide-zinc-100">
              {selectedEntries.map((e) => {
                const viaGroups = groups.filter((g) => e.groupIds.includes(g.id) && allMembers(g).has(guest.id))
                const direct = e.guestIds.includes(guest.id)
                return (
                  <label key={e.id} className="flex items-start gap-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={direct || viaGroups.length > 0}
                      disabled={busy || (!direct && viaGroups.length > 0)}
                      onChange={(ev) => run(() => setEntryGuest(e.id, guest.id, ev.target.checked))}
                      className="accent-sage w-4 h-4 mt-0.5"
                    />
                    <span className="text-xs font-mono text-zinc-500 w-28 shrink-0 pt-0.5">
                      {dateOf(e).slice(5)} {formatTimeRange(e.startTime, e.endTime).replace(/:00/g, '')}
                    </span>
                    <span className="text-sm text-black">
                      {titleOf(e)}
                      {viaGroups.length > 0 && <span className="text-xs text-zinc-400"> · via {viaGroups.map((g) => g.name).join(', ')}</span>}
                    </span>
                  </label>
                )
              })}
              {!selectedEntries.length && <p className="text-sm text-zinc-500">No events for selected people yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

function GroupsView({ groups, families, busy, run }: { groups: AdminGroup[]; families: AdminFamily[]; busy: boolean; run: Run }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const guestNames = useMemo(() => new Map(families.flatMap((f) => f.guests.map((g) => [g.id, g.name]))), [families])
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setOpenId('new')}
          className="px-4 py-2 rounded-xl bg-black text-white text-sm hover:bg-sage cursor-pointer"
        >
          + New group
        </button>
      </div>
      {openId === 'new' && (
        <GroupEditor group={null} families={families} busy={busy} run={run} onClose={() => setOpenId(null)} />
      )}
      {groups.map((g) =>
        openId === g.id ? (
          <GroupEditor key={g.id} group={g} families={families} busy={busy} run={run} onClose={() => setOpenId(null)} />
        ) : (
          <div
            key={g.id}
            className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm p-4 hover:border-zinc-400 flex items-start gap-3"
          >
            <button
              type="button"
              onClick={() => setOpenId(g.id)}
              className="flex-1 min-w-0 text-left cursor-pointer"
            >
              <span className="block font-sans text-black">
                {g.name} <span className="text-xs text-zinc-400">({allMembers(g).size})</span>
              </span>
              {g.rsvpEvent && (
                <span className="block text-xs text-sage">
                  Everyone who RSVP&rsquo;d yes to the {RSVP_EVENT_LABELS[g.rsvpEvent as RsvpEvent]?.toLowerCase()}
                  {g.memberIds.length > 0 && ', plus people added by hand'}
                </span>
              )}
              <span className="block mt-1 text-xs text-zinc-500 leading-relaxed">
                {[...allMembers(g)]
                  .map((id) => guestNames.get(id))
                  .filter((n): n is string => !!n)
                  .sort((a, b) => lastNameKey(a).localeCompare(lastNameKey(b)))
                  .join(', ') || 'Nobody yet'}
              </span>
            </button>
            {allMembers(g).size > 0 && (
              <Link
                href={`/admin?tab=messages&group=${encodeURIComponent(g.id)}`}
                className="shrink-0 rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-karla text-zinc-600 hover:border-sage hover:text-black transition-colors"
              >
                Text group
              </Link>
            )}
          </div>
        ),
      )}
    </div>
  )
}

function GroupEditor({
  group,
  families,
  busy,
  run,
  onClose,
}: {
  group: AdminGroup | null
  families: AdminFamily[]
  busy: boolean
  run: Run
  onClose: () => void
}) {
  const [name, setName] = useState(group?.name || '')
  const [members, setMembers] = useState(new Set(group?.memberIds || []))
  const [rsvpEvent, setRsvpEvent] = useState(group?.rsvpEvent || '')
  const guestNames = new Map(families.flatMap((f) => f.guests.map((g) => [g.id, g.name])))
  const autoNames = group && rsvpEvent === (group.rsvpEvent || '') ? group.autoMemberIds.map((id) => guestNames.get(id)).filter(Boolean) : null
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        run(() => saveItineraryGroup({ id: group?.id, name, rsvpEvent: rsvpEvent || null, memberIds: [...members] }), onClose)
      }}
      className="bg-white rounded-2xl border border-sage/40 shadow-sm p-4 space-y-3"
    >
      <input
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Group name, e.g. Rehearsal"
        className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm outline-none focus:border-sage"
      />
      <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-100 text-sm space-y-1.5">
        <label className="flex flex-wrap items-center gap-2">
          <span className="text-zinc-600">Automatically include everyone who RSVP&rsquo;d yes to</span>
          <select
            value={rsvpEvent}
            onChange={(e) => setRsvpEvent(e.target.value)}
            className="px-2 py-1 bg-white border border-zinc-200 rounded-lg outline-none focus:border-sage"
          >
            <option value="">— nothing —</option>
            {RSVP_EVENTS.map((r) => (
              <option key={r} value={r}>
                {RSVP_EVENT_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        {rsvpEvent && (
          <p className="text-xs text-zinc-500">
            {autoNames
              ? `${autoNames.length} people right now: ${autoNames.join(', ')}. This updates as RSVPs change.`
              : 'Save to see who this includes. It updates as RSVPs change.'}
          </p>
        )}
      </div>
      <span className="block text-[11px] font-sans uppercase tracking-wider text-zinc-500">
        {rsvpEvent ? 'Plus these people' : 'People'}
      </span>
      <PeoplePicker families={families} selected={members} onChange={setMembers} />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 bg-black text-white rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-sage disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onClose} className="px-4 py-2 bg-zinc-100 rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-zinc-200 cursor-pointer">
          Cancel
        </button>
        {group && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirm(`Delete the "${group.name}" group? Events that use it will no longer include its people.`)) {
                run(() => deleteItineraryGroup(group.id), onClose)
              }
            }}
            className="ml-auto px-4 py-2 text-red-600 rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-red-50 cursor-pointer"
          >
            Delete
          </button>
        )}
      </div>
    </form>
  )
}
