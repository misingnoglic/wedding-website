import { NextResponse } from 'next/server'
import { getOptionalSession } from '@/lib/auth'
import { loadGridMedia, type GridSort } from '@/lib/feedData'

const VALID_GRID_SORTS: GridSort[] = [
  'posted_desc',
  'posted_asc',
  'taken_desc',
  'taken_asc',
  'people_desc',
  'people_asc',
]

export async function GET(req: Request) {
  const session = await getOptionalSession()
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const event = searchParams.get('event')
  const kindParam = searchParams.get('kind')
  const sourceParam = searchParams.get('source')
  const takenByGuestId = searchParams.get('takenBy')
  const taggedParam = searchParams.get('tagged')
  const sortParam = searchParams.get('sort')
  const cursor = searchParams.get('cursor')
  const limit = Number.parseInt(searchParams.get('limit') || '48', 10)

  const sort: GridSort = VALID_GRID_SORTS.includes(sortParam as GridSort)
    ? (sortParam as GridSort)
    : 'posted_desc'

  const taggedGuestIds = taggedParam
    ? taggedParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  const result = await loadGridMedia({
    event,
    kind: kindParam === 'photo' || kindParam === 'video' ? kindParam : null,
    source: sourceParam === 'guest' || sourceParam === 'professional' ? sourceParam : null,
    takenByGuestId,
    taggedGuestIds,
    sort,
    cursor,
    limit: Number.isNaN(limit) ? 48 : limit,
  })

  return NextResponse.json(result)
}
