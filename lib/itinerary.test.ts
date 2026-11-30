import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildItinerary, byFirstGuestLastName, caboInstant, declinedEverything, lastNameKey, parseDressCode, parseInlineLinks, EntryData, formatDate, parseCaboNow, formatTime, parseDescription, saidYes, shiftTime, Viewer, ViewerGuest } from './itinerary'

const entry = (over: Partial<EntryData> & { id: string }): EntryData => ({
  parentId: null,
  date: '2026-12-12',
  startTime: '16:00',
  endTime: null,
  title: over.id,
  description: null,
  location: null,
  locationUrl: null,
  dressCode: null,
  audience: 'GUESTS',
  rsvpEvent: null,
  persianTimeMinutes: 0,
  sortOrder: 0,
  groupIds: [],
  guestIds: [],
  ...over,
})

const guest = (id: string, over: Partial<ViewerGuest> = {}): ViewerGuest => ({
  id,
  name: id,
  isAttendingWelcome: true,
  isAttendingRehearsalDinner: null,
  isAttendingWedding: true,
  ...over,
})

const family = (guests: ViewerGuest[], over: Partial<Viewer> = {}): Viewer => ({
  guests,
  isRehearsalDinnerInvited: false,
  persianTime: false,
  ...over,
})

test('formats times and dates', () => {
  assert.equal(formatTime('00:30'), '12:30 AM')
  assert.equal(formatTime('12:00'), '12:00 PM')
  assert.equal(formatTime('15:10'), '3:10 PM')
  assert.equal(shiftTime('00:15', -30), '23:45')
  assert.equal(formatDate('2026-12-10'), 'Thursday, December 10')
})

test('logged-out visitors only see public events and steps', () => {
  const entries = [
    entry({ id: 'boat', audience: 'PUBLIC' }),
    entry({ id: 'bus', parentId: 'boat', audience: 'GUESTS' }),
    entry({ id: 'sail', parentId: 'boat', audience: 'PUBLIC' }),
    entry({ id: 'rehearsal', audience: 'GUESTS' }),
  ]
  const out = buildItinerary(entries, null, new Map())
  assert.deepEqual(out.map((e) => e.id), ['boat'])
  assert.deepEqual(out[0].children.map((c) => c.id), ['sail'])
})

test('labels steps with the people they belong to, not the whole family', () => {
  const groups = new Map([['bridesmaids', new Set(['ayla'])]])
  const entries = [
    entry({ id: 'day', audience: 'GUESTS' }),
    entry({ id: 'breakfast', parentId: 'day', audience: 'SELECTED', groupIds: ['bridesmaids'] }),
    entry({ id: 'groomsmen', parentId: 'day', audience: 'SELECTED', guestIds: ['james'] }),
    entry({ id: 'line-up', parentId: 'day', audience: 'SELECTED', guestIds: ['james', 'ayla'] }),
  ]
  const [day] = buildItinerary(entries, family([guest('james'), guest('ayla')]), groups)
  assert.equal(day.guestIds, null)
  assert.deepEqual(
    day.children.map((c) => [c.id, c.guestIds]),
    [
      ['breakfast', ['ayla']],
      ['groomsmen', ['james']],
      ['line-up', null],
    ],
  )
})

test('hides an event when none of its steps apply', () => {
  const entries = [
    entry({ id: 'dec10', date: '2026-12-10', audience: 'GUESTS' }),
    entry({ id: 'meeting', parentId: 'dec10', audience: 'SELECTED', guestIds: ['arya'] }),
  ]
  assert.equal(buildItinerary(entries, family([guest('bob')]), new Map()).length, 0)
  assert.equal(buildItinerary(entries, family([guest('arya')]), new Map()).length, 1)
})

test('RSVP filter works per person and needs a rehearsal dinner invite', () => {
  const entries = [
    entry({ id: 'boat', date: '2026-12-11', rsvpEvent: 'WELCOME' }),
    entry({ id: 'dinner', date: '2026-12-10', rsvpEvent: 'REHEARSAL' }),
    entry({ id: 'ceremony', rsvpEvent: 'WEDDING' }),
  ]
  const viewer = family([guest('james', { isAttendingWelcome: false }), guest('ayla')])
  const out = buildItinerary(entries, viewer, new Map())
  assert.deepEqual(out.map((e) => [e.id, e.guestIds]), [
    ['boat', ['ayla']],
    ['ceremony', null],
  ])

  const invited = buildItinerary(entries, { ...viewer, isRehearsalDinnerInvited: true }, new Map())
  assert.deepEqual(invited.map((e) => e.id), ['dinner', 'boat', 'ceremony'])
})

test('Persian Time shifts only the start, and only for those families', () => {
  const entries = [entry({ id: 'boat', startTime: '16:00', endTime: '19:00', persianTimeMinutes: 30 })]
  const [onTime] = buildItinerary(entries, family([guest('a')]), new Map())
  assert.equal(onTime.startTime, '16:00')
  assert.equal(onTime.realStartTime, null)

  const [persian] = buildItinerary(entries, family([guest('a')], { persianTime: true }), new Map())
  assert.equal(persian.startTime, '15:30')
  assert.equal(persian.endTime, '19:00')
  assert.equal(persian.realStartTime, '16:00')
})

test('parses paragraphs and bullet lists', () => {
  assert.deepEqual(parseDescription('Lunch menu:\n- Salad\n- Wraps\n\nEnjoy'), [
    { type: 'p', text: 'Lunch menu:' },
    { type: 'ul', items: ['Salad', 'Wraps'] },
    { type: 'p', text: 'Enjoy' },
  ])
})

test('family members who declined everything do not count toward "everyone"', () => {
  const entries = [entry({ id: 'ceremony', rsvpEvent: 'WEDDING' }), entry({ id: 'rehearsal', audience: 'SELECTED', guestIds: ['bruna'] })]
  const viewer = family([guest('noah'), guest('bruna'), guest('kid', { isAttendingWedding: false, isAttendingWelcome: false })])
  const out = buildItinerary(entries, viewer, new Map())
  assert.deepEqual(out.map((e) => [e.id, e.guestIds]), [
    ['ceremony', null],
    ['rehearsal', ['bruna']],
  ])
})

test('RSVP-linked groups count only a yes, and the rehearsal needs an invite', () => {
  assert.equal(saidYes('REHEARSAL', guest('a', { isAttendingRehearsalDinner: true }), true), true)
  assert.equal(saidYes('REHEARSAL', guest('a', { isAttendingRehearsalDinner: true }), false), false)
  assert.equal(saidYes('REHEARSAL', guest('a', { isAttendingRehearsalDinner: null }), true), false)
  assert.equal(saidYes('WEDDING', guest('a', { isAttendingWedding: false }), false), false)
  assert.equal(saidYes(null, guest('a'), true), false)
})

test('Cabo times convert to real instants', () => {
  assert.equal(new Date(caboInstant('2026-12-12', '16:00')).toISOString(), '2026-12-12T23:00:00.000Z')
  assert.equal(parseCaboNow('2026-12-12T16:00'), caboInstant('2026-12-12', '16:00'))
  assert.equal(parseCaboNow('nope'), null)
  assert.equal(parseCaboNow(undefined), null)
})

test('parses inline links and ignores unsafe ones', () => {
  assert.deepEqual(parseInlineLinks('See [the menu](/menu.pdf) here'), [
    { type: 'text', text: 'See ' },
    { type: 'link', text: 'the menu', href: '/menu.pdf' },
    { type: 'text', text: ' here' },
  ])
  assert.deepEqual(parseInlineLinks('[x](javascript:alert(1))'), [{ type: 'text', text: '[x](javascript:alert(1))' }])
})

test('dress codes split into a name and details, and TBD hides', () => {
  assert.deepEqual(parseDressCode('Coastal Cocktail\nDressy but boat-ready.'), { name: 'Coastal Cocktail', details: ['Dressy but boat-ready.'] })
  assert.equal(parseDressCode('TBD'), null)
  assert.equal(parseDressCode(null), null)
})

test('sorts families by their first guest\'s last name', () => {
  const fams = [
    { name: 'Mr. James Caggiano and Ms. Ayla Pavelka', guests: [{ name: 'James Caggiano' }, { name: 'Ayla Pavelka' }] },
    { name: 'The Sassoon Family', guests: [{ name: 'Daniella Sassoon' }] },
    { name: 'Mr. Parviz Bahmanyar', guests: [{ name: 'Parviz Bahmanyar Jr.' }] },
  ]
  assert.deepEqual([...fams].sort(byFirstGuestLastName).map((f) => f.guests[0].name), ['Parviz Bahmanyar Jr.', 'James Caggiano', 'Daniella Sassoon'])
  assert.equal(lastNameKey('Illirya'), 'illirya illirya')
})

test('declined everything means no to every invitation', () => {
  const no = guest('a', { isAttendingWedding: false, isAttendingWelcome: false })
  assert.equal(declinedEverything(no, false), true)
  assert.equal(declinedEverything({ ...no, isAttendingRehearsalDinner: true }, true), false)
  assert.equal(declinedEverything({ ...no, isAttendingWelcome: null }, false), false)
})

test('parses labels and large reading lines, spotting Hebrew', () => {
  assert.deepEqual(parseDescription('# Hebrew\n| בָּרוּךְ אַתָּה\n| Baruch Atah'), [
    { type: 'label', text: 'Hebrew' },
    { type: 'read', text: 'בָּרוּךְ אַתָּה', hebrew: true },
    { type: 'read', text: 'Baruch Atah', hebrew: false },
  ])
})
