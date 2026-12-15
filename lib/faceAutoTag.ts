import { db } from '@/lib/db'

const DEFAULT_AUTO_TAG_CUTOFF = 0.52
const DEFAULT_CONFIRMATIONS_NEEDED = 3
const SECOND_BEST_MARGIN = 0.06

interface CandidateRow {
  faceId: string
  mediaId: string
  dist: number
  otherDist: number | null
}

/**
 * Retroactively auto-tag older untagged photo faces that match a guest's confirmed
 * FaceGroup centroid, using the same cutoff, confirmation count, second-best margin,
 * decline, and best-match-first-per-photo rules as the Python face worker.
 */
export async function backfillAutoTagsForGuest(guestId: string): Promise<number> {
  const [settings, group] = await Promise.all([
    db.faceSettings.findUnique({ where: { id: 'default' } }),
    db.faceGroup.findFirst({
      where: { guestId, kind: 'person' },
      orderBy: { confirmedCount: 'desc' },
      select: { id: true, confirmedCount: true },
    }),
  ])

  const autoTagCutoff = settings?.autoTagCutoff ?? DEFAULT_AUTO_TAG_CUTOFF
  const confirmationsNeeded = settings?.confirmationsNeeded ?? DEFAULT_CONFIRMATIONS_NEEDED

  if (!group || group.confirmedCount < confirmationsNeeded) {
    return 0
  }

  const candidates = await db.$queryRaw<CandidateRow[]>`
    WITH target AS (
      SELECT id, "confirmedCentroid" AS centroid
      FROM "FaceGroup"
      WHERE id = ${group.id} AND "confirmedCentroid" IS NOT NULL
    )
    SELECT
      f.id AS "faceId",
      f."mediaId" AS "mediaId",
      (f.embedding <=> target.centroid)::float8 AS dist,
      other."otherDist" AS "otherDist"
    FROM "Face" f
    CROSS JOIN target
    INNER JOIN "Media" m ON m.id = f."mediaId"
    LEFT JOIN LATERAL (
      SELECT MIN(COALESCE(fg."confirmedCentroid", fg.centroid) <=> f.embedding)::float8 AS "otherDist"
      FROM "FaceGroup" fg
      WHERE fg.kind = 'person'
        AND fg."guestId" IS NOT NULL
        AND fg."guestId" <> ${guestId}
        AND COALESCE(fg."confirmedCentroid", fg.centroid) IS NOT NULL
    ) other ON true
    WHERE m.kind = 'photo'
      AND f."isLocked" = false
      AND f.state <> 'dismissed'
      AND f.embedding IS NOT NULL
      AND (f.embedding <=> target.centroid) < ${autoTagCutoff}
      AND NOT EXISTS (SELECT 1 FROM "Tag" t WHERE t."faceId" = f.id)
      AND NOT EXISTS (SELECT 1 FROM "Tag" t WHERE t."mediaId" = f."mediaId" AND t."guestId" = ${guestId})
      AND NOT EXISTS (SELECT 1 FROM "FaceDecline" d WHERE d."faceId" = f.id AND d."guestId" = ${guestId})
    ORDER BY dist ASC
  `

  const claimedMediaIds = new Set<string>()
  const toCreate: Array<{
    mediaId: string
    guestId: string
    faceId: string
    source: string
  }> = []

  for (const row of candidates) {
    if (claimedMediaIds.has(row.mediaId)) continue
    if (row.otherDist !== null && row.otherDist - row.dist < SECOND_BEST_MARGIN) continue
    claimedMediaIds.add(row.mediaId)
    toCreate.push({
      mediaId: row.mediaId,
      guestId,
      faceId: row.faceId,
      source: 'auto',
    })
  }

  if (toCreate.length === 0) {
    return 0
  }

  const created = await db.tag.createMany({
    data: toCreate,
    skipDuplicates: true,
  })
  return created.count
}
