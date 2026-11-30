import { db } from '@/lib/db'
import { clampInt, isValidId, truncate } from '@/lib/analytics'
import { getRequestContext, linkVisitorToFamily, upsertVisitor } from '@/lib/analyticsServer'

// Receives batches from app/components/AnalyticsTracker.tsx (fetch keepalive or sendBeacon)

const MAX_EVENTS = 50
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000

type Incoming = Record<string, unknown>

export async function POST(request: Request) {
  // Local dev shares the production database, so skip it unless asked
  if (process.env.NODE_ENV !== 'production' && process.env.ANALYTICS_IN_DEV !== '1') {
    return new Response(null, { status: 204 })
  }

  let body: Incoming
  try {
    const text = await request.text()
    if (text.length > 100_000) return new Response(null, { status: 413 })
    body = JSON.parse(text)
  } catch {
    return new Response(null, { status: 400 })
  }

  const ctx = await getRequestContext(body.v as string)
  const sessionId = isValidId(body.s) ? body.s : null
  const events = Array.isArray(body.e) ? (body.e as Incoming[]).slice(0, MAX_EVENTS) : []
  if (ctx.bot || !ctx.visitorId || !sessionId || events.length === 0) {
    return new Response(null, { status: 204 })
  }
  const visitorId = ctx.visitorId

  // Correct for the device's clock: shift client timestamps by how far off its "sent at" is
  const now = Date.now()
  const sentAt = typeof body.t === 'number' ? body.t : now
  const skew = Math.abs(now - sentAt) < MAX_CLOCK_SKEW_MS ? now - sentAt : 0
  const at = (t: unknown) => {
    const ms = typeof t === 'number' ? t + skew : now
    return new Date(Math.min(ms, now))
  }

  const meta = (body.m ?? {}) as Incoming
  await upsertVisitor(ctx, {
    timezone: truncate(meta.tz, 64),
    language: truncate(meta.lang, 32),
    screen: truncate(meta.screen, 32),
  })

  // Logged in as themselves (not an admin impersonating): remember this device belongs to the family
  const familyId = ctx.familyId
  if (familyId && !ctx.impersonatorId) {
    await linkVisitorToFamily(visitorId, familyId, 'cookie').catch(() => {})
  }

  for (const e of events) {
    try {
      const kind = e.k
      if (kind === 'view') {
        const id = e.id
        const path = truncate(e.path, 500)
        if (!isValidId(id) || !path) continue
        await db.pageView.upsert({
          where: { id },
          create: {
            id,
            visitorId,
            sessionId,
            familyId: familyId && (await familyExists(familyId)) ? familyId : null,
            isAdmin: ctx.isAdmin,
            path,
            search: truncate(e.search, 500),
            title: truncate(e.title, 200),
            referrer: truncate(e.ref, 500),
            viewport: truncate(e.vp, 32),
            startedAt: at(e.t),
          },
          update: {},
        })
      } else if (kind === 'leave') {
        if (!isValidId(e.id)) continue
        await db.pageView.updateMany({
          where: { id: e.id, visitorId },
          data: {
            endedAt: at(e.t),
            activeMs: clampInt(e.active, 0, 24 * 60 * 60 * 1000),
            maxScrollPct: clampInt(e.scroll, 0, 100),
            ...(truncate(e.title, 200) ? { title: truncate(e.title, 200) } : {}),
          },
        })
      } else if (kind === 'click' || kind === 'error' || kind === 'custom') {
        const pageViewId = isValidId(e.pv) ? e.pv : null
        const data = e.data && typeof e.data === 'object' ? JSON.stringify(e.data).slice(0, 4000) : null
        await db.analyticsEvent.create({
          data: {
            visitorId,
            sessionId,
            pageViewId: pageViewId && (await pageViewExists(pageViewId, visitorId)) ? pageViewId : null,
            familyId: familyId && (await familyExists(familyId)) ? familyId : null,
            isAdmin: ctx.isAdmin,
            type: kind === 'custom' ? truncate(e.name, 60) ?? 'custom' : kind,
            path: truncate(e.path, 500),
            label: truncate(e.label, 300),
            data,
            createdAt: at(e.t),
          },
        })
      }
    } catch (error) {
      console.error('Analytics ingest error:', error)
    }
  }

  return new Response(null, { status: 204 })
}

const knownFamilies = new Map<string, boolean>()
async function familyExists(id: string) {
  if (!knownFamilies.has(id)) {
    knownFamilies.set(id, !!(await db.family.findUnique({ where: { id }, select: { id: true } })))
  }
  return knownFamilies.get(id)!
}

async function pageViewExists(id: string, visitorId: string) {
  return !!(await db.pageView.findFirst({ where: { id, visitorId }, select: { id: true } }))
}
