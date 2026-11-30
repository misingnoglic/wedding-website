import Link from 'next/link'
import { DISPLAY_TIME_ZONE, formatDuration, type TimelineItem, type TimelineSession } from '@/lib/analytics'
import type { VisitorSummary } from '@/lib/analyticsQueries'

// Shared pieces for the analytics pages (server components)

const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: DISPLAY_TIME_ZONE, hour: 'numeric', minute: '2-digit', second: '2-digit' })
const shortTimeFmt = new Intl.DateTimeFormat('en-US', { timeZone: DISPLAY_TIME_ZONE, hour: 'numeric', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: DISPLAY_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' })

export const fmtTime = (d: Date) => timeFmt.format(d)
export const fmtShortTime = (d: Date) => shortTimeFmt.format(d)
export const fmtDay = (d: Date) => dayFmt.format(d)
export const fmtDayTime = (d: Date) => `${dayFmt.format(d)}, ${shortTimeFmt.format(d)}`

export function fmtAgo(d: Date) {
  const s = Math.round((Date.now() - +d) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export function Card({ title, subtitle, children, right }: { title: string; subtitle?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="bg-white rounded-3xl border border-zinc-200/70 shadow-sm p-5 md:p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-sans text-black">{title}</h2>
          {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Badge({ children, tone = 'zinc' }: { children: React.ReactNode; tone?: 'zinc' | 'green' | 'red' | 'amber' | 'blue' | 'violet' }) {
  const tones = {
    zinc: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
  }
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>
}

export function DeviceLabel({ visitor, linkFamilies = true }: { visitor: VisitorSummary | null | undefined; linkFamilies?: boolean }) {
  if (!visitor) return <span className="text-zinc-400">Unknown device</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <Link href={`/admin/analytics?visitor=${visitor.id}`} className="underline decoration-zinc-300 underline-offset-2 hover:decoration-black">
        {visitor.device}
      </Link>
      {visitor.location && <span className="text-zinc-400">· {visitor.location}</span>}
      {visitor.isAdmin && <Badge tone="violet">admin</Badge>}
      {linkFamilies &&
        visitor.families.map((f) => (
          <Link key={f.id} href={`/admin/analytics?family=${f.id}`}>
            <Badge tone="blue">{f.name}</Badge>
          </Link>
        ))}
    </span>
  )
}

function parseData(data: string | null): Record<string, unknown> {
  if (!data) return {}
  try {
    return JSON.parse(data)
  } catch {
    return {}
  }
}

function EventLine({ item, familyId }: { item: Extract<TimelineItem, { kind: 'event' }>; familyId?: string }) {
  const e = item.event
  const data = parseData(e.data)
  const time = <span className="w-24 shrink-0 text-zinc-400 tabular-nums">{fmtTime(e.createdAt)}</span>
  const row = (icon: string, body: React.ReactNode, tone = 'text-black') => (
    <li className={`flex gap-3 py-1.5 text-sm ${tone}`}>
      {time}
      <span className="w-5 shrink-0 text-center">{icon}</span>
      <span className="min-w-0">{body}</span>
    </li>
  )
  switch (e.type) {
    case 'login':
      return row('🔑', <><b>Logged in</b> as {e.label}{data.firstLogin ? <> <Badge tone="green">first time</Badge></> : null}</>, 'text-emerald-800')
    case 'logout':
      return row('🚪', <b>Logged out</b>)
    case 'impersonation':
      return row('🎭', <>Admin: {e.label}</>, 'text-violet-700')
    case 'login_failed': {
      const nearMiss = familyId && e.familyId === familyId
      return row(
        '❌',
        <>
          <b>Failed login</b> typed <code className="px-1 bg-red-50 rounded">{String(data.attempt ?? e.label ?? '')}</code>
          {data.reason === 'sql_injection' && <> (SQL injection easter egg)</>}
          {typeof data.closestFamilyName === 'string' && (
            <> · closest code <code className="px-1 bg-zinc-100 rounded">{String(data.closestCode)}</code> ({data.closestFamilyName}, {String(data.distance)} off)</>
          )}
          {nearMiss && <> <Badge tone="amber">near miss for this family</Badge></>}
        </>,
        'text-red-700'
      )
    }
    case 'login_rate_limited':
      return row('⛔', <><b>Hit the login limit</b> ({String(data.window)}) typing <code className="px-1 bg-red-50 rounded">{e.label}</code></>, 'text-red-700')
    case 'error':
      return row('⚠️', <>JS error on {e.path}: <span className="text-zinc-500">{e.label}</span></>, 'text-amber-700')
    default:
      return row('•', <>{e.type}{e.label ? `: ${e.label}` : ''}</>)
  }
}

function ViewLine({ item }: { item: Extract<TimelineItem, { kind: 'view' }> }) {
  const v = item.view
  return (
    <li className="py-1.5 text-sm">
      <div className="flex gap-3">
        <span className="w-24 shrink-0 text-zinc-400 tabular-nums">{fmtTime(v.startedAt)}</span>
        <span className="w-5 shrink-0 text-center">📄</span>
        <span className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-black">{v.path}{v.search ? `?${v.search}` : ''}</span>
          <span className="text-zinc-500">
            {v.activeMs != null ? formatDuration(v.activeMs) : 'still open or left without a beacon'}
            {v.maxScrollPct != null ? ` · scrolled ${v.maxScrollPct}%` : ''}
          </span>
          {!v.familyId && <Badge>logged out</Badge>}
          {v.isAdmin && <Badge tone="violet">admin</Badge>}
          {v.referrer && !v.referrer.includes('aryachrista.wedding') && !v.referrer.includes('localhost') && (
            <span className="text-zinc-400 text-xs">from {v.referrer.replace(/^https?:\/\//, '').slice(0, 60)}</span>
          )}
        </span>
      </div>
      {item.clicks.length > 0 && (
        <ul className="ml-[8.5rem] mt-1 space-y-0.5 border-l border-zinc-200 pl-3">
          {item.clicks.map((c) => {
            const d = parseData(c.data) as { href?: string; external?: boolean; download?: boolean }
            return (
              <li key={c.id} className="text-xs text-zinc-600 flex gap-2">
                <span className="tabular-nums text-zinc-400">{fmtTime(c.createdAt)}</span>
                <span>
                  👆 {c.label}
                  {d.download ? ' (download)' : d.external ? ` → ${d.href?.replace(/^https?:\/\//, '').slice(0, 60)}` : ''}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

function AuditLine({ item }: { item: Extract<TimelineItem, { kind: 'audit' }> }) {
  const a = item.audit
  return (
    <li className="flex gap-3 py-1.5 text-sm text-sky-800">
      <span className="w-24 shrink-0 text-zinc-400 tabular-nums">{fmtTime(a.createdAt)}</span>
      <span className="w-5 shrink-0 text-center">📝</span>
      <span className="min-w-0">
        <Badge tone="blue">{a.eventType.replace(/_/g, ' ').toLowerCase()}</Badge> {a.description.slice(0, 400)}
      </span>
    </li>
  )
}

export function Timeline({
  sessions,
  devices,
  familyId,
  emptyText = 'Nothing recorded yet.',
}: {
  sessions: TimelineSession[]
  devices: Map<string, VisitorSummary>
  familyId?: string
  emptyText?: string
}) {
  if (sessions.length === 0) return <p className="text-sm text-zinc-500">{emptyText}</p>
  const days = sessions.map((s) => fmtDay(s.start))
  return (
    <div className="space-y-4">
      {sessions.map((s, index) => {
        const day = days[index]
        const showDay = index === 0 || day !== days[index - 1]
        const views = s.items.filter((i) => i.kind === 'view')
        const active = views.reduce((sum, i) => sum + (i.kind === 'view' ? i.view.activeMs ?? 0 : 0), 0)
        const standalone = views.length === 0
        return (
          <div key={s.key}>
            {showDay && <h3 className="text-xs uppercase tracking-widest text-zinc-400 mb-2 mt-2">{day}</h3>}
            <div className={`rounded-2xl border ${standalone ? 'border-dashed border-zinc-200 bg-zinc-50/50' : 'border-zinc-200 bg-zinc-50/70'} p-4`}>
              {(!standalone || s.visitorId) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 mb-2">
                  {!standalone && (
                    <>
                      <span className="font-medium text-black">
                        {fmtShortTime(s.start)}–{fmtShortTime(s.end)}
                      </span>
                      <span>{views.length} page{views.length === 1 ? '' : 's'}</span>
                      <span>{formatDuration(active)} active</span>
                    </>
                  )}
                  {s.visitorId && <DeviceLabel visitor={devices.get(s.visitorId)} linkFamilies={!familyId} />}
                </div>
              )}
              <ul>
                {s.items.map((item, i) =>
                  item.kind === 'view' ? (
                    <ViewLine key={i} item={item} />
                  ) : item.kind === 'event' ? (
                    <EventLine key={i} item={item} familyId={familyId} />
                  ) : (
                    <AuditLine key={i} item={item} />
                  )
                )}
              </ul>
            </div>
          </div>
        )
      })}
    </div>
  )
}
