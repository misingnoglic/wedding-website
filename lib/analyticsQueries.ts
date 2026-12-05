import { db } from '@/lib/db'
import { buildTimeline, describeDevice, describeLocation } from '@/lib/analytics'

export type AnalyticsRange = '24h' | '7d' | '30d' | 'all'

export function parseRange(value: string | undefined): AnalyticsRange {
  return value === '24h' || value === '30d' || value === 'all' ? value : '7d'
}

function rangeStart(range: AnalyticsRange) {
  const hours = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, all: 24 * 365 * 10 }[range]
  return new Date(Date.now() - hours * 60 * 60 * 1000)
}

const visitorSelect = {
  id: true,
  firstSeenAt: true,
  lastSeenAt: true,
  isAdmin: true,
  deviceType: true,
  os: true,
  browser: true,
  city: true,
  region: true,
  country: true,
  timezone: true,
  screen: true,
  userAgent: true,
  ip: true,
} as const

export interface VisitorSummary {
  id: string
  device: string
  location: string
  isAdmin: boolean
  families: { id: string; name: string; via: string }[]
}

function summarizeVisitor(
  v: { id: string; isAdmin: boolean; os: string | null; browser: string | null; deviceType: string | null; city: string | null; region: string | null; country: string | null },
  families: { id: string; name: string; via: string }[]
): VisitorSummary {
  return { id: v.id, device: describeDevice(v), location: describeLocation(v), isAdmin: v.isAdmin, families }
}

async function familyLinksFor(visitorIds: string[]) {
  const links = await db.visitorFamily.findMany({
    where: { visitorId: { in: visitorIds } },
    include: { family: { select: { id: true, name: true } } },
    orderBy: { firstLinkedAt: 'asc' },
  })
  const byVisitor = new Map<string, { id: string; name: string; via: string }[]>()
  for (const l of links) {
    const list = byVisitor.get(l.visitorId) ?? []
    list.push({ id: l.family.id, name: l.family.name, via: l.via })
    byVisitor.set(l.visitorId, list)
  }
  return byVisitor
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function getAnalyticsOverview(range: AnalyticsRange, includeAdmins: boolean) {
  const since = rangeStart(range)
  const adminFilter = includeAdmins ? {} : { isAdmin: false }

  const [views, events, familyRows] = await Promise.all([
    db.pageView.findMany({
      where: { startedAt: { gte: since }, ...adminFilter },
      include: { visitor: { select: visitorSelect } },
      orderBy: { startedAt: 'asc' },
      take: 20000,
    }),
    db.analyticsEvent.findMany({
      where: { createdAt: { gte: since }, ...adminFilter },
      include: { visitor: { select: visitorSelect } },
      orderBy: { createdAt: 'desc' },
      take: 20000,
    }),
    db.family.findMany({ select: { id: true, name: true, hasLoggedIn: true } }),
  ])

  const familyName = new Map(familyRows.map((f) => [f.id, f.name]))
  const visitorIds = [...new Set([...views.map((v) => v.visitorId), ...events.flatMap((e) => (e.visitorId ? [e.visitorId] : []))])]
  const links = await familyLinksFor(visitorIds)

  // A logged-out view still belongs to a family when its device has only ever logged in as that family
  const familyOf = (visitorId: string, familyId: string | null) => {
    if (familyId) return { id: familyId, inferred: false }
    const linked = links.get(visitorId) ?? []
    return linked.length === 1 ? { id: linked[0].id, inferred: true } : null
  }

  const visitors = new Map<string, VisitorSummary>()
  for (const v of [...views.map((x) => x.visitor), ...events.flatMap((e) => (e.visitor ? [e.visitor] : []))]) {
    if (!visitors.has(v.id)) visitors.set(v.id, summarizeVisitor(v, links.get(v.id) ?? []))
  }

  // Sessions --------------------------------------------------------------
  interface SessionRow {
    id: string
    visitorId: string
    start: Date
    end: Date
    activeMs: number
    paths: string[]
    families: Set<string>
    inferredFamilies: Set<string>
    clicks: number
    loggedIn: boolean
  }
  const sessions = new Map<string, SessionRow>()
  for (const v of views) {
    let s = sessions.get(v.sessionId)
    if (!s) {
      s = { id: v.sessionId, visitorId: v.visitorId, start: v.startedAt, end: v.startedAt, activeMs: 0, paths: [], families: new Set(), inferredFamilies: new Set(), clicks: 0, loggedIn: false }
      sessions.set(v.sessionId, s)
    }
    s.paths.push(v.path)
    s.activeMs += v.activeMs ?? 0
    const end = v.endedAt ?? v.startedAt
    if (end > s.end) s.end = end
    const fam = familyOf(v.visitorId, v.familyId)
    if (fam) (fam.inferred ? s.inferredFamilies : s.families).add(fam.id)
    if (v.familyId) s.loggedIn = true
  }
  for (const e of events) {
    if (e.type === 'click' && e.sessionId && sessions.has(e.sessionId)) sessions.get(e.sessionId)!.clicks++
  }
  const sessionRows = [...sessions.values()]
    .sort((a, b) => +b.start - +a.start)
    .slice(0, 100)
    .map((s) => ({
      ...s,
      visitor: visitors.get(s.visitorId)!,
      familyNames: [...s.families].map((id) => familyName.get(id) ?? 'Deleted family'),
      inferredFamilyNames: [...s.inferredFamilies].filter((id) => !s.families.has(id)).map((id) => familyName.get(id) ?? 'Deleted family'),
      familyIds: [...new Set([...s.families, ...s.inferredFamilies])],
    }))

  // Live now: anything in the last 5 minutes
  const fiveMinAgo = Date.now() - 5 * 60 * 1000
  const live = [...sessions.values()].filter((s) => +s.end >= fiveMinAgo || views.some((v) => v.sessionId === s.id && +v.startedAt >= fiveMinAgo))

  // Families --------------------------------------------------------------
  interface FamilyRow {
    id: string
    name: string
    views: number
    activeMs: number
    sessions: Set<string>
    devices: Set<string>
    lastSeen: Date
    paths: Map<string, number>
    logins: number
    failedLogins: number
  }
  const families = new Map<string, FamilyRow>()
  const famRow = (id: string) => {
    let f = families.get(id)
    if (!f) {
      f = { id, name: familyName.get(id) ?? 'Deleted family', views: 0, activeMs: 0, sessions: new Set(), devices: new Set(), lastSeen: new Date(0), paths: new Map(), logins: 0, failedLogins: 0 }
      families.set(id, f)
    }
    return f
  }
  for (const v of views) {
    const fam = familyOf(v.visitorId, v.familyId)
    if (!fam) continue
    const f = famRow(fam.id)
    f.views++
    f.activeMs += v.activeMs ?? 0
    f.sessions.add(v.sessionId)
    f.devices.add(v.visitorId)
    f.paths.set(v.path, (f.paths.get(v.path) ?? 0) + 1)
    const end = v.endedAt ?? v.startedAt
    if (end > f.lastSeen) f.lastSeen = end
  }
  for (const e of events) {
    if (!e.familyId) continue
    if (e.type === 'login') famRow(e.familyId).logins++
    if (e.type === 'login_failed') famRow(e.familyId).failedLogins++
  }
  const familyRowsOut = [...families.values()]
    .sort((a, b) => +b.lastSeen - +a.lastSeen)
    .map((f) => ({
      ...f,
      sessions: f.sessions.size,
      devices: f.devices.size,
      topPaths: [...f.paths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
    }))

  // Pages -----------------------------------------------------------------
  const pages = new Map<string, { path: string; views: number; visitors: Set<string>; families: Set<string>; activeMs: number; timed: number; scroll: number; scrolled: number }>()
  for (const v of views) {
    let p = pages.get(v.path)
    if (!p) {
      p = { path: v.path, views: 0, visitors: new Set(), families: new Set(), activeMs: 0, timed: 0, scroll: 0, scrolled: 0 }
      pages.set(v.path, p)
    }
    p.views++
    p.visitors.add(v.visitorId)
    const fam = familyOf(v.visitorId, v.familyId)
    if (fam) p.families.add(fam.id)
    if (v.activeMs != null) {
      p.activeMs += v.activeMs
      p.timed++
    }
    if (v.maxScrollPct != null) {
      p.scroll += v.maxScrollPct
      p.scrolled++
    }
  }
  const pageRows = [...pages.values()]
    .map((p) => ({
      path: p.path,
      views: p.views,
      visitors: p.visitors.size,
      families: p.families.size,
      avgActiveMs: p.timed ? p.activeMs / p.timed : null,
      avgScroll: p.scrolled ? Math.round(p.scroll / p.scrolled) : null,
    }))
    .sort((a, b) => b.views - a.views)

  // Failed logins ---------------------------------------------------------
  const failedLogins = events
    .filter((e) => e.type === 'login_failed' || e.type === 'login_rate_limited')
    .map((e) => ({
      id: e.id,
      at: e.createdAt,
      type: e.type,
      attempt: e.label,
      data: e.data ? (JSON.parse(e.data) as Record<string, unknown>) : {},
      visitor: e.visitor ? visitors.get(e.visitor.id) ?? null : null,
    }))

  // Clicks worth knowing about: external links and downloads
  const notableClicks = events
    .filter((e) => e.type === 'click' && e.data && /"(external|download)":true/.test(e.data))
    .slice(0, 50)
    .map((e) => ({ id: e.id, at: e.createdAt, label: e.label, path: e.path, data: JSON.parse(e.data!) as { href?: string }, visitor: e.visitorId ? visitors.get(e.visitorId) ?? null : null, familyName: e.familyId ? familyName.get(e.familyId) ?? null : null }))

  const errors = events.filter((e) => e.type === 'error').slice(0, 30).map((e) => ({ id: e.id, at: e.createdAt, label: e.label, path: e.path, visitor: e.visitorId ? visitors.get(e.visitorId) ?? null : null }))

  // Families who have never logged in but whose code someone nearly typed are worth a nudge
  const totalActive = views.reduce((sum, v) => sum + (v.activeMs ?? 0), 0)
  const kpis = {
    visitors: new Set(views.map((v) => v.visitorId)).size,
    sessions: sessions.size,
    pageViews: views.length,
    families: families.size,
    logins: events.filter((e) => e.type === 'login').length,
    failedLogins: events.filter((e) => e.type === 'login_failed').length,
    avgSessionMs: sessions.size ? totalActive / sessions.size : null,
    live: live.length,
    familiesNeverLoggedIn: familyRows.filter((f) => !f.hasLoggedIn).length,
  }

  return { kpis, sessions: sessionRows, liveSessionIds: new Set(live.map((s) => s.id)), families: familyRowsOut, pages: pageRows, failedLogins, notableClicks, errors }
}

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

export async function getFamilyTimeline(familyId: string, includeAdmins: boolean) {
  const family = await db.family.findUnique({
    where: { id: familyId },
    include: { guests: { select: { id: true, name: true, isAttendingWelcome: true, isAttendingRehearsalDinner: true, isAttendingWedding: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
  })
  if (!family) return null

  const links = await db.visitorFamily.findMany({
    where: { familyId },
    include: { visitor: { select: visitorSelect } },
    orderBy: { firstLinkedAt: 'asc' },
  })
  const linkedIds = links.map((l) => l.visitorId)
  const showAdmin = includeAdmins || family.adminRole === 'FULL'
  const adminFilter = showAdmin ? {} : { isAdmin: false }

  const [views, events, audits, visitorFamilies] = await Promise.all([
    db.pageView.findMany({
      where: { ...adminFilter, OR: [{ familyId }, { visitorId: { in: linkedIds }, familyId: null }] },
      orderBy: { startedAt: 'asc' },
    }),
    db.analyticsEvent.findMany({
      where: { ...adminFilter, OR: [{ familyId }, { visitorId: { in: linkedIds }, familyId: null }] },
      orderBy: { createdAt: 'asc' },
    }),
    db.auditEvent.findMany({ where: { familyId }, orderBy: { createdAt: 'asc' } }),
    familyLinksFor(linkedIds),
  ])

  // Devices that appear in the views/events but were never linked (e.g. near-miss failed logins)
  const extraIds = [...new Set([...views.map((v) => v.visitorId), ...events.flatMap((e) => (e.visitorId ? [e.visitorId] : []))])].filter((id) => !linkedIds.includes(id))
  const extra = extraIds.length ? await db.visitor.findMany({ where: { id: { in: extraIds } }, select: visitorSelect }) : []
  const extraLinks = await familyLinksFor(extraIds)

  const devices = new Map<string, VisitorSummary & { linkedVia?: string; linkedAt?: Date }>()
  for (const l of links) devices.set(l.visitorId, { ...summarizeVisitor(l.visitor, visitorFamilies.get(l.visitorId) ?? []), linkedVia: l.via, linkedAt: l.firstLinkedAt })
  for (const v of extra) devices.set(v.id, summarizeVisitor(v, extraLinks.get(v.id) ?? []))

  return {
    family,
    devices,
    sessions: buildTimeline(views, events, audits),
    totals: {
      views: views.length,
      activeMs: views.reduce((sum, v) => sum + (v.activeMs ?? 0), 0),
      firstSeen: views[0]?.startedAt ?? null,
      lastSeen: views.at(-1)?.startedAt ?? null,
    },
  }
}

export async function getVisitorTimeline(visitorId: string) {
  const visitor = await db.visitor.findUnique({ where: { id: visitorId }, select: visitorSelect })
  if (!visitor) return null
  const links = (await familyLinksFor([visitorId])).get(visitorId) ?? []

  const [views, events, audits] = await Promise.all([
    db.pageView.findMany({ where: { visitorId }, orderBy: { startedAt: 'asc' } }),
    db.analyticsEvent.findMany({ where: { visitorId }, orderBy: { createdAt: 'asc' } }),
    links.length ? db.auditEvent.findMany({ where: { familyId: { in: links.map((l) => l.id) } }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([]),
  ])
  const sessions = buildTimeline(views, events, [])
  // Only keep audit entries that happened during this device's sessions
  const withAudits = buildTimeline(views, events, audits).filter((s) => s.visitorId === visitorId)

  return {
    visitor: { ...summarizeVisitor(visitor, links), raw: visitor },
    sessions: withAudits.length ? withAudits : sessions,
    familyNames: new Map(links.map((l) => [l.id, l.name])),
  }
}
