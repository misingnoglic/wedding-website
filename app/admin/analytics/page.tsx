import { Metadata } from 'next'
import Link from 'next/link'
import { getAuthenticatedAdminViewer } from '@/lib/auth'
import { isFullAdmin } from '@/lib/adminRole'
import ReadOnlyBanner from '@/app/admin/components/ReadOnlyBanner'
import { db } from '@/lib/db'
import { describeDevice, formatDuration } from '@/lib/analytics'
import {
  getAnalyticsOverview,
  getFamilyTimeline,
  getVisitorTimeline,
  parseRange,
  type AnalyticsRange,
  type VisitorSummary,
} from '@/lib/analyticsQueries'
import AutoRefresh from './AutoRefresh'
import { Badge, Card, DeviceLabel, Timeline, fmtAgo, fmtDayTime, fmtShortTime } from './ui'

export const metadata: Metadata = {
  title: 'Analytics | Arya & Christa',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

type Params = { range?: string; admins?: string; family?: string; visitor?: string }

function href(params: Params, changes: Partial<Params>) {
  const merged = { ...params, ...changes }
  const qs = new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]).toString()
  return `/admin/analytics${qs ? `?${qs}` : ''}`
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const adminFamily = await getAuthenticatedAdminViewer()
  const canEdit = isFullAdmin(adminFamily.adminRole)
  const params = await searchParams
  const range = parseRange(params.range)
  const includeAdmins = params.admins === '1'

  const families = await db.family.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 animate-fade-in font-karla">
      {!canEdit && <ReadOnlyBanner />}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <Link href={params.family || params.visitor ? href({ range: params.range, admins: params.admins }, {}) : '/admin'} className="text-xs text-zinc-500 hover:text-black">
            ← {params.family || params.visitor ? 'Analytics' : 'Admin'}
          </Link>
          <h1 className="text-3xl font-sans text-black mt-1">Analytics</h1>
          <p className="text-sm text-zinc-500">Every page view, click and login, tied to the family once they log in. Times are Pacific.</p>
        </div>
        <form action="/admin/analytics" className="flex items-center gap-2">
          <select name="family" defaultValue={params.family ?? ''} className="px-3 py-2 rounded-xl border border-zinc-200 bg-white text-sm max-w-[16rem]">
            <option value="">Jump to a family…</option>
            {families.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button type="submit" className="px-4 py-2 rounded-xl bg-black text-white text-sm hover:bg-sage cursor-pointer">
            Open
          </button>
        </form>
      </div>

      {params.family ? (
        <FamilyView familyId={params.family} includeAdmins={includeAdmins} params={params} />
      ) : params.visitor ? (
        <VisitorView visitorId={params.visitor} />
      ) : (
        <Overview range={range} includeAdmins={includeAdmins} params={params} />
      )}
    </div>
  )
}

function Toggles({ params, range, includeAdmins, showRange = true }: { params: Params; range: AnalyticsRange; includeAdmins: boolean; showRange?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-6">
      {showRange && (
        <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
          {(['24h', '7d', '30d', 'all'] as const).map((r) => (
            <Link
              key={r}
              href={href(params, { range: r === '7d' ? undefined : r })}
              className={`px-4 py-1.5 rounded-lg text-sm font-sans ${range === r ? 'bg-white text-black shadow-sm font-medium' : 'text-zinc-500 hover:text-black'}`}
            >
              {r === 'all' ? 'All time' : `Last ${r}`}
            </Link>
          ))}
        </div>
      )}
      <Link
        href={href(params, { admins: includeAdmins ? undefined : '1' })}
        className={`px-4 py-2 rounded-xl border text-sm ${includeAdmins ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-zinc-200 text-zinc-500 hover:border-black hover:text-black'}`}
      >
        {includeAdmins ? '✓ Including admins' : 'Include admins'}
      </Link>
    </div>
  )
}

// ---------------------------------------------------------------------------

async function Overview({ range, includeAdmins, params }: { range: AnalyticsRange; includeAdmins: boolean; params: Params }) {
  const data = await getAnalyticsOverview(range, includeAdmins)
  const k = data.kpis
  const kpis: [string, string | number, string?][] = [
    ['Live now', k.live, 'active in the last 5 min'],
    ['Visitors', k.visitors, 'distinct devices'],
    ['Sessions', k.sessions],
    ['Page views', k.pageViews],
    ['Families seen', k.families, `${k.familiesNeverLoggedIn} have never logged in`],
    ['Logins', k.logins],
    ['Failed logins', k.failedLogins],
    ['Avg session', formatDuration(k.avgSessionMs), 'active time'],
  ]

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      <Toggles params={params} range={range} includeAdmins={includeAdmins} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpis.map(([label, value, hint]) => (
          <div key={label} className="bg-white rounded-2xl border border-zinc-200/70 p-4">
            <div className="text-[11px] uppercase tracking-widest text-zinc-400">{label}</div>
            <div className={`text-2xl font-sans mt-1 ${label === 'Live now' && Number(value) > 0 ? 'text-emerald-600' : 'text-black'}`}>{value}</div>
            {hint && <div className="text-xs text-zinc-400 mt-0.5">{hint}</div>}
          </div>
        ))}
      </div>

      <Card title="Sessions" subtitle="Newest first. A session ends after 30 idle minutes. Grey family names are inferred from the device's later login.">
        {data.sessions.length === 0 ? (
          <p className="text-sm text-zinc-500">No visits in this range yet.</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-widest text-zinc-400">
                  <th className="px-2 py-2 font-normal">When</th>
                  <th className="px-2 py-2 font-normal">Who</th>
                  <th className="px-2 py-2 font-normal">Device</th>
                  <th className="px-2 py-2 font-normal">Active</th>
                  <th className="px-2 py-2 font-normal">Path</th>
                </tr>
              </thead>
              <tbody>
                {data.sessions.map((s) => (
                  <tr key={s.id} className="border-t border-zinc-100 align-top">
                    <td className="px-2 py-2 whitespace-nowrap tabular-nums">
                      {data.liveSessionIds.has(s.id) && <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse mr-1.5" />}
                      {fmtDayTime(s.start)}
                      <span className="text-zinc-400">–{fmtShortTime(s.end)}</span>
                    </td>
                    <td className="px-2 py-2">
                      {s.familyNames.length === 0 && s.inferredFamilyNames.length === 0 && <span className="text-zinc-400">Anonymous</span>}
                      {s.familyIds.map((id, i) => {
                        const name = [...s.familyNames, ...s.inferredFamilyNames][i]
                        const inferred = i >= s.familyNames.length
                        return (
                          <Link key={id} href={href(params, { family: id })} className={`block hover:underline ${inferred ? 'text-zinc-400' : 'text-black font-medium'}`}>
                            {name}
                            {inferred ? ' (logged out)' : ''}
                          </Link>
                        )
                      })}
                    </td>
                    <td className="px-2 py-2 text-xs">
                      <DeviceLabel visitor={s.visitor} linkFamilies={false} />
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-zinc-600">
                      {formatDuration(s.activeMs)}
                      {s.clicks > 0 && <span className="text-zinc-400"> · {s.clicks} clicks</span>}
                    </td>
                    <td className="px-2 py-2 text-xs text-zinc-600">
                      <Link href={href({}, { visitor: s.visitorId })} className="hover:text-black">
                        {s.paths.slice(0, 12).join(' → ')}
                        {s.paths.length > 12 ? ` … +${s.paths.length - 12}` : ''}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Families" subtitle="Includes logged-out browsing on devices they later logged in on.">
          {data.families.length === 0 ? (
            <p className="text-sm text-zinc-500">No family activity in this range.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {data.families.map((f) => (
                <li key={f.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={href(params, { family: f.id })} className="font-medium text-black hover:underline">
                      {f.name}
                    </Link>
                    <span className="text-xs text-zinc-400 whitespace-nowrap">{fmtAgo(f.lastSeen)}</span>
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    {f.views} views · {f.sessions} sessions · {f.devices} device{f.devices === 1 ? '' : 's'} · {formatDuration(f.activeMs)} active
                    {f.failedLogins > 0 && <span className="text-red-600"> · {f.failedLogins} near-miss logins</span>}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">{f.topPaths.map(([p, n]) => `${p} ×${n}`).join('  ')}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Failed logins" subtitle="What was typed, and which invitation code it was closest to.">
          {data.failedLogins.length === 0 ? (
            <p className="text-sm text-zinc-500">None in this range.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {data.failedLogins.map((f) => (
                <li key={f.id} className="py-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>
                      <code className="px-1 bg-red-50 text-red-700 rounded">{f.attempt}</code>
                      {f.type === 'login_rate_limited' && <> <Badge tone="red">rate limited</Badge></>}
                      {f.data.reason === 'sql_injection' && <> <Badge tone="amber">SQL easter egg</Badge></>}
                    </span>
                    <span className="text-xs text-zinc-400 whitespace-nowrap">{fmtDayTime(f.at)}</span>
                  </div>
                  {typeof f.data.closestFamilyName === 'string' && (
                    <div className="text-xs text-zinc-500 mt-0.5">
                      Closest: <code>{String(f.data.closestCode)}</code> ·{' '}
                      <Link href={href(params, { family: String(f.data.closestFamilyId) })} className="underline">
                        {f.data.closestFamilyName}
                      </Link>{' '}
                      ({String(f.data.distance)} off)
                    </div>
                  )}
                  <div className="text-xs mt-0.5">
                    <DeviceLabel visitor={f.visitor} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Pages">
        {data.pages.length === 0 ? (
          <p className="text-sm text-zinc-500">No page views in this range.</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-widest text-zinc-400">
                  <th className="px-2 py-2 font-normal">Page</th>
                  <th className="px-2 py-2 font-normal text-right">Views</th>
                  <th className="px-2 py-2 font-normal text-right">Devices</th>
                  <th className="px-2 py-2 font-normal text-right">Families</th>
                  <th className="px-2 py-2 font-normal text-right">Avg time</th>
                  <th className="px-2 py-2 font-normal text-right">Avg scroll</th>
                </tr>
              </thead>
              <tbody>
                {data.pages.map((p) => (
                  <tr key={p.path} className="border-t border-zinc-100">
                    <td className="px-2 py-1.5 font-medium">{p.path}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{p.views}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{p.visitors}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{p.families}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatDuration(p.avgActiveMs)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{p.avgScroll != null ? `${p.avgScroll}%` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Outbound links & downloads">
          {data.notableClicks.length === 0 ? (
            <p className="text-sm text-zinc-500">None in this range.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {data.notableClicks.map((c) => (
                <li key={c.id} className="py-2">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{c.label}</span>
                    <span className="text-xs text-zinc-400 whitespace-nowrap">{fmtDayTime(c.at)}</span>
                  </div>
                  <div className="text-xs text-zinc-500 truncate">
                    {c.path} → {c.data.href?.replace(/^https?:\/\//, '')}
                  </div>
                  <div className="text-xs">{c.familyName ?? <DeviceLabel visitor={c.visitor} />}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Errors guests hit">
          {data.errors.length === 0 ? (
            <p className="text-sm text-zinc-500">None in this range.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {data.errors.map((e) => (
                <li key={e.id} className="py-2">
                  <div className="flex justify-between gap-3">
                    <span className="text-amber-700">{e.label}</span>
                    <span className="text-xs text-zinc-400 whitespace-nowrap">{fmtDayTime(e.at)}</span>
                  </div>
                  <div className="text-xs text-zinc-500">
                    {e.path} · <DeviceLabel visitor={e.visitor} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

async function FamilyView({ familyId, includeAdmins, params }: { familyId: string; includeAdmins: boolean; params: Params }) {
  const data = await getFamilyTimeline(familyId, includeAdmins)
  if (!data) return <p className="text-sm text-zinc-500">That family no longer exists.</p>
  const { family, devices, sessions, totals } = data
  const answer = (v: boolean | null) => (v === true ? 'yes' : v === false ? 'no' : 'pending')

  return (
    <div className="space-y-6">
      {family.adminRole !== 'FULL' && <Toggles params={params} range="7d" includeAdmins={includeAdmins} showRange={false} />}
      <Card
        title={family.name}
        subtitle={
          totals.views
            ? `${totals.views} page views · ${formatDuration(totals.activeMs)} active · first seen ${fmtDayTime(totals.firstSeen!)} · last seen ${fmtAgo(totals.lastSeen!)}`
            : family.hasLoggedIn
              ? 'Logged in before tracking started; no page views recorded yet.'
              : 'Has never logged in.'
        }
      >
        <div className="grid md:grid-cols-2 gap-6 text-sm">
          <div>
            <h3 className="text-[11px] uppercase tracking-widest text-zinc-400 mb-2">Guests</h3>
            <ul className="space-y-1">
              {family.guests.map((g) => (
                <li key={g.id} className="flex flex-wrap gap-x-2">
                  <span className="font-medium">{g.name}</span>
                  <span className="text-zinc-500 text-xs">
                    welcome {answer(g.isAttendingWelcome)}
                    {family.isRehearsalDinnerInvited ? ` · rehearsal ${answer(g.isAttendingRehearsalDinner)}` : ''} · wedding {answer(g.isAttendingWedding)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-[11px] uppercase tracking-widest text-zinc-400 mb-2">Devices</h3>
            {devices.size === 0 ? (
              <p className="text-zinc-500">None yet. Devices show up once they log in.</p>
            ) : (
              <ul className="space-y-1.5">
                {[...devices.values()].map((d) => (
                  <li key={d.id} className="text-xs">
                    <DeviceLabel visitor={d} linkFamilies={false} />
                    <span className="text-zinc-400">
                      {' '}
                      · {d.linkedVia ? `linked by ${d.linkedVia} ${fmtDayTime(d.linkedAt!)}` : 'not linked (near-miss login)'}
                      {d.families.length > 1 ? ` · also used by ${d.families.filter((f) => f.id !== family.id).map((f) => f.name).join(', ')}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      <Card title="Timeline" subtitle="Page views include logged-out browsing on these devices. RSVP changes and texts are mixed in.">
        <Timeline sessions={sessions} devices={devices as Map<string, VisitorSummary>} familyId={family.id} emptyText="No activity recorded yet." />
      </Card>
    </div>
  )
}

async function VisitorView({ visitorId }: { visitorId: string }) {
  const data = await getVisitorTimeline(visitorId)
  if (!data) return <p className="text-sm text-zinc-500">No record of that device.</p>
  const { visitor, sessions } = data
  const raw = visitor.raw
  const devices = new Map([[visitor.id, visitor as VisitorSummary]])
  const facts: [string, string | null][] = [
    ['Device', `${describeDevice(raw)} (${raw.deviceType ?? '?'})`],
    ['Location', visitor.location || null],
    ['IP', raw.ip],
    ['Screen', raw.screen],
    ['Time zone', raw.timezone],
    ['First seen', fmtDayTime(raw.firstSeenAt)],
    ['Last seen', `${fmtDayTime(raw.lastSeenAt)} (${fmtAgo(raw.lastSeenAt)})`],
    ['User agent', raw.userAgent],
  ]

  return (
    <div className="space-y-6">
      <Card
        title={visitor.device}
        subtitle={visitor.families.length ? undefined : 'Never logged in on this device.'}
        right={visitor.isAdmin ? <Badge tone="violet">admin device</Badge> : undefined}
      >
        {visitor.families.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {visitor.families.map((f) => (
              <Link key={f.id} href={`/admin/analytics?family=${f.id}`}>
                <Badge tone="blue">
                  {f.name} ({f.via})
                </Badge>
              </Link>
            ))}
          </div>
        )}
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
          {facts
            .filter(([, v]) => v)
            .map(([label, value]) => (
              <div key={label} className="flex gap-3 min-w-0">
                <dt className="w-24 shrink-0 text-zinc-400">{label}</dt>
                <dd className="min-w-0 break-words text-zinc-700">{value}</dd>
              </div>
            ))}
        </dl>
      </Card>
      <Card title="Timeline">
        <Timeline sessions={sessions} devices={devices} emptyText="No activity recorded on this device." />
      </Card>
    </div>
  )
}
