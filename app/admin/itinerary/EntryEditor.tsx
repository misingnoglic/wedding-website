'use client'

import { useMemo, useState } from 'react'
import { EntryInput } from '@/app/actions/itinerary'
import {
  Audience,
  AUDIENCE_LABELS,
  AUDIENCES,
  EntryData,
  formatTime,
  isValidTime,
  RSVP_EVENT_LABELS,
  RSVP_EVENTS,
  selectedGuestIds,
  shiftTime,
} from '@/lib/itinerary'
import PeoplePicker from './PeoplePicker'
import { AdminFamily, AdminGroup, allMembers } from './types'

interface Props {
  entry: EntryData | null // null = new
  parentId: string | null
  defaults?: Partial<EntryInput>
  families: AdminFamily[]
  groups: AdminGroup[]
  busy: boolean
  onSave: (input: EntryInput) => void
  onDelete?: () => void
  onCancel: () => void
}

const input =
  'w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm outline-none focus:border-sage focus:ring-1 focus:ring-sage'
const label = 'block text-[11px] font-sans uppercase tracking-wider text-zinc-500 mb-1'

export default function EntryEditor({ entry, parentId, defaults, families, groups, busy, onSave, onDelete, onCancel }: Props) {
  const isStep = !!(entry?.parentId ?? parentId)
  const [form, setForm] = useState<EntryInput>(() => ({
    id: entry?.id,
    parentId: entry?.parentId ?? parentId,
    date: entry?.date ?? null,
    startTime: entry?.startTime ?? '',
    endTime: entry?.endTime ?? null,
    title: entry?.title ?? '',
    description: entry?.description ?? null,
    location: entry?.location ?? null,
    locationUrl: entry?.locationUrl ?? null,
    dressCode: entry?.dressCode ?? null,
    audience: entry?.audience ?? 'GUESTS',
    rsvpEvent: entry?.rsvpEvent ?? null,
    persianTimeMinutes: entry?.persianTimeMinutes ?? 0,
    sortOrder: entry?.sortOrder ?? 0,
    groupIds: entry?.groupIds ?? [],
    guestIds: entry?.guestIds ?? [],
    ...(entry ? {} : defaults),
  }))
  const set = <K extends keyof EntryInput>(key: K, value: EntryInput[K]) => setForm((f) => ({ ...f, [key]: value }))

  const guestNames = useMemo(() => new Map(families.flatMap((f) => f.guests.map((g) => [g.id, g.name]))), [families])
  const everyone = useMemo(() => {
    if (form.audience !== 'SELECTED') return []
    const members = new Map(groups.map((g) => [g.id, allMembers(g)]))
    const ids = selectedGuestIds(form, members)
    return [...ids].map((id) => guestNames.get(id) || 'Deleted guest').sort()
  }, [form, groups, guestNames])

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSave(form)
      }}
      className="space-y-4 font-karla bg-white p-4 md:p-5 rounded-2xl border border-sage/40 shadow-sm"
    >
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-4">
          <span className={label}>Title</span>
          <input required value={form.title} onChange={(e) => set('title', e.target.value)} className={input} />
        </div>
        {!isStep && (
          <div>
            <span className={label}>Date</span>
            <input type="date" required value={form.date || ''} onChange={(e) => set('date', e.target.value)} className={input} />
          </div>
        )}
        <div>
          <span className={label}>Start</span>
          <input type="time" required value={form.startTime} onChange={(e) => set('startTime', e.target.value)} className={input} />
        </div>
        <div>
          <span className={label}>End (optional)</span>
          <input type="time" value={form.endTime || ''} onChange={(e) => set('endTime', e.target.value || null)} className={input} />
        </div>
        <div>
          <span className={label}>Persian Time (min earlier)</span>
          <input
            type="number"
            min={0}
            max={240}
            step={5}
            value={form.persianTimeMinutes}
            onChange={(e) => set('persianTimeMinutes', Number(e.target.value))}
            className={input}
          />
          {form.persianTimeMinutes > 0 && isValidTime(form.startTime) && (
            <span className="text-xs text-amber-700">Shown as {formatTime(shiftTime(form.startTime, -form.persianTimeMinutes))}</span>
          )}
        </div>
      </div>

      <div>
        <span className={label}>Description (&ldquo;- &rdquo; bullet · &ldquo;# &rdquo; small heading · &ldquo;| &rdquo; large text to read aloud · [text](https://…) link)</span>
        <textarea
          rows={3}
          value={form.description || ''}
          onChange={(e) => set('description', e.target.value)}
          className={input}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <span className={label}>Location</span>
          <input value={form.location || ''} onChange={(e) => set('location', e.target.value)} className={input} />
        </div>
        <div>
          <span className={label}>Map / website link</span>
          <input value={form.locationUrl || ''} onChange={(e) => set('locationUrl', e.target.value)} placeholder="https://" className={input} />
        </div>
        {!isStep && (
          <div>
            <span className={label}>Dress code (first line is its name)</span>
            <textarea rows={2} value={form.dressCode || ''} onChange={(e) => set('dressCode', e.target.value)} className={input} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <span className={label}>Who sees it</span>
          <select value={form.audience} onChange={(e) => set('audience', e.target.value as Audience)} className={input}>
            {AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABELS[a]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={label}>Hide if they declined</span>
          <select value={form.rsvpEvent || ''} onChange={(e) => set('rsvpEvent', e.target.value || null)} className={input}>
            <option value="">—</option>
            {RSVP_EVENTS.map((r) => (
              <option key={r} value={r}>
                {RSVP_EVENT_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={label}>Order (same start time)</span>
          <input type="number" value={form.sortOrder} onChange={(e) => set('sortOrder', Number(e.target.value))} className={input} />
        </div>
      </div>

      {form.audience === 'SELECTED' && (
        <div className="space-y-3 p-3 rounded-xl bg-zinc-50 border border-zinc-100">
          <div>
            <span className={label}>Groups</span>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-1.5 text-sm text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.groupIds.includes(g.id)}
                    onChange={(e) =>
                      set('groupIds', e.target.checked ? [...form.groupIds, g.id] : form.groupIds.filter((id) => id !== g.id))
                    }
                    className="accent-sage w-3.5 h-3.5"
                  />
                  {g.name} <span className="text-zinc-400 text-xs">({allMembers(g).size})</span>
                </label>
              ))}
              {!groups.length && <span className="text-sm text-zinc-500">No groups yet.</span>}
            </div>
          </div>
          <div>
            <span className={label}>People and families</span>
            <PeoplePicker families={families} selected={new Set(form.guestIds)} onChange={(ids) => set('guestIds', [...ids])} />
          </div>
          <p className="text-sm text-zinc-600">
            <span className="font-medium text-black">Sees it ({everyone.length}):</span>{' '}
            {everyone.length ? everyone.join(', ') : 'nobody yet'}
          </p>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 bg-black text-white rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-sage transition-colors disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2 bg-zinc-100 rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-zinc-200 cursor-pointer">
          Cancel
        </button>
        {onDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            className="ml-auto px-4 py-2 text-red-600 rounded-lg text-xs font-sans uppercase tracking-wider hover:bg-red-50 cursor-pointer"
          >
            Delete
          </button>
        )}
      </div>
    </form>
  )
}
