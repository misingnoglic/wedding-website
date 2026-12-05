'use client'

import { useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

// First-party analytics: every page view (with time on page and scroll depth), clicks and errors,
// sent to /api/t. The visitor id cookie is what lets a family's logged-out browsing join their timeline.

const VISITOR_COOKIE = 'wv_id'
const SESSION_KEY = 'wv_session'
const SESSION_IDLE_MS = 30 * 60 * 1000
const HEARTBEAT_MS = 120 * 1000
const FLUSH_DEBOUNCE_MS = 5000
const ENDPOINT = '/api/t'

type Payload = Record<string, unknown>

function randomId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().replace(/-/g, '')
  return Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2)
}

function readCookie(name: string) {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'))
  return match ? decodeURIComponent(match[1]) : null
}

function getVisitorId() {
  let id = readCookie(VISITOR_COOKIE)
  try {
    id = id || localStorage.getItem(VISITOR_COOKIE)
  } catch { }
  id = id || randomId()
  const secure = location.protocol === 'https:' ? '; secure' : ''
  document.cookie = `${VISITOR_COOKIE}=${id}; max-age=${60 * 60 * 24 * 730}; path=/; samesite=lax${secure}`
  try {
    localStorage.setItem(VISITOR_COOKIE, id)
  } catch { }
  return id
}

// One session per device, shared across tabs, ending after 30 idle minutes
let fallbackSession: string | null = null
function getSessionId() {
  const now = Date.now()
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as { id: string; at: number } | null
    const id = saved && now - saved.at < SESSION_IDLE_MS ? saved.id : randomId()
    localStorage.setItem(SESSION_KEY, JSON.stringify({ id, at: now }))
    return id
  } catch {
    return (fallbackSession ||= randomId())
  }
}

// Module-level state: there is one tracker per page ------------------------------------------

interface CurrentView {
  id: string
  url: string
  startedAt: number
  activeMs: number
  visibleSince: number | null
  maxScroll: number
  errors: number
}

const queue: Payload[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
let current: CurrentView | null = null
let lastUrl: string | null = null

function send(beacon: boolean) {
  if (queue.length === 0) return
  const events = queue.splice(0)
  const body = JSON.stringify({
    v: getVisitorId(),
    s: getSessionId(),
    t: Date.now(),
    m: {
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      lang: navigator.language,
      screen: `${screen.width}x${screen.height}@${window.devicePixelRatio || 1}`,
    },
    e: events,
  })
  try {
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))
    } else {
      fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => { })
    }
  } catch { }
}

function enqueue(event: Payload, immediate = false) {
  queue.push({ t: Date.now(), ...event })
  if (immediate) {
    send(false)
    return
  }
  flushTimer ??= setTimeout(() => {
    flushTimer = null
    send(false)
  }, FLUSH_DEBOUNCE_MS)
}

function measureScroll() {
  if (!current) return
  const doc = document.documentElement
  const height = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0)
  const pct = height <= window.innerHeight ? 100 : ((window.scrollY + window.innerHeight) / height) * 100
  current.maxScroll = Math.max(current.maxScroll, Math.min(100, Math.round(pct)))
}

function leaveEvent(): Payload | null {
  if (!current) return null
  const active = current.activeMs + (current.visibleSince ? Date.now() - current.visibleSince : 0)
  // The title is sent again here because on client navigations it updates after the view starts
  return { k: 'leave', id: current.id, active, scroll: current.maxScroll, title: document.title }
}

function startView(pathname: string, search: string) {
  const url = location.origin + pathname + (search ? `?${search}` : '')
  // React dev mode runs effects twice; don't count that as a second view
  if (current && current.url === url && Date.now() - current.startedAt < 1500) return

  const previous = leaveEvent()
  if (previous) queue.push({ t: Date.now(), ...previous })

  const id = randomId()
  current = { id, url, startedAt: Date.now(), activeMs: 0, visibleSince: document.visibilityState === 'visible' ? Date.now() : null, maxScroll: 0, errors: 0 }
  const referrer = lastUrl ?? (document.referrer || null)
  lastUrl = url
  enqueue(
    {
      k: 'view',
      id,
      path: pathname,
      search: search || null,
      title: document.title,
      ref: referrer,
      vp: `${window.innerWidth}x${window.innerHeight}`,
    },
    true
  )
}

function installListeners() {
  const onScroll = () => measureScroll()

  const onVisibility = () => {
    if (!current) return
    if (document.visibilityState === 'hidden') {
      const leave = leaveEvent()
      if (current.visibleSince) current.activeMs += Date.now() - current.visibleSince
      current.visibleSince = null
      if (leave) queue.push({ t: Date.now(), ...leave })
      send(true)
    } else {
      current.visibleSince = Date.now()
      getSessionId()
    }
  }

  const onPageHide = () => {
    const leave = leaveEvent()
    if (leave) queue.push({ t: Date.now(), ...leave })
    send(true)
  }

  const onClick = (e: MouseEvent) => {
    const target = e.target as Element | null
    const el = target?.closest?.('a, button, [data-track], summary, [role="button"], input[type="submit"], select, label')
    if (!el || !current) return
    const anchor = el.closest('a') as HTMLAnchorElement | null
    const text =
      el.getAttribute('data-track') ||
      el.getAttribute('aria-label') ||
      (el as HTMLElement).innerText ||
      (el as HTMLInputElement).value ||
      el.getAttribute('title') ||
      ''
    enqueue({
      k: 'click',
      pv: current.id,
      path: location.pathname,
      label: text.replace(/\s+/g, ' ').trim().slice(0, 120) || el.tagName.toLowerCase(),
      data: {
        tag: el.tagName.toLowerCase(),
        href: anchor?.href || undefined,
        external: anchor ? anchor.host !== location.host : undefined,
        download: anchor?.hasAttribute('download') || /\.pdf($|\?)/i.test(anchor?.href || '') || undefined,
      },
    })
  }

  const onError = (message: string, stack?: string) => {
    if (!current || current.errors >= 5) return
    current.errors++
    enqueue({ k: 'error', pv: current.id, path: location.pathname, label: message.slice(0, 300), data: { stack: stack?.slice(0, 2000) } })
  }
  const onWindowError = (e: ErrorEvent) => onError(e.message || 'Error', e.error?.stack)
  const onRejection = (e: PromiseRejectionEvent) =>
    onError(String((e.reason as Error)?.message || e.reason || 'Unhandled rejection'), (e.reason as Error)?.stack)

  // Keep time on page fresh even if the leave beacon never arrives (e.g. iOS killing the tab)
  const heartbeat = setInterval(() => {
    if (document.visibilityState !== 'visible') return
    const leave = leaveEvent()
    if (leave) enqueue(leave)
    getSessionId()
  }, HEARTBEAT_MS)

  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)
  document.addEventListener('click', onClick, { capture: true })
  window.addEventListener('error', onWindowError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    clearInterval(heartbeat)
    window.removeEventListener('scroll', onScroll)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('click', onClick, { capture: true })
    window.removeEventListener('error', onWindowError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}

export default function AnalyticsTracker() {
  const pathname = usePathname()
  const search = useSearchParams().toString()

  useEffect(() => installListeners(), [])

  // A new page view whenever the URL changes
  useEffect(() => {
    startView(pathname, search)
    // Measure once the new page has rendered
    const timer = setTimeout(measureScroll, 500)
    return () => clearTimeout(timer)
  }, [pathname, search])

  return null
}
