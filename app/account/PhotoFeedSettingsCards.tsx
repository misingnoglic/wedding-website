'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useDetectedDevice, useInstallState } from '@/lib/installPromptStore'
import { subscribeToPush } from '@/lib/pushClient'

interface PreferencesData {
  preferences: {
    isAdmin: boolean
    notifyPushEnabled: boolean
    notifySmsEnabled: boolean
    notifyTags: boolean
    notifyComments: boolean
    notifyAnnouncements: boolean
    notifyAdminAlerts: boolean
    notifyGuestIds: string[]
    defaultOriginalQuality: boolean
  }
  devices: Array<{ id: string; deviceLabel: string; createdAt: string }>
  guests: Array<{ id: string; name: string; profileUrl: string | null }>
}

export default function PhotoFeedSettingsCards() {
  const { isStandalone } = useInstallState()
  const device = useDetectedDevice()
  const [data, setData] = useState<PreferencesData | null>(null)
  const [saving, setSaving] = useState(false)
  const [testMsg, setTestMsg] = useState<string | null>(null)
  const [uploadingGuestId, setUploadingGuestId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/account/preferences')
      .then((res) => (res.ok ? (res.json() as Promise<PreferencesData>) : null))
      .then((json) => {
        if (!cancelled && json) setData(json)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function updatePref(patch: Partial<PreferencesData['preferences']>) {
    if (!data) return
    setData({ ...data, preferences: { ...data.preferences, ...patch } })
    setSaving(true)
    try {
      await fetch('/api/account/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    } finally {
      setSaving(false)
    }
  }

  async function removeDevice(id: string) {
    if (!data) return
    setData({ ...data, devices: data.devices.filter((d) => d.id !== id) })
    await fetch('/api/account/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ removeDeviceId: id }),
    })
  }

  async function handleEnableDevicePush() {
    const sub = await subscribeToPush()
    if (sub) {
      const res = await fetch('/api/account/preferences')
      if (res.ok) setData((await res.json()) as PreferencesData)
    }
  }

  async function handleSendTest() {
    setTestMsg('Sending...')
    const res = await fetch('/api/account/preferences', { method: 'POST' })
    if (res.ok) {
      const { sent } = (await res.json()) as { sent: number }
      setTestMsg(
        sent > 0
          ? `Sent to ${sent} device${sent === 1 ? '' : 's'}!`
          : 'No subscribed devices yet — enable notifications on this device first.'
      )
    } else {
      setTestMsg('Could not send test notification.')
    }
  }

  async function handleProfilePicUpload(guestId: string, file: File) {
    setUploadingGuestId(guestId)
    try {
      const signRes = await fetch('/api/feed/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'image/jpeg',
          kind: 'profile',
        }),
      })
      if (!signRes.ok) return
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
      if (!putRes.ok) return

      const saveRes = await fetch('/api/feed/profile-picture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guestId, mediaId, r2OriginalKey: r2Key, filename: file.name }),
      })
      if (saveRes.ok && data) {
        const { previewUrl } = (await saveRes.json()) as { previewUrl: string | null }
        setData({
          ...data,
          guests: data.guests.map((g) => (g.id === guestId ? { ...g, profileUrl: previewUrl } : g)),
        })
      }
    } finally {
      setUploadingGuestId(null)
    }
  }

  if (!data) return null

  const prefs = data.preferences
  const needsIOSInstall = Boolean(device?.isIOS && !isStandalone)

  function toggleGuestNotify(guestId: string) {
    const allIds = data!.guests.map((g) => g.id)
    const current = prefs.notifyGuestIds.length === 0 ? allIds : prefs.notifyGuestIds
    const next = current.includes(guestId)
      ? current.filter((id) => id !== guestId)
      : [...current, guestId]
    updatePref({ notifyGuestIds: next })
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Notifications card */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl p-6 border border-zinc-200/80 shadow-sm space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-sans text-black">Notifications</h3>
          {saving && <span className="text-xs font-karla text-zinc-400">Saving...</span>}
        </div>

        {needsIOSInstall ? (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-karla text-amber-900 space-y-1.5">
            <p className="font-semibold">On iPhone, add to Home Screen first</p>
            <p>
              iOS only supports push alerts from the installed app.{' '}
              <Link href="/install" className="underline font-medium">
                See Install App steps →
              </Link>
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleEnableDevicePush}
              className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-karla hover:bg-zinc-800 cursor-pointer"
            >
              Enable on this device
            </button>
            <button
              type="button"
              onClick={handleSendTest}
              className="px-3.5 py-2 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-700 hover:border-sage cursor-pointer"
            >
              Send test notification
            </button>
          </div>
        )}
        {testMsg && <p className="text-xs font-karla text-sage">{testMsg}</p>}

        {/* Channels: Web Push and/or SMS */}
        <div className="space-y-2 pt-2 border-t border-zinc-100">
          <p className="text-xs font-sans uppercase tracking-wider text-zinc-500">Channels</p>
          <ToggleRow
            label="Web Push notifications"
            checked={prefs.notifyPushEnabled}
            onChange={(v) => updatePref({ notifyPushEnabled: v })}
          />
          <ToggleRow
            label="Text message (SMS) digests"
            checked={prefs.notifySmsEnabled}
            onChange={(v) => updatePref({ notifySmsEnabled: v })}
          />
        </div>

        {/* Topics */}
        <div className="space-y-2 pt-2 border-t border-zinc-100">
          <p className="text-xs font-sans uppercase tracking-wider text-zinc-500">What to notify about</p>
          <ToggleRow
            label="New photos of me"
            checked={prefs.notifyTags}
            onChange={(v) => updatePref({ notifyTags: v })}
          />
          <ToggleRow
            label="Comments and replies"
            checked={prefs.notifyComments}
            onChange={(v) => updatePref({ notifyComments: v })}
          />
          <ToggleRow
            label="Big moments from Arya & Christa"
            checked={prefs.notifyAnnouncements}
            onChange={(v) => updatePref({ notifyAnnouncements: v })}
          />
          {prefs.isAdmin && (
            <ToggleRow
              label="Admin RSVP & message alerts"
              checked={prefs.notifyAdminAlerts}
              onChange={(v) => updatePref({ notifyAdminAlerts: v })}
            />
          )}
        </div>

        {/* Whose photos count */}
        {data.guests.length > 1 && (
          <div className="space-y-2 pt-2 border-t border-zinc-100">
            <p className="text-xs font-sans uppercase tracking-wider text-zinc-500">Whose photos count</p>
            {data.guests.map((g) => {
              const checked =
                prefs.notifyGuestIds.length === 0 || prefs.notifyGuestIds.includes(g.id)
              return (
                <ToggleRow
                  key={g.id}
                  label={g.name}
                  checked={checked}
                  onChange={() => toggleGuestNotify(g.id)}
                />
              )
            })}
          </div>
        )}

        {/* Connected devices */}
        {data.devices.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-zinc-100">
            <p className="text-xs font-sans uppercase tracking-wider text-zinc-500">Devices</p>
            {data.devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between text-xs font-karla text-zinc-600">
                <span>{d.deviceLabel}</span>
                <button
                  type="button"
                  onClick={() => removeDevice(d.id)}
                  className="text-zinc-400 hover:text-red-600 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Photo Feed card */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl p-6 border border-zinc-200/80 shadow-sm space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-sans text-black">Photo Feed</h3>
          <Link href="/feed" className="text-xs font-karla text-sage hover:underline">
            Open Photo Feed →
          </Link>
        </div>

        <div className="space-y-3">
          <p className="text-xs font-sans uppercase tracking-wider text-zinc-500">
            Profile pictures (optional — also helps face matching)
          </p>
          {data.guests.map((g) => (
            <div key={g.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {g.profileUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={g.profileUrl}
                    alt={g.name}
                    className="w-9 h-9 rounded-full object-cover bg-zinc-100 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-sage/15 text-sage font-sans text-sm flex items-center justify-center shrink-0">
                    {g.name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span className="font-karla text-sm text-black truncate">{g.name}</span>
              </div>
              <label className="px-3 py-1 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-700 hover:border-sage cursor-pointer shrink-0">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingGuestId === g.id}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) handleProfilePicUpload(g.id, f)
                  }}
                  className="hidden"
                />
                {uploadingGuestId === g.id ? 'Uploading...' : g.profileUrl ? 'Change' : 'Add photo'}
              </label>
            </div>
          ))}
        </div>

        <div className="pt-2 border-t border-zinc-100">
          <ToggleRow
            label="Always upload photos at Original quality (slower on roaming data)"
            checked={prefs.defaultOriginalQuality}
            onChange={(v) => updatePref({ defaultOriginalQuality: v })}
          />
        </div>
      </div>
    </div>
  )
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm font-karla text-zinc-700 cursor-pointer">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-sage w-4 h-4 shrink-0"
      />
    </label>
  )
}
