// Looks up a guest's flight in airline schedule data: OAG first (airline-filed schedules, local
// times, resolves codeshares), FlightAware as the fallback and cross-check.
// Server only: reads OAG_FLIGHT_INFO_PRIMARY_KEY and FLIGHTAWARE_API_KEY.

export const CABO_AIRPORT = 'SJD'
export const CABO_TZ = 'America/Mazatlan'

export type FlightDirection = 'ARRIVAL' | 'DEPARTURE'
export type ApiSource = 'OAG' | 'FLIGHTAWARE'
export type LookupStatus = 'FOUND' | 'MISMATCH' | 'NOT_FOUND' | 'ERROR'
/** How FlightAware's answer compared with OAG's */
export type CrossCheck = 'AGREES' | 'DISAGREES' | 'NO_DATA' | 'FAILED' | 'SKIPPED'

/** One nonstop leg, all times local to its airport */
export interface FlightLeg {
  origin: string
  destination: string
  departDate: string // 'YYYY-MM-DD'
  departTime: string // 'HH:MM'
  arriveDate: string
  arriveTime: string
  operatingFlightNumber: string | null // set only when it differs from the number looked up
  raw: unknown
}

export interface LookupResult {
  status: LookupStatus
  source: ApiSource | null
  leg: FlightLeg | null
  crossCheck: CrossCheck
  note: string | null
}

type ProviderAnswer = { ok: true; legs: FlightLeg[] } | { ok: false; error: string }

/** "AA 1304" → { carrier: 'AA', number: '1304' }; null when it isn't an airline code + number */
export function splitFlightNumber(flightNumber: string) {
  const match = flightNumber.toUpperCase().replace(/\s+/g, '').match(/^([A-Z]{2,3}|[A-Z][0-9]|[0-9][A-Z])(\d{1,4})[A-Z]?$/)
  return match ? { carrier: match[1], number: String(Number(match[2])) } : null
}

const joinFlightNumber = (carrier: string, number: string | number) => `${carrier} ${Number(number)}`

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** UTC instant → wall-clock date and time in an IANA time zone */
export function utcToLocal(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

/**
 * The leg this guest is on. ARRIVAL dates are the day they land, so a red-eye that took off the
 * night before still matches; DEPARTURE dates are the day they leave Cabo.
 */
export function pickLeg(legs: FlightLeg[], direction: FlightDirection, date: string): FlightLeg | null {
  if (direction === 'DEPARTURE') {
    return legs.find((l) => l.origin === CABO_AIRPORT && l.departDate === date) ?? null
  }
  const into = legs.filter((l) => l.destination === CABO_AIRPORT)
  return into.find((l) => l.arriveDate === date) ?? into.find((l) => l.departDate === date) ?? null
}

/** Same scheduled times, ignoring which provider said so */
export const sameTimes = (a: FlightLeg, b: FlightLeg) =>
  a.departDate === b.departDate &&
  a.departTime === b.departTime &&
  a.arriveDate === b.arriveDate &&
  a.arriveTime === b.arriveTime

// --- OAG -----------------------------------------------------------------------------------------

interface OagInstance {
  carrier: { iata?: string }
  flightNumber: number
  departure: { airport: { iata: string }; date: { local: string }; time: { local: string } }
  arrival: { airport: { iata: string }; date: { local: string }; time: { local: string } }
  segmentInfo?: { numberOfStops?: number }
  codeshare?: { operatingFlight?: { code: string; serviceNumber: string } }
}

/** Nonstop legs from an OAG flight-instances response (drops the through-flight summary records) */
export function parseOag(json: unknown): FlightLeg[] {
  const data = (json as { data?: OagInstance[] })?.data ?? []
  return data
    .filter((r) => (r.segmentInfo?.numberOfStops ?? 0) === 0)
    .map((r) => {
      const op = r.codeshare?.operatingFlight
      return {
        origin: r.departure.airport.iata,
        destination: r.arrival.airport.iata,
        departDate: r.departure.date.local,
        departTime: r.departure.time.local,
        arriveDate: r.arrival.date.local,
        arriveTime: r.arrival.time.local,
        operatingFlightNumber: op ? joinFlightNumber(op.code, op.serviceNumber) : null,
        raw: r,
      }
    })
}

// --- FlightAware ---------------------------------------------------------------------------------

interface FlightAwareScheduled {
  ident_iata: string | null
  actual_ident_iata: string | null
  origin_iata: string
  destination_iata: string
  scheduled_out: string
  scheduled_in: string
}

/**
 * Legs from a FlightAware schedules response for the flight number asked about. With codeshares
 * included it returns one row per marketing number, so keep only the rows for this number.
 * `timeZones` maps every IATA code in the response to its IANA zone.
 */
export function parseFlightAware(json: unknown, flightNumber: string, timeZones: Record<string, string>): FlightLeg[] {
  const wanted = flightNumber.replace(/\s+/g, '')
  const rows = (json as { scheduled?: FlightAwareScheduled[] })?.scheduled ?? []
  return rows
    .filter((r) => r.ident_iata === wanted && timeZones[r.origin_iata] && timeZones[r.destination_iata])
    .map((r) => {
      const out = utcToLocal(r.scheduled_out, timeZones[r.origin_iata])
      const inn = utcToLocal(r.scheduled_in, timeZones[r.destination_iata])
      const op = r.actual_ident_iata ? splitFlightNumber(r.actual_ident_iata) : null
      return {
        origin: r.origin_iata,
        destination: r.destination_iata,
        departDate: out.date,
        departTime: out.time,
        arriveDate: inn.date,
        arriveTime: inn.time,
        operatingFlightNumber: op ? joinFlightNumber(op.carrier, op.number) : null,
        raw: r,
      }
    })
}

// --- HTTP ----------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * GET JSON, waiting out rate limits. OAG's 429 says how many seconds to wait; FlightAware's says
 * nothing (its personal plan allows about 10 calls a minute), so `fallbackWait` covers that.
 */
async function getJson(
  url: string,
  headers: Record<string, string>,
  fallbackWait = 10
): Promise<{ ok: true; json: unknown } | { ok: false; error: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response
    try {
      res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(20_000) })
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
    if (res.status === 429) {
      const body = await res.text()
      const seconds = Number(body.match(/in (\d+) seconds?/)?.[1] ?? res.headers.get('retry-after') ?? fallbackWait)
      await sleep((Math.min(seconds, 30) + 1) * 1000)
      continue
    }
    if (res.status === 204) return { ok: true, json: null }
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` }
    return { ok: true, json: await res.json() }
  }
  return { ok: false, error: 'Rate limited' }
}

async function askOag(flightNumber: string, date: string): Promise<ProviderAnswer> {
  const key = process.env.OAG_FLIGHT_INFO_PRIMARY_KEY
  const split = splitFlightNumber(flightNumber)
  if (!key) return { ok: false, error: 'OAG_FLIGHT_INFO_PRIMARY_KEY is not set' }
  if (!split) return { ok: true, legs: [] }
  const params = new URLSearchParams({
    DepartureDateTime: date,
    CarrierCode: split.carrier,
    FlightNumber: split.number,
    CodeType: 'IATA',
    version: 'v2',
  })
  const res = await getJson(`https://api.oag.com/flight-instances/?${params}`, { 'Subscription-Key': key })
  return res.ok ? { ok: true, legs: parseOag(res.json) } : res
}

// FlightAware's personal plan allows about 10 calls a minute: space them out instead of tripping it
const FLIGHTAWARE_SPACING_MS = 6_500
let nextFlightAwareCall = 0

async function getFlightAware(path: string, key: string) {
  const wait = nextFlightAwareCall - Date.now()
  nextFlightAwareCall = Math.max(Date.now(), nextFlightAwareCall) + FLIGHTAWARE_SPACING_MS
  if (wait > 0) await sleep(wait)
  return getJson(`https://aeroapi.flightaware.com/aeroapi${path}`, { 'x-apikey': key }, 20)
}

const timeZoneCache = new Map<string, string>([[CABO_AIRPORT, CABO_TZ]])

async function airportTimeZone(iata: string, key: string) {
  const cached = timeZoneCache.get(iata)
  if (cached) return cached
  const res = await getFlightAware(`/airports/${encodeURIComponent(iata)}`, key)
  const tz = res.ok ? (res.json as { timezone?: string } | null)?.timezone : undefined
  if (tz) timeZoneCache.set(iata, tz)
  return tz
}

/** Every leg of this flight number that takes off (UTC) between the day before `date` and the day after */
async function askFlightAware(flightNumber: string, date: string): Promise<ProviderAnswer> {
  const key = process.env.FLIGHTAWARE_API_KEY
  const split = splitFlightNumber(flightNumber)
  if (!key) return { ok: false, error: 'FLIGHTAWARE_API_KEY is not set' }
  if (!split) return { ok: true, legs: [] }
  const params = new URLSearchParams({ airline: split.carrier, flight_number: split.number, include_codeshares: 'true' })
  const res = await getFlightAware(`/schedules/${addDays(date, -1)}/${addDays(date, 2)}?${params}`, key)
  if (!res.ok) return res
  const rows = (res.json as { scheduled?: FlightAwareScheduled[] } | null)?.scheduled ?? []
  const timeZones: Record<string, string> = {}
  for (const code of new Set(rows.flatMap((r) => [r.origin_iata, r.destination_iata]))) {
    const tz = await airportTimeZone(code, key)
    if (tz) timeZones[code] = tz
  }
  return { ok: true, legs: parseFlightAware(res.json, flightNumber, timeZones) }
}

// --- Lookup --------------------------------------------------------------------------------------

/** What one provider said about the leg: found it, has no such leg, or failed to answer */
export type ProviderVerdict = { leg: FlightLeg } | { leg: null; error?: string } | 'SKIPPED'

/** Combines both providers' answers for one leg into the result stored on the Flight */
export function combineAnswers(oag: ProviderVerdict, flightAware: ProviderVerdict): LookupResult {
  const leg = (v: ProviderVerdict) => (v === 'SKIPPED' ? null : v.leg)
  const error = (v: ProviderVerdict) => (v !== 'SKIPPED' && !v.leg ? v.error : undefined)
  const oagLeg = leg(oag)
  const faLeg = leg(flightAware)
  const oagError = error(oag)
  const faError = error(flightAware)

  if (oagLeg) {
    if (faLeg && !sameTimes(oagLeg, faLeg)) {
      return {
        status: 'MISMATCH',
        source: 'OAG',
        leg: oagLeg,
        crossCheck: 'DISAGREES',
        note: `FlightAware has ${faLeg.departTime} → ${faLeg.arriveTime}`,
      }
    }
    const crossCheck: CrossCheck =
      flightAware === 'SKIPPED' ? 'SKIPPED' : faLeg ? 'AGREES' : faError ? 'FAILED' : 'NO_DATA'
    return { status: 'FOUND', source: 'OAG', leg: oagLeg, crossCheck, note: faError ? `FlightAware: ${faError}` : null }
  }
  if (faLeg) {
    return { status: 'FOUND', source: 'FLIGHTAWARE', leg: faLeg, crossCheck: 'SKIPPED', note: oagError ? `OAG: ${oagError}` : 'Not in OAG' }
  }
  const errors = [oagError && `OAG: ${oagError}`, faError && `FlightAware: ${faError}`].filter(Boolean)
  if (errors.length) return { status: 'ERROR', source: null, leg: null, crossCheck: 'SKIPPED', note: errors.join('; ') }
  return { status: 'NOT_FOUND', source: null, leg: null, crossCheck: 'SKIPPED', note: null }
}

/**
 * Looks up the leg a guest flying `flightNumber` on `date` is on (into Cabo for ARRIVAL, out of it
 * for DEPARTURE). FlightAware is asked too unless `crossCheck` is off and OAG found it.
 */
export async function lookupFlight(
  flightNumber: string,
  date: string,
  direction: FlightDirection,
  { crossCheck = true } = {}
): Promise<LookupResult> {
  let oag = await askOag(flightNumber, date)
  let oagLeg = oag.ok ? pickLeg(oag.legs, direction, date) : null
  if (oag.ok && !oagLeg && direction === 'ARRIVAL') {
    // Red-eye: OAG is keyed by takeoff date, the guest gave the landing date
    oag = await askOag(flightNumber, addDays(date, -1))
    oagLeg = oag.ok ? pickLeg(oag.legs, direction, date) : null
  }
  const oagVerdict: ProviderVerdict = oag.ok ? { leg: oagLeg } : { leg: null, error: oag.error }

  let faVerdict: ProviderVerdict = 'SKIPPED'
  if (crossCheck || !oagLeg) {
    const fa = await askFlightAware(flightNumber, date)
    faVerdict = fa.ok ? { leg: pickLeg(fa.legs, direction, date) } : { leg: null, error: fa.error }
  }

  return combineAnswers(oagVerdict, faVerdict)
}
