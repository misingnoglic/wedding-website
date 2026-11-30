// Pure helpers for first-party analytics (no database access, so they can be unit tested)

export const VISITOR_COOKIE = 'wv_id'
export const IMPERSONATION_COOKIE = 'wv_imp'
export const SESSION_IDLE_MS = 30 * 60 * 1000
export const DISPLAY_TIME_ZONE = 'America/Los_Angeles'

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && ID_PATTERN.test(id)
}

const BOT_PATTERN =
  /bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|embedly|preview|headlesschrome|lighthouse|pingdom|uptime|curl\/|wget|python-requests|node-fetch|axios/i

export function isBot(userAgent: string | null | undefined) {
  return !userAgent || BOT_PATTERN.test(userAgent)
}

export interface DeviceInfo {
  deviceType: 'mobile' | 'tablet' | 'desktop'
  os: string
  browser: string
}

export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
  const s = ua || ''

  let os = 'Other'
  if (/iPad/.test(s)) os = 'iPadOS'
  else if (/iPhone|iPod/.test(s)) os = 'iOS'
  else if (/Android/.test(s)) os = 'Android'
  else if (/CrOS/.test(s)) os = 'ChromeOS'
  else if (/Mac OS X|Macintosh/.test(s)) os = 'Mac'
  else if (/Windows/.test(s)) os = 'Windows'
  else if (/Linux/.test(s)) os = 'Linux'

  let browser = 'Other'
  if (/Instagram/.test(s)) browser = 'Instagram'
  else if (/FBAN|FBAV/.test(s)) browser = 'Facebook'
  else if (/WhatsApp/.test(s)) browser = 'WhatsApp'
  else if (/GSA\//.test(s)) browser = 'Google App'
  else if (/SamsungBrowser/.test(s)) browser = 'Samsung Internet'
  else if (/Edg(A|iOS)?\//.test(s)) browser = 'Edge'
  else if (/OPR\/|Opera/.test(s)) browser = 'Opera'
  else if (/Firefox|FxiOS/.test(s)) browser = 'Firefox'
  else if (/CriOS|Chrome\//.test(s)) browser = 'Chrome'
  else if (/Safari\//.test(s)) browser = 'Safari'

  let deviceType: DeviceInfo['deviceType'] = 'desktop'
  if (/iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s))) deviceType = 'tablet'
  else if (/Mobi|iPhone|iPod|Android/.test(s)) deviceType = 'mobile'

  return { deviceType, os, browser }
}

export function describeDevice(v: { os?: string | null; browser?: string | null; deviceType?: string | null }) {
  const os = v.os === 'iOS' ? 'iPhone' : v.os === 'iPadOS' ? 'iPad' : v.os || 'Unknown device'
  return v.browser && v.browser !== 'Other' ? `${os} · ${v.browser}` : os
}

export function describeLocation(v: { city?: string | null; region?: string | null; country?: string | null }) {
  return [v.city, v.region, v.country].filter(Boolean).join(', ')
}

function levenshtein(a: string, b: string) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

// The invitation code a failed attempt was most likely aiming for (case and spaces ignored)
export function closestCode<T extends { password: string }>(attempt: string, families: T[]) {
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, '')
  const a = norm(attempt)
  let best: { family: T; distance: number } | null = null
  for (const family of families) {
    const distance = levenshtein(a, norm(family.password))
    if (!best || distance < best.distance) best = { family, distance }
  }
  // Only call it a near miss when most of the code is right
  if (!best || best.distance > Math.max(2, Math.floor(norm(best.family.password).length / 3))) return null
  return best
}

export function truncate(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

export function clampInt(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(max, Math.max(min, Math.round(value)))
}

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

export interface TimelinePageView {
  id: string
  visitorId: string
  sessionId: string
  familyId: string | null
  isAdmin: boolean
  path: string
  search: string | null
  title: string | null
  referrer: string | null
  startedAt: Date
  endedAt: Date | null
  activeMs: number | null
  maxScrollPct: number | null
}

export interface TimelineEvent {
  id: string
  visitorId: string | null
  sessionId: string | null
  pageViewId: string | null
  familyId: string | null
  isAdmin: boolean
  type: string
  path: string | null
  label: string | null
  data: string | null
  createdAt: Date
}

export interface TimelineAudit {
  id: string
  eventType: string
  actorType: string
  actorName: string
  description: string
  createdAt: Date
}

export type TimelineItem =
  | { kind: 'view'; at: Date; view: TimelinePageView; clicks: TimelineEvent[] }
  | { kind: 'event'; at: Date; event: TimelineEvent }
  | { kind: 'audit'; at: Date; audit: TimelineAudit }

export interface TimelineSession {
  key: string
  visitorId: string | null
  start: Date
  end: Date
  items: TimelineItem[]
}

// Groups page views, events and audit entries into sessions, newest session first, items oldest first
export function buildTimeline(
  views: TimelinePageView[],
  events: TimelineEvent[],
  audits: TimelineAudit[] = []
): TimelineSession[] {
  const viewIds = new Set(views.map((v) => v.id))
  const clicksByView = new Map<string, TimelineEvent[]>()
  const loose: TimelineEvent[] = []
  for (const e of events) {
    if (e.type === 'click' && e.pageViewId && viewIds.has(e.pageViewId)) {
      const list = clicksByView.get(e.pageViewId) ?? []
      list.push(e)
      clicksByView.set(e.pageViewId, list)
    } else {
      loose.push(e)
    }
  }

  const sessions = new Map<string, TimelineSession>()
  const touch = (key: string, visitorId: string | null, item: TimelineItem, end: Date) => {
    let s = sessions.get(key)
    if (!s) {
      s = { key, visitorId, start: item.at, end, items: [] }
      sessions.set(key, s)
    }
    s.items.push(item)
    if (item.at < s.start) s.start = item.at
    if (end > s.end) s.end = end
  }

  for (const view of views) {
    const clicks = (clicksByView.get(view.id) ?? []).sort((a, b) => +a.createdAt - +b.createdAt)
    const lastClick = clicks.at(-1)?.createdAt
    const end = [view.endedAt, lastClick, view.startedAt].filter(Boolean).sort((a, b) => +b! - +a!)[0]!
    touch(view.sessionId, view.visitorId, { kind: 'view', at: view.startedAt, view, clicks }, end)
  }

  // Events without a session (server-side ones like logins) join the visitor's nearest session, if close
  const sessionList = () => [...sessions.values()]
  for (const event of loose) {
    let key = event.sessionId && sessions.has(event.sessionId) ? event.sessionId : null
    if (!key && event.visitorId) {
      const near = sessionList().find(
        (s) =>
          s.visitorId === event.visitorId &&
          +event.createdAt >= +s.start - SESSION_IDLE_MS &&
          +event.createdAt <= +s.end + SESSION_IDLE_MS
      )
      key = near?.key ?? null
    }
    touch(key ?? `event:${event.id}`, event.visitorId, { kind: 'event', at: event.createdAt, event }, event.createdAt)
  }

  // Audit entries (RSVP changes, texts...) join any session they fall inside, else stand alone
  const loginTimes = loose.filter((e) => e.type === 'login').map((e) => +e.createdAt)
  for (const audit of audits) {
    // Older logins/visits only exist in the audit log; newer ones are already covered by tracking
    if (audit.eventType === 'GUEST_LOGIN' && loginTimes.some((t) => Math.abs(t - +audit.createdAt) < 10_000)) continue
    const near = sessionList().find(
      (s) => +audit.createdAt >= +s.start - 60_000 && +audit.createdAt <= +s.end + 5 * 60_000
    )
    if (audit.eventType === 'WEBSITE_VISIT' && near?.items.some((i) => i.kind === 'view')) continue
    touch(near?.key ?? `audit:${audit.id}`, near?.visitorId ?? null, { kind: 'audit', at: audit.createdAt, audit }, audit.createdAt)
  }

  const order = { event: 0, view: 1, audit: 2 }
  return [...sessions.values()]
    .map((s) => ({
      ...s,
      items: s.items.sort((a, b) => +a.at - +b.at || order[a.kind] - order[b.kind]),
    }))
    .sort((a, b) => +b.start - +a.start)
}

export function formatDuration(ms: number | null | undefined) {
  if (ms == null) return '–'
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
