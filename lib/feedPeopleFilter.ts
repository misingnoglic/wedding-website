import type { Prisma } from '@prisma/client'

export type PeopleMatch = 'any' | 'all'

/**
 * Lowest Face.qualityScore that counts as a clear photo of someone. Checked by eye against the
 * wedding photos: below this, people are mostly in the background, cropped or tiny. About 40% of
 * tagged faces pass.
 */
export const CLEAR_FACE_MIN_QUALITY = 0.6

export interface PeopleFilter {
  taggedGuestIds?: string[]
  /** 'any': at least one selected person is in the photo. 'all': everyone is in the same photo. */
  peopleMatch?: PeopleMatch
  /** Only count people whose face is clear in the photo. Tags added by hand have no face to score. */
  clearFacesOnly?: boolean
}

export function parsePeopleFilter(searchParams: URLSearchParams): Required<PeopleFilter> {
  return {
    taggedGuestIds: (searchParams.get('tagged') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    peopleMatch: searchParams.get('match') === 'all' ? 'all' : 'any',
    clearFacesOnly: searchParams.get('clear') === '1',
  }
}

/** Matches single photos, so 'all' never pairs up people from different photos in a post. */
export function peopleMediaWhere({
  taggedGuestIds = [],
  peopleMatch = 'any',
  clearFacesOnly = false,
}: PeopleFilter): Prisma.MediaWhereInput | null {
  if (taggedGuestIds.length === 0) return null
  const face: Prisma.TagWhereInput = clearFacesOnly
    ? { face: { is: { qualityScore: { gte: CLEAR_FACE_MIN_QUALITY }, qualityReason: null } } }
    : {}
  if (peopleMatch === 'all') {
    return { AND: taggedGuestIds.map((guestId) => ({ tags: { some: { guestId, ...face } } })) }
  }
  return { tags: { some: { guestId: { in: taggedGuestIds }, ...face } } }
}
