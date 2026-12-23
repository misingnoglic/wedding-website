'use client'

import { useCallback, useEffect, useState } from 'react'
import FaceCropThumbBox from '@/app/components/FaceCropThumb'
import ProAlbumTab from './ProAlbumTab'

interface AdminFaceThumb {
  id: string
  mediaId: string
  mediaKind?: string
  boxX: number
  boxY: number
  boxW: number
  boxH: number
  qualityScore?: number
  qualityReason?: string | null
  photoUrl: string | null
}

interface AdminSeedFace {
  id: string
  mediaId: string
  boxX: number
  boxY: number
  boxW: number
  boxH: number
  photoUrl: string | null
  suggestedGuestId: string | null
  suggestedGuestName: string | null
}

interface AdminSeedPhoto {
  id: string
  filename: string
  faceStatus: string
  faceLastError: string | null
  photoUrl: string | null
  totalFaces: number
  taggedNames: string[]
  untaggedFaces: AdminSeedFace[]
  createdAt: string
}

interface AdminPhotosData {
  counts: { waiting: number; processing: number; done: number; failed: number }
  unnamedGroups: Array<{ id: string; faceCount: number; faces: AdminFaceThumb[] }>
  unsureFaces: AdminFaceThumb[]
  seedPhotos: AdminSeedPhoto[]
  taggedSeedCount: number
  settings: {
    groupingCutoff: number
    autoTagCutoff: number
    askBandTop: number
    confirmationsNeeded: number
    maxPeopleAskedPerUpload: number
  }
  posts: Array<{
    id: string
    postedByName: string
    caption: string | null
    event: string | null
    isProfessional: boolean
    pinnedAt: string | null
    hiddenAt: string | null
    createdAt: string
    mediaCount: number
    likeCount: number
    commentCount: number
    thumbUrl: string | null
  }>
  guests: Array<{ id: string; name: string }>
}

type AdminTab = 'who' | 'seed' | 'pro' | 'unsure' | 'settings' | 'posts'

export default function AdminPhotosClient({ canEdit = true }: { canEdit?: boolean }) {
  const [data, setData] = useState<AdminPhotosData | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<AdminTab>('who')
  const [busyMsg, setBusyMsg] = useState<string | null>(null)
  const [selectedGuestByGroup, setSelectedGuestByGroup] = useState<Record<string, string>>({})
  const [seedSearchByFace, setSeedSearchByFace] = useState<Record<string, string>>({})
  const [seedUploading, setSeedUploading] = useState(false)
  const [seedStatus, setSeedStatus] = useState<string | null>(null)
  const [settingsDraft, setSettingsDraft] = useState<AdminPhotosData['settings'] | null>(null)

  const refresh = useCallback(async () => {
    const res = await fetch('/api/admin/photos', { cache: 'no-store' })
    if (res.ok) {
      const json = (await res.json()) as AdminPhotosData
      setData(json)
      setSettingsDraft(json.settings)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/admin/photos', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<AdminPhotosData>) : null))
      .then((json) => {
        if (cancelled) return
        if (json) {
          setData(json)
          setSettingsDraft(json.settings)
        }
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Auto-poll every 5s while visible and any photo is processing or any seed photo is waiting/processing
  const hasActiveJobs = Boolean(
    data &&
    (data.counts.processing > 0 ||
      data.seedPhotos.some((s) => s.faceStatus === 'waiting' || s.faceStatus === 'processing'))
  )
  useEffect(() => {
    if (!hasActiveJobs) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [hasActiveJobs, refresh])

  async function handleSeedTagFace(mediaId: string, faceId: string, guestId: string) {
    if (!canEdit) {
      alert('Read-only admin access: tagging is disabled.')
      return
    }
    setBusyMsg('Tagging face...')
    try {
      const res = await fetch('/api/feed/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId, guestId, faceId }),
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null
        alert(err?.error || 'Could not tag face')
      } else {
        setSeedSearchByFace((prev) => {
          const next = { ...prev }
          delete next[faceId]
          return next
        })
      }
      await refresh()
    } finally {
      setBusyMsg(null)
    }
  }

  async function handleSeedDeclineFace(faceId: string, guestId: string) {
    setBusyMsg('Updating suggestion...')
    try {
      await fetch('/api/feed/faces/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ faceId, guestId }),
      })
      await refresh()
    } finally {
      setBusyMsg(null)
    }
  }

  async function runAction(payload: Record<string, unknown>, label: string) {
    if (!canEdit) {
      alert('Read-only admin access: photo admin actions are disabled.')
      return
    }
    setBusyMsg(label)
    try {
      const res = await fetch('/api/admin/photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null
        alert(err?.error || 'Action failed')
      }
      await refresh()
    } finally {
      setBusyMsg(null)
    }
  }

  async function handleSeedUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!canEdit) {
      e.target.value = ''
      alert('Read-only admin access: uploading seed photos is disabled.')
      return
    }
    const files = e.target.files ? Array.from(e.target.files) : []
    e.target.value = ''
    if (files.length === 0) return

    setSeedUploading(true)
    setSeedStatus(`Uploading 0 / ${files.length} seed photos...`)
    try {
      const uploaded: Array<{ mediaId: string; r2OriginalKey: string; filename: string }> = []
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const signRes = await fetch('/api/feed/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'image/jpeg',
            kind: 'seed',
          }),
        })
        if (!signRes.ok) continue
        const { mediaId, r2Key, uploadUrl } = (await signRes.json()) as {
          mediaId: string
          r2Key: string
          uploadUrl: string
        }
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'image/jpeg' },
          body: file,
        })
        if (putRes.ok) {
          uploaded.push({ mediaId, r2OriginalKey: r2Key, filename: file.name })
        }
        setSeedStatus(`Uploading ${i + 1} / ${files.length} seed photos...`)
      }

      if (uploaded.length > 0) {
        await fetch('/api/admin/photos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'seed_create', items: uploaded }),
        })
        setSeedStatus(
          `Uploaded ${uploaded.length} seed photo${uploaded.length === 1 ? '' : 's'} — detecting faces below…`
        )
        await refresh()
      }
    } finally {
      setSeedUploading(false)
    }
  }

  if (loading && !data) {
    return <p className="font-karla text-sm text-zinc-500">Loading photo admin...</p>
  }
  if (!data) {
    return <p className="font-karla text-sm text-red-600">Could not load admin photo data.</p>
  }

  return (
    <div className="space-y-6">
      {/* Processing status summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Waiting" value={data.counts.waiting} />
        <StatCard label="Processing" value={data.counts.processing} />
        <StatCard label="Done" value={data.counts.done} accent />
        <StatCard label="Failed" value={data.counts.failed} danger={data.counts.failed > 0} />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['who', `Who is this? (${data.unnamedGroups.length})`],
              ['seed', `Seed faces (${data.seedPhotos.length})`],
              ['pro', 'Pro Album'],
              ['unsure', `Unsure (${data.unsureFaces.length})`],
              ['posts', `Posts & Pinning (${data.posts.length})`],
              ['settings', 'Processing & Settings'],
            ] as Array<[AdminTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-karla cursor-pointer transition-colors ${tab === id ? 'bg-black text-white' : 'bg-white border border-zinc-200 text-zinc-700 hover:border-sage'
                }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          {data.counts.waiting > 0 && (
            <button
              type="button"
              onClick={() =>
                runAction({ action: 'process_waiting' }, 'Queuing waiting photos...')
              }
              className="text-xs font-karla px-2.5 py-1 rounded-full bg-sage/15 text-sage hover:bg-sage hover:text-white transition-colors cursor-pointer"
            >
              Process {data.counts.waiting} waiting
            </button>
          )}
          <button
            type="button"
            onClick={refresh}
            className="text-xs font-karla text-zinc-500 hover:text-black cursor-pointer"
          >
            {busyMsg || (hasActiveJobs ? '↻ Updating…' : '↻ Refresh')}
          </button>
        </div>
      </div>

      {/* Tab 1: Who is this? */}
      {tab === 'who' && (
        <div className="space-y-4">
          {data.unnamedGroups.length === 0 ? (
            <p className="font-karla text-sm text-zinc-500 py-8 text-center bg-white rounded-2xl border border-zinc-200">
              All face groups are named!
            </p>
          ) : (
            data.unnamedGroups.map((group) => (
              <div
                key={group.id}
                className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-sans text-sm text-black">
                    {group.faceCount} face{group.faceCount === 1 ? '' : 's'} in group
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedGuestByGroup[group.id] ?? ''}
                      onChange={(e) =>
                        setSelectedGuestByGroup((prev) => ({ ...prev, [group.id]: e.target.value }))
                      }
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 text-sm font-karla bg-white"
                    >
                      <option value="">Pick a guest...</option>
                      {data.guests.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedGuestByGroup[group.id]}
                      onClick={() =>
                        runAction(
                          {
                            action: 'name_group',
                            groupId: group.id,
                            guestId: selectedGuestByGroup[group.id],
                          },
                          'Naming group...'
                        )
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-sage text-white text-xs font-karla font-medium disabled:opacity-40 cursor-pointer"
                    >
                      Name &amp; Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          { action: 'mark_group_kind', groupId: group.id, kind: 'not_a_guest' },
                          'Marking not a guest...'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                    >
                      Not a guest
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          { action: 'mark_group_kind', groupId: group.id, kind: 'not_a_face' },
                          'Dismissing non-face...'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                    >
                      Not a face
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 overflow-x-auto pb-1">
                  {group.faces.map((f) => (
                    <div key={f.id} className="shrink-0 space-y-1 text-center">
                      <FaceCropThumb face={f} />
                      <button
                        type="button"
                        onClick={() => runAction({ action: 'split_face', faceId: f.id }, 'Splitting...')}
                        className="text-[11px] font-karla text-zinc-400 hover:text-black cursor-pointer"
                      >
                        Split out
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: Pro album. Stays mounted so switching tabs doesn't interrupt an import. */}
      <div className={tab === 'pro' ? '' : 'hidden'}>
        <ProAlbumTab canEdit={canEdit} onImported={refresh} />
      </div>

      {/* Tab 2: Seed faces */}
      {tab === 'seed' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <div>
              <h2 className="font-sans text-xl text-black">Seed guest faces ahead of time</h2>
              <p className="font-karla text-sm text-zinc-600 mt-1">
                Upload existing photos of guests (3–5 clear photos per person) and tag or confirm faces below. Seed photos never appear in the feed or Photos of me.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-black text-white text-sm font-karla cursor-pointer hover:bg-zinc-800">
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={seedUploading}
                onChange={handleSeedUpload}
                className="hidden"
              />
              {seedUploading ? 'Uploading...' : '+ Upload seed photos'}
            </label>
            {seedStatus && <p className="font-karla text-sm text-sage">{seedStatus}</p>}
          </div>

          {data.seedPhotos.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-6 text-center font-karla text-sm text-zinc-500">
              {data.taggedSeedCount > 0
                ? `All ${data.taggedSeedCount} seed photo${data.taggedSeedCount === 1 ? '' : 's'} are tagged!`
                : 'No seed photos uploaded yet.'}
            </div>
          ) : (
            <div className="space-y-4">
              {data.seedPhotos.map((seed) => {
                const isProcessing =
                  seed.faceStatus === 'waiting' || seed.faceStatus === 'processing'
                return (
                  <div
                    key={seed.id}
                    className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {seed.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={seed.photoUrl}
                            alt={seed.filename}
                            className="w-12 h-12 rounded-lg object-cover bg-zinc-100 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-zinc-100 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-karla text-sm font-medium text-black truncate">
                            {seed.filename}
                          </p>
                          <p className="font-karla text-xs text-zinc-500">
                            {isProcessing
                              ? 'Detecting faces…'
                              : seed.faceStatus === 'failed'
                                ? `Failed: ${seed.faceLastError ?? 'unknown error'}`
                                : seed.totalFaces === 0
                                  ? '0 faces detected — try a clearer photo or delete this one'
                                  : `${seed.untaggedFaces.length} face${seed.untaggedFaces.length === 1 ? '' : 's'} left to tag${seed.taggedNames.length > 0 ? ` · tagged: ${seed.taggedNames.join(', ')}` : ''}`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          runAction({ action: 'delete_seed', mediaId: seed.id }, 'Deleting seed photo...')
                        }
                        className="text-xs font-karla text-zinc-400 hover:text-red-600 shrink-0 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>

                    {seed.untaggedFaces.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                        {seed.untaggedFaces.map((face) => {
                          const query = (seedSearchByFace[face.id] ?? '').toLowerCase().trim()
                          const matches = query
                            ? data.guests
                              .filter((g) => g.name.toLowerCase().includes(query))
                              .slice(0, 5)
                            : []

                          return (
                            <div
                              key={face.id}
                              className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50 border border-zinc-200/70"
                            >
                              <FaceCropThumbBox
                                photoUrl={face.photoUrl}
                                boxX={face.boxX}
                                boxY={face.boxY}
                                boxW={face.boxW}
                                boxH={face.boxH}
                                className="w-16 h-16 rounded-xl"
                              />
                              <div className="flex-1 min-w-0 space-y-1.5">
                                {face.suggestedGuestId && face.suggestedGuestName ? (
                                  <>
                                    <p className="font-karla text-sm text-black">
                                      Is this <strong>{face.suggestedGuestName}</strong>?
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSeedTagFace(seed.id, face.id, face.suggestedGuestId!)
                                        }
                                        className="px-3 py-1 rounded-lg bg-sage text-white text-xs font-karla font-medium cursor-pointer"
                                      >
                                        Yes
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSeedDeclineFace(face.id, face.suggestedGuestId!)
                                        }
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
                                      value={seedSearchByFace[face.id] ?? ''}
                                      onChange={(e) =>
                                        setSeedSearchByFace((prev) => ({
                                          ...prev,
                                          [face.id]: e.target.value,
                                        }))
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
                                            onClick={() => handleSeedTagFace(seed.id, face.id, g.id)}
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
                                onClick={() =>
                                  runAction(
                                    { action: 'dismiss_face', faceId: face.id },
                                    'Ignoring face...'
                                  )
                                }
                                className="text-xs font-karla text-zinc-400 hover:text-black shrink-0 cursor-pointer"
                              >
                                Ignore
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}

              {data.taggedSeedCount > 0 && (
                <p className="text-xs font-karla text-zinc-400 text-center">
                  {data.taggedSeedCount} seed photo{data.taggedSeedCount === 1 ? '' : 's'} already fully tagged.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Unsure faces */}
      {tab === 'unsure' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
          {data.unsureFaces.length === 0 ? (
            <p className="col-span-full font-karla text-sm text-zinc-500 text-center py-8 bg-white rounded-2xl border border-zinc-200">
              No unsure faces waiting.
            </p>
          ) : (
            data.unsureFaces.map((f) => (
              <div key={f.id} className="bg-white rounded-xl border border-zinc-200 p-2 space-y-1.5 text-center">
                <FaceCropThumb face={f} />
                <p className="text-[11px] font-karla text-zinc-500">{f.qualityReason || 'unsure'}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 4: Posts & Pinning */}
      {tab === 'posts' && (
        <div className="space-y-2.5">
          {data.posts.map((p) => (
            <div
              key={p.id}
              className="bg-white rounded-xl border border-zinc-200 p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                {p.thumbUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.thumbUrl}
                    alt=""
                    className="w-12 h-12 rounded-lg object-cover shrink-0 bg-zinc-100"
                  />
                )}
                <div className="min-w-0">
                  <p className="font-karla text-sm font-semibold text-black truncate">
                    {p.postedByName} · {p.mediaCount} item{p.mediaCount === 1 ? '' : 's'}
                    {p.pinnedAt && (
                      <span className="ml-2 text-xs text-sage font-normal">Pinned</span>
                    )}
                    {p.hiddenAt && (
                      <span className="ml-2 text-xs text-red-600 font-normal">Hidden</span>
                    )}
                  </p>
                  <p className="font-karla text-xs text-zinc-500 truncate">
                    {p.caption || '(no caption)'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => runAction({ action: 'toggle_pin', postId: p.id }, 'Updating pin...')}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-karla hover:border-sage cursor-pointer"
                >
                  {p.pinnedAt ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runAction({ action: 'toggle_hide_post', postId: p.id }, 'Updating visibility...')
                  }
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-600 hover:text-red-600 cursor-pointer"
                >
                  {p.hiddenAt ? 'Unhide' : 'Hide'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 5: Processing & Settings */}
      {tab === 'settings' && settingsDraft && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NumberField
              label="Grouping cutoff (default 0.54)"
              step={0.01}
              value={settingsDraft.groupingCutoff}
              onChange={(v) => setSettingsDraft({ ...settingsDraft, groupingCutoff: v })}
            />
            <NumberField
              label="Auto-tag cutoff (default 0.52)"
              step={0.01}
              value={settingsDraft.autoTagCutoff}
              onChange={(v) => setSettingsDraft({ ...settingsDraft, autoTagCutoff: v })}
            />
            <NumberField
              label="Ask band top (default 0.58)"
              step={0.01}
              value={settingsDraft.askBandTop}
              onChange={(v) => setSettingsDraft({ ...settingsDraft, askBandTop: v })}
            />
            <NumberField
              label="Confirmations before auto-tag (default 3)"
              step={1}
              value={settingsDraft.confirmationsNeeded}
              onChange={(v) => setSettingsDraft({ ...settingsDraft, confirmationsNeeded: v })}
            />
            <NumberField
              label="Max people asked per upload (default 5)"
              step={1}
              value={settingsDraft.maxPeopleAskedPerUpload}
              onChange={(v) => setSettingsDraft({ ...settingsDraft, maxPeopleAskedPerUpload: v })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() =>
                runAction({ action: 'update_settings', ...settingsDraft }, 'Saving settings...')
              }
              className="px-5 py-2.5 rounded-lg bg-black text-white text-sm font-karla cursor-pointer hover:bg-zinc-800"
            >
              Save settings
            </button>
            <button
              type="button"
              onClick={() => runAction({ action: 'regroup_all' }, 'Regrouping faces...')}
              className="px-4 py-2.5 rounded-lg border border-zinc-200 text-sm font-karla hover:border-sage cursor-pointer"
            >
              Regroup all faces now
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Re-queue every photo through the face pipeline?')) {
                  runAction({ action: 'reprocess_all' }, 'Re-queuing all photos...')
                }
              }}
              className="px-4 py-2.5 rounded-lg border border-amber-200 text-amber-800 bg-amber-50 text-sm font-karla hover:bg-amber-100 cursor-pointer"
            >
              Reprocess all photos
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function StatCard({
  label,
  value,
  accent,
  danger,
}: {
  label: string
  value: number
  accent?: boolean
  danger?: boolean
}) {
  return (
    <div className="bg-white rounded-xl border border-zinc-200 p-4">
      <p className="text-xs font-karla uppercase tracking-wider text-zinc-500">{label}</p>
      <p
        className={`text-2xl font-sans mt-1 ${danger ? 'text-red-600' : accent ? 'text-sage' : 'text-black'
          }`}
      >
        {value}
      </p>
    </div>
  )
}

function FaceCropThumb({ face }: { face: AdminFaceThumb }) {
  return (
    <FaceCropThumbBox
      photoUrl={face.photoUrl}
      boxX={face.boxX}
      boxY={face.boxY}
      boxW={face.boxW}
      boxH={face.boxH}
      className="w-20 h-20 rounded-xl mx-auto"
    />
  )
}

function NumberField({
  label,
  value,
  step,
  onChange,
}: {
  label: string
  value: number
  step: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string>(String(value))
  const [focused, setFocused] = useState(false)

  return (
    <label className="block space-y-1">
      <span className="text-xs font-karla text-zinc-600">{label}</span>
      <input
        type="number"
        step={step}
        value={focused ? draft : String(value)}
        onFocus={() => {
          setDraft(String(value))
          setFocused(true)
        }}
        onBlur={() => {
          setFocused(false)
          const parsed = Number(draft)
          if (draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
            onChange(step >= 1 ? Math.round(parsed) : parsed)
          }
        }}
        onChange={(e) => {
          const raw = e.target.value
          setDraft(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
            onChange(step >= 1 ? Math.round(parsed) : parsed)
          }
        }}
        className="w-full px-3 py-2 rounded-lg border border-zinc-200 font-karla text-sm text-black"
      />
    </label>
  )
}
