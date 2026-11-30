export type WeddingEvent = 'WELCOME' | 'REHEARSAL' | 'WEDDING' | 'OTHER'

export const WEDDING_EVENTS: Array<{ id: WeddingEvent; label: string }> = [
  { id: 'WELCOME', label: 'Welcome Party' },
  { id: 'REHEARSAL', label: 'Rehearsal Dinner' },
  { id: 'WEDDING', label: 'Wedding Day' },
  { id: 'OTHER', label: 'Weekend Moments' },
]

export function eventLabel(event: string | null | undefined): string {
  const match = WEDDING_EVENTS.find((e) => e.id === event)
  return match ? match.label : 'Weekend Moments'
}

export function isWeddingEvent(value: string | null | undefined): value is WeddingEvent {
  return value === 'WELCOME' || value === 'REHEARSAL' || value === 'WEDDING' || value === 'OTHER'
}

// Guess the wedding event from a photo's timestamp in Cabo San Lucas local time (UTC-7, MST).
// Dec 10, 2026: Welcome Party
// Dec 11, 2026: Rehearsal Dinner
// Dec 12, 2026 (through 4 AM Dec 13 for the after-party): Wedding Day
export function guessWeddingEvent(takenAt: Date | string | null | undefined): WeddingEvent {
  if (!takenAt) return 'OTHER'
  const date = typeof takenAt === 'string' ? new Date(takenAt) : takenAt
  if (Number.isNaN(date.getTime())) return 'OTHER'

  // Shift UTC to Cabo local time (UTC-7, no DST in December)
  const caboMs = date.getTime() - 7 * 60 * 60 * 1000
  const cabo = new Date(caboMs)
  const year = cabo.getUTCFullYear()
  const month = cabo.getUTCMonth() + 1 // 1-12
  const day = cabo.getUTCDate()
  const hour = cabo.getUTCHours()

  if (year !== 2026 || month !== 12) return 'OTHER'
  if (day === 10) return 'WELCOME'
  if (day === 11) return 'REHEARSAL'
  if (day === 12 || (day === 13 && hour < 5)) return 'WEDDING'
  return 'OTHER'
}

export function inferExtensionFromMimeOrName(mimeType: string | null | undefined, filename: string | null | undefined): string {
  const mime = (mimeType || '').toLowerCase()
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/heic' || mime === 'image/heif') return 'heic'
  if (mime === 'video/quicktime') return 'mov'
  if (mime === 'video/mp4') return 'mp4'

  const ext = (filename || '').split('.').pop()?.toLowerCase()
  if (ext && /^[a-z0-9]{2,5}$/.test(ext)) return ext === 'jpeg' ? 'jpg' : ext
  return 'jpg'
}
