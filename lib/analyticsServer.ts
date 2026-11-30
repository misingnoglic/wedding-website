import { cookies, headers } from 'next/headers'
import { db } from '@/lib/db'
import { IMPERSONATION_COOKIE, VISITOR_COOKIE, isBot, isValidId, parseUserAgent } from '@/lib/analytics'

export interface RequestContext {
  visitorId: string | null
  familyId: string | null
  isAdmin: boolean
  impersonatorId: string | null
  userAgent: string | null
  ip: string | null
  city: string | null
  region: string | null
  country: string | null
  bot: boolean
}

function decodeHeader(value: string | null) {
  if (!value) return null
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// Reads who is asking: their visitor id, logged-in family and whether it's an admin (or an admin impersonating)
export async function getRequestContext(fallbackVisitorId?: string | null): Promise<RequestContext> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()])
  const cookieVisitor = cookieStore.get(VISITOR_COOKIE)?.value
  const visitorId = isValidId(cookieVisitor) ? cookieVisitor : isValidId(fallbackVisitorId) ? fallbackVisitorId : null
  const familyId = cookieStore.get('rsvp_family_id')?.value || null
  const impersonatorId = cookieStore.get(IMPERSONATION_COOKIE)?.value || null

  let isAdmin = !!impersonatorId
  if (familyId && !isAdmin) {
    const family = await db.family.findUnique({ where: { id: familyId }, select: { isAdmin: true } })
    isAdmin = family?.isAdmin ?? false
  }

  const userAgent = headerList.get('user-agent')
  return {
    visitorId,
    familyId,
    isAdmin,
    impersonatorId,
    userAgent,
    ip: headerList.get('x-forwarded-for')?.split(',')[0]?.trim() || headerList.get('x-real-ip'),
    city: decodeHeader(headerList.get('x-vercel-ip-city')),
    region: headerList.get('x-vercel-ip-country-region'),
    country: headerList.get('x-vercel-ip-country'),
    bot: isBot(userAgent),
  }
}

export interface VisitorMeta {
  timezone?: string | null
  language?: string | null
  screen?: string | null
}

// Creates or refreshes the visitor row (device, location, last seen)
export async function upsertVisitor(ctx: RequestContext, meta: VisitorMeta = {}) {
  if (!ctx.visitorId) return
  const device = parseUserAgent(ctx.userAgent)
  const fields = {
    userAgent: ctx.userAgent,
    deviceType: device.deviceType,
    os: device.os,
    browser: device.browser,
    ip: ctx.ip,
    city: ctx.city,
    region: ctx.region,
    country: ctx.country,
    ...(meta.timezone ? { timezone: meta.timezone } : {}),
    ...(meta.language ? { language: meta.language } : {}),
    ...(meta.screen ? { screen: meta.screen } : {}),
  }
  await db.visitor.upsert({
    where: { id: ctx.visitorId },
    create: { id: ctx.visitorId, isAdmin: ctx.isAdmin, ...fields },
    update: { lastSeenAt: new Date(), ...(ctx.isAdmin ? { isAdmin: true } : {}), ...fields },
  })
}

// Ties a device to a family so its earlier logged-out browsing shows up in that family's timeline
export async function linkVisitorToFamily(visitorId: string, familyId: string, via: 'login' | 'cookie') {
  await db.visitorFamily.upsert({
    where: { visitorId_familyId: { visitorId, familyId } },
    create: { visitorId, familyId, via },
    update: via === 'login' ? { via } : {},
  })
}

export interface ServerEventInput {
  type: string
  familyId?: string | null
  label?: string | null
  data?: Record<string, unknown> | null
  path?: string | null
  isAdmin?: boolean
}

// Records an event from a server action (login, logout, impersonation...). Never throws.
export async function recordServerEvent(ctx: RequestContext, input: ServerEventInput) {
  try {
    if (ctx.bot) return
    await upsertVisitor(ctx)
    await db.analyticsEvent.create({
      data: {
        visitorId: ctx.visitorId,
        familyId: input.familyId === undefined ? ctx.familyId : input.familyId,
        isAdmin: input.isAdmin ?? ctx.isAdmin,
        type: input.type,
        path: input.path ?? null,
        label: input.label?.slice(0, 300) ?? null,
        data: input.data ? JSON.stringify(input.data) : null,
      },
    })
  } catch (error) {
    console.error('Failed to record analytics event:', error)
  }
}
