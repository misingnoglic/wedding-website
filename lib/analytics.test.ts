import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTimeline, closestCode, describeDevice, formatDuration, isBot, isValidId, parseUserAgent, TimelineEvent, TimelinePageView } from './analytics'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const IPHONE_GOOGLE_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/340.0 Mobile/15E148 Safari/604.1'

test('parseUserAgent recognizes common devices', () => {
  assert.deepEqual(parseUserAgent(IPHONE), { deviceType: 'mobile', os: 'iOS', browser: 'Safari' })
  assert.deepEqual(parseUserAgent(MAC_CHROME), { deviceType: 'desktop', os: 'Mac', browser: 'Chrome' })
  assert.deepEqual(parseUserAgent(ANDROID), { deviceType: 'mobile', os: 'Android', browser: 'Chrome' })
  assert.equal(parseUserAgent(IPHONE_GOOGLE_APP).browser, 'Google App')
  assert.equal(describeDevice(parseUserAgent(IPHONE)), 'iPhone · Safari')
})

test('isBot filters crawlers and link previews but not browsers', () => {
  assert.equal(isBot(IPHONE), false)
  assert.equal(isBot(MAC_CHROME), false)
  assert.equal(isBot('Googlebot/2.1 (+http://www.google.com/bot.html)'), true)
  assert.equal(isBot('facebookexternalhit/1.1'), true)
  assert.equal(isBot(null), true)
})

test('isValidId only accepts tracker-shaped ids', () => {
  assert.equal(isValidId('a1b2c3d4e5f6a7b8'), true)
  assert.equal(isValidId('short'), false)
  assert.equal(isValidId('has spaces in it!'), false)
  assert.equal(isValidId(42), false)
})

test('closestCode finds a typo but not a stranger', () => {
  const families = [
    { id: 'a', password: 'Boudaie1234' },
    { id: 'b', password: 'Norouzi9032' },
  ]
  assert.equal(closestCode('boudaie1243', families)?.family.id, 'a')
  assert.equal(closestCode('NOROUZI 9032', families)?.distance, 0)
  assert.equal(closestCode('hello', families), null)
})

const view = (over: Partial<TimelinePageView> & { id: string; startedAt: Date }): TimelinePageView => ({
  visitorId: 'visitor1',
  sessionId: 'session1',
  familyId: null,
  isAdmin: false,
  path: '/',
  search: null,
  title: null,
  referrer: null,
  endedAt: null,
  activeMs: null,
  maxScrollPct: null,
  ...over,
})

const event = (over: Partial<TimelineEvent> & { id: string; type: string; createdAt: Date }): TimelineEvent => ({
  visitorId: 'visitor1',
  sessionId: null,
  pageViewId: null,
  familyId: null,
  isAdmin: false,
  path: null,
  label: null,
  data: null,
  ...over,
})

const at = (hhmm: string) => new Date(`2026-11-29T${hhmm}:00Z`)

test('buildTimeline puts a server-side login inside the browsing session around it', () => {
  const sessions = buildTimeline(
    [
      view({ id: 'v1', path: '/login', startedAt: at('20:55'), endedAt: at('20:56') }),
      view({ id: 'v2', path: '/rsvp', familyId: 'avi', startedAt: at('20:56') }),
    ],
    [
      event({ id: 'e1', type: 'login', familyId: 'avi', createdAt: at('20:56') }),
      event({ id: 'c1', type: 'click', pageViewId: 'v1', createdAt: at('20:55') }),
    ]
  )
  assert.equal(sessions.length, 1)
  const kinds = sessions[0].items.map((i) => (i.kind === 'view' ? i.view.path : i.kind === 'event' ? i.event.type : 'audit'))
  assert.deepEqual(kinds, ['/login', 'login', '/rsvp'])
  const loginView = sessions[0].items[0]
  assert.equal(loginView.kind === 'view' && loginView.clicks.length, 1)
})

test('buildTimeline keeps separate sessions apart, newest first, and adds audit entries', () => {
  const sessions = buildTimeline(
    [
      view({ id: 'v1', sessionId: 's1', startedAt: at('10:00'), endedAt: at('10:05') }),
      view({ id: 'v2', sessionId: 's2', startedAt: at('15:00'), endedAt: at('15:10') }),
    ],
    [],
    [{ id: 'a1', eventType: 'RSVP_UPDATED', actorType: 'GUEST', actorName: 'Avi', description: 'RSVP', createdAt: at('15:04') }]
  )
  assert.deepEqual(sessions.map((s) => s.key), ['s2', 's1'])
  assert.equal(sessions[0].items.some((i) => i.kind === 'audit'), true)
})

test('buildTimeline drops audit logins already covered by a tracked login, keeps older ones', () => {
  const audit = (id: string, createdAt: Date) => ({ id, eventType: 'GUEST_LOGIN', actorType: 'GUEST', actorName: 'Avi', description: 'logged in', createdAt })
  const sessions = buildTimeline(
    [view({ id: 'v1', startedAt: at('20:56') })],
    [event({ id: 'e1', type: 'login', createdAt: at('20:56') })],
    [audit('covered', at('20:56')), audit('older', at('09:00'))]
  )
  const auditIds = sessions.flatMap((s) => s.items.flatMap((i) => (i.kind === 'audit' ? [i.audit.id] : [])))
  assert.deepEqual(auditIds, ['older'])
})

test('buildTimeline gives a lone failed login its own entry', () => {
  const sessions = buildTimeline([], [event({ id: 'f1', type: 'login_failed', visitorId: 'stranger', createdAt: at('12:00') })])
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].key, 'event:f1')
})

test('formatDuration', () => {
  assert.equal(formatDuration(null), '–')
  assert.equal(formatDuration(42_000), '42s')
  assert.equal(formatDuration(135_000), '2m 15s')
  assert.equal(formatDuration(3_900_000), '1h 5m')
})
