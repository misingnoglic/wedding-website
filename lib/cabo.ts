// Cabo (SJD) constants and time-zone conversion, safe to import from client components

export const CABO_AIRPORT = 'SJD'
export const CABO_TZ = 'America/Mazatlan'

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
