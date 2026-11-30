'use client'

import { useEffect, useRef, useState } from 'react'
import { AdminFamily } from './types'

interface Props {
  families: AdminFamily[]
  selected: Set<string>
  onChange: (next: Set<string>) => void
}

/**
 * Pick guests one by one, or a whole family at once (which just checks everyone in it).
 * People who declined everything are hidden unless they're already picked.
 */
export default function PeoplePicker({ families, selected, onChange }: Props) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = families
    .map((f) => ({ ...f, guests: f.guests.filter((g) => !g.declined || selected.has(g.id)) }))
    .filter((f) => f.guests.length)
    .filter((f) => !q || f.name.toLowerCase().includes(q) || f.guests.some((g) => g.name.toLowerCase().includes(q)))

  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    onChange(next)
  }

  return (
    <div className="border border-zinc-200 rounded-xl bg-white">
      <div className="p-2 border-b border-zinc-100 flex items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people or families…"
          className="flex-1 px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-sm outline-none focus:border-sage"
        />
        <span className="text-xs text-zinc-500 shrink-0">{selected.size} selected</span>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-zinc-100">
        {shown.map((f) => {
          const ids = f.guests.map((g) => g.id)
          const count = ids.filter((id) => selected.has(id)).length
          return (
            <div key={f.id} className="px-3 py-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <FamilyCheckbox
                  checked={count > 0 && count === ids.length}
                  indeterminate={count > 0 && count < ids.length}
                  onChange={(on) => toggle(ids, on)}
                />
                <span className="text-sm font-medium text-black">{f.name}</span>
                {count > 0 && <span className="text-xs text-sage">{count}/{ids.length}</span>}
              </label>
              {f.guests.length > 1 && (
                <div className="ml-6 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {f.guests.map((g) => (
                    <label key={g.id} className="flex items-center gap-1.5 text-sm text-zinc-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.has(g.id)}
                        onChange={(e) => toggle([g.id], e.target.checked)}
                        className="accent-sage w-3.5 h-3.5"
                      />
                      {g.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {!shown.length && <p className="px-3 py-4 text-sm text-zinc-500">No matches.</p>}
      </div>
    </div>
  )
}

function FamilyCheckbox({ checked, indeterminate, onChange }: { checked: boolean; indeterminate: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      // A partly selected family becomes fully selected
      onChange={() => onChange(!checked)}
      className="accent-sage w-4 h-4"
    />
  )
}
