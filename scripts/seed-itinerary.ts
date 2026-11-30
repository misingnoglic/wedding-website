// One-time load of the wedding week schedule into the itinerary tables.
//   npx tsx --env-file=.env scripts/seed-itinerary.ts          # dry run: shows name matches, writes nothing
//   npx tsx --env-file=.env scripts/seed-itinerary.ts --apply  # writes (refuses if entries already exist)
import { db } from '../lib/db'

const APPLY = process.argv.includes('--apply')
const PIN = 'https://maps.app.goo.gl/4eD51hPXqPT5UCKN7'
const FUNKY_GEISHA = 'https://www.funkygeisha.com.mx/en/asian-thai-cabo-restaurant'

type Ref = string | { name: string; familyWith: string } // familyWith disambiguates same-named guests

const COUPLE: Ref[] = ['Arya Boudaie', 'Christa Caggiano']
const BRIDESMAIDS: Ref[] = ['Ayla Pavelka', 'Daniella Sassoon', 'Sophia Berman', 'Celine Boudaie', 'Elizabeth Caggiano']
const JAMES: Ref = { name: 'James Caggiano', familyWith: 'Ayla Pavelka' }
const GROOMSMEN: Ref[] = [JAMES, 'Kevin Caggiano', 'Sebastian Sassoon', 'Tristan Bahmanyar', 'Matthew Caggiano', 'Jonah Berman', 'Jaden Bahmanyar', 'Eli Boudaie']

// Groups tied to an RSVP also include everyone who said yes to it
const GROUP_RSVP: Record<string, 'WELCOME' | 'REHEARSAL' | 'WEDDING'> = { Rehearsal: 'REHEARSAL' }

const GROUPS: Record<string, Ref[]> = {
  Rehearsal: ['Bruna Balliu'],
  'Bride getting ready': ['Christa Caggiano', ...BRIDESMAIDS, 'Donna Calabrese', 'Mary Clare Caggiano', 'Partow Boudaie'],
  'Groom getting ready': ['Arya Boudaie', ...GROOMSMEN],
  Processional: [
    'Helen Berger',
    'Anthony Caggiano', // Tony
    'Parviz Bahmanyar',
    ...GROOMSMEN,
    ...BRIDESMAIDS,
    'Omid Azemun',
    ...COUPLE,
    'Partow Boudaie',
    'Shahrokh Boudaie',
    'Mary Clare Caggiano',
    'Jim Caggiano',
  ],
  'Family photos': [],
}

interface Seed {
  date?: string
  start: string
  end?: string
  title: string
  description?: string
  location?: string
  locationUrl?: string
  dressCode?: string
  audience: 'PUBLIC' | 'GUESTS' | 'SELECTED'
  rsvp?: 'WELCOME' | 'REHEARSAL' | 'WEDDING'
  persian?: number
  groups?: string[]
  guests?: Ref[]
  steps?: Seed[]
}

const makeup = (start: string, end: string, title: string, guests: Ref[]): Seed => ({
  start,
  end,
  title,
  description: 'Everyone needs to be ready by 12:00 PM.',
  audience: 'SELECTED',
  guests,
})

const SCHEDULE: Seed[] = [
  // ---- Thursday, Dec 10 ----
  {
    date: '2026-12-10',
    start: '17:30',
    end: '17:45',
    title: 'Meeting with Angela',
    description: '- Collect cash payments\n- Collect any items we are bringing for the events',
    audience: 'SELECTED',
    guests: COUPLE,
  },
  {
    date: '2026-12-10',
    start: '17:45',
    end: '18:30',
    title: 'Wedding Rehearsal',
    description: "We'll walk through the ceremony together.",
    location: 'The Cape lobby',
    audience: 'SELECTED',
    groups: ['Rehearsal'],
    persian: 15,
  },
  {
    date: '2026-12-10',
    start: '18:30',
    end: '21:00',
    title: 'Rehearsal Dinner',
    dressCode: 'TBD',
    audience: 'GUESTS',
    rsvp: 'REHEARSAL',
    persian: 15,
    steps: [
      {
        start: '18:30',
        title: 'Cars leave for Funky Geisha',
        description: "We're arranging cars to take everyone to dinner.",
        location: 'The Cape lobby',
        audience: 'GUESTS',
        rsvp: 'REHEARSAL',
        persian: 15,
      },
      {
        start: '19:00',
        end: '21:00',
        title: 'Dinner',
        location: 'Funky Geisha Cabo',
        locationUrl: FUNKY_GEISHA,
        audience: 'GUESTS',
        rsvp: 'REHEARSAL',
      },
      {
        start: '21:00',
        title: 'Cars back',
        description: 'Cars will take everyone back from Funky Geisha.',
        audience: 'GUESTS',
        rsvp: 'REHEARSAL',
      },
    ],
  },

  // ---- Friday, Dec 11 ----
  {
    date: '2026-12-11',
    start: '16:00',
    end: '19:00',
    title: 'Welcome Boat Party',
    description:
      'We are so grateful to everyone traveling all this way to celebrate with us. Please join us for a welcome party on the water.',
    location: 'Cabo San Lucas Marina',
    dressCode: 'TBD',
    audience: 'PUBLIC',
    rsvp: 'WELCOME',
    persian: 30,
    steps: [
      makeup('12:00', '13:00', 'Hair & makeup', ['Elizabeth Caggiano']),
      makeup('13:00', '14:30', 'Hair & makeup', ['Christa Caggiano']),
      {
        start: '15:10',
        title: 'Bus pickup at The Cape and Sunrock Hotel',
        description: 'Staying somewhere else? Meet the bus at either hotel.',
        audience: 'GUESTS',
        rsvp: 'WELCOME',
        persian: 30,
      },
      {
        start: '16:00',
        end: '19:00',
        title: 'The boat leaves at 4:00 PM sharp',
        description: "It can't wait for latecomers!",
        location: 'Boat departure point',
        locationUrl: PIN,
        audience: 'GUESTS',
        rsvp: 'WELCOME',
        persian: 30,
      },
      {
        start: '19:00',
        title: 'Transportation back',
        audience: 'GUESTS',
        rsvp: 'WELCOME',
      },
    ],
  },

  // ---- Saturday, Dec 12 ----
  {
    date: '2026-12-12',
    start: '07:50',
    title: 'Getting Ready',
    description: 'Bridesmaids and friends are welcome in the bride & groom’s room all morning.',
    audience: 'GUESTS',
    rsvp: 'WEDDING',
    steps: [
      makeup('07:50', '08:40', 'Hair & makeup', ['Donna Calabrese', 'Partow Boudaie']),
      {
        start: '08:00',
        title: 'Breakfast is served',
        location: "Bride & groom's room",
        audience: 'SELECTED',
        groups: ['Bride getting ready'],
      },
      makeup('08:40', '09:30', 'Hair & makeup', ['Mary Clare Caggiano', 'Daniella Sassoon']),
      makeup('09:30', '10:20', 'Hair & makeup', ['Elizabeth Caggiano']),
      makeup('09:30', '10:20', 'Hair', ['Celine Boudaie']),
      makeup('10:20', '11:10', 'Hair', ['Ayla Pavelka']),
      makeup('10:20', '12:00', 'Hair & makeup', ['Christa Caggiano']),
      {
        start: '11:00',
        title: 'Photographer & videographer start',
        description: 'Detail photos and more.',
        location: "Christa's room",
        audience: 'SELECTED',
        groups: ['Bride getting ready'],
      },
      {
        start: '12:00',
        title: 'Lunch',
        description:
          'Hair and makeup are done. Room-service lunch:\n- Organic lettuce salad\n- Guacamole\n- Chicken Caesar wrap\n- Veggie wrap\n- Turkey sandwich',
        location: "Christa's room",
        audience: 'SELECTED',
        groups: ['Bride getting ready'],
      },
      {
        start: '12:30',
        title: 'Bride gets dressed',
        description: 'Bridesmaids and family should already be dressed.',
        audience: 'SELECTED',
        groups: ['Bride getting ready'],
      },
      {
        start: '13:20',
        title: 'Groom showered, dressed & ready',
        description: 'The photographer comes to Arya’s suite for detail photos and more.',
        location: "Arya's suite",
        audience: 'SELECTED',
        groups: ['Groom getting ready'],
      },
      {
        start: '14:00',
        title: 'First look',
        audience: 'SELECTED',
        guests: COUPLE,
      },
      {
        start: '14:10',
        title: 'Immediate family photos',
        description: 'Please be dressed and ready.',
        audience: 'SELECTED',
        groups: ['Family photos'],
        persian: 15,
      },
    ],
  },
  {
    date: '2026-12-12',
    start: '16:00',
    end: '16:50',
    title: 'Ceremony',
    location: 'The Cape',
    dressCode: 'TBD',
    audience: 'PUBLIC',
    rsvp: 'WEDDING',
    persian: 30,
    steps: [
      {
        start: '15:45',
        title: 'Guests arrive',
        description: 'Cabo Strings will be playing, with a water station by The Cape.',
        audience: 'PUBLIC',
        rsvp: 'WEDDING',
        persian: 30,
      },
      {
        start: '15:50',
        title: 'Line up for the processional',
        audience: 'SELECTED',
        groups: ['Processional'],
        persian: 15,
      },
      {
        start: '16:00',
        title: 'Ceremony begins',
        audience: 'PUBLIC',
        rsvp: 'WEDDING',
        persian: 30,
      },
      {
        start: '16:50',
        title: 'Family photos',
        description: 'Stay close by after the ceremony for family photos.',
        audience: 'SELECTED',
        groups: ['Family photos'],
      },
    ],
  },
  {
    date: '2026-12-12',
    start: '17:00',
    end: '18:00',
    title: 'Cocktail Hour',
    location: 'Firepit Terrace',
    dressCode: 'TBD',
    audience: 'PUBLIC',
    rsvp: 'WEDDING',
    steps: [
      { start: '17:30', title: 'Arya & Christa join', audience: 'PUBLIC', rsvp: 'WEDDING' },
      { start: '17:50', title: 'Guests are escorted to the reception', audience: 'PUBLIC', rsvp: 'WEDDING' },
    ],
  },
  {
    date: '2026-12-12',
    start: '18:00',
    end: '23:00',
    title: 'Reception',
    description: 'Dinner, toasts, and dancing.',
    dressCode: 'TBD',
    audience: 'PUBLIC',
    rsvp: 'WEDDING',
  },
  {
    date: '2026-12-12',
    start: '23:00',
    end: '01:00',
    title: 'After Party',
    description: 'Late-night celebration and music to keep the festivities going.',
    location: 'The Rooftop',
    audience: 'PUBLIC',
    rsvp: 'WEDDING',
  },
]

async function main() {
  const guests = await db.guest.findMany({ select: { id: true, name: true, familyId: true } })
  const missing = new Set<string>()
  const resolve = (ref: Ref): string | null => {
    const name = typeof ref === 'string' ? ref : ref.name
    let matches = guests.filter((g) => g.name.trim().toLowerCase() === name.toLowerCase())
    if (typeof ref !== 'string') {
      const anchor = guests.find((g) => g.name.toLowerCase() === ref.familyWith.toLowerCase())
      matches = matches.filter((g) => g.familyId === anchor?.familyId)
    }
    if (matches.length !== 1) {
      missing.add(`${name} (${matches.length} matches)`)
      return null
    }
    return matches[0].id
  }
  const resolveAll = (refs: Ref[] = []) => [...new Set(refs.map(resolve).filter((id): id is string => !!id))]

  const groupMembers = Object.fromEntries(Object.entries(GROUPS).map(([name, refs]) => [name, resolveAll(refs)]))
  const walk = (seeds: Seed[]): void => seeds.forEach((s) => (resolveAll(s.guests), walk(s.steps || [])))
  walk(SCHEDULE)

  for (const [name, ids] of Object.entries(groupMembers)) {
    console.log(`Group "${name}": ${ids.length} people${GROUP_RSVP[name] ? ` + everyone who RSVP'd yes to ${GROUP_RSVP[name]}` : ''}`)
  }
  console.log(missing.size ? `\nNot found, fix by hand on /admin/itinerary:\n  ${[...missing].join('\n  ')}` : '\nAll names matched.')

  if (!APPLY) {
    console.log('\nDry run. Re-run with --apply to write.')
    return
  }
  if (await db.itineraryEntry.count()) throw new Error('Itinerary entries already exist; not seeding twice.')

  const groupIds: Record<string, string> = {}
  for (const [name, ids] of Object.entries(groupMembers)) {
    const rsvpEvent = GROUP_RSVP[name] ?? null
    const group = await db.itineraryGroup.upsert({ where: { name }, create: { name, rsvpEvent }, update: {} })
    groupIds[name] = group.id
    await db.itineraryGroupMember.createMany({ data: ids.map((guestId) => ({ groupId: group.id, guestId })), skipDuplicates: true })
  }

  const create = async (s: Seed, parentId: string | null, sortOrder: number) => {
    const entry = await db.itineraryEntry.create({
      data: {
        parentId,
        date: parentId ? null : s.date,
        startTime: s.start,
        endTime: s.end ?? null,
        title: s.title,
        description: s.description ?? null,
        location: s.location ?? null,
        locationUrl: s.locationUrl ?? null,
        dressCode: s.dressCode ?? null,
        audience: s.audience,
        rsvpEvent: s.rsvp ?? null,
        persianTimeMinutes: s.persian ?? 0,
        sortOrder,
        groups: { create: (s.groups || []).map((name) => ({ groupId: groupIds[name] })) },
        guests: { create: resolveAll(s.guests).map((guestId) => ({ guestId })) },
      },
    })
    for (const [i, step] of (s.steps || []).entries()) await create(step, entry.id, i)
  }
  for (const [i, s] of SCHEDULE.entries()) await create(s, null, i)
  console.log(`\nWrote ${await db.itineraryEntry.count()} entries.`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
