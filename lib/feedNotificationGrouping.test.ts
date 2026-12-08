import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatActorSummary,
  groupNotifications,
  type RawNotificationRecord,
} from './feedNotificationGrouping'

function makeRec(
  overrides: Partial<RawNotificationRecord> & Pick<RawNotificationRecord, 'id' | 'kind'>
): RawNotificationRecord {
  return {
    postId: 'post-1',
    mediaId: null,
    commentId: null,
    actor: { id: 'g1', name: 'Sarah', profileThumbUrl: null },
    recipientGuestId: 'owner',
    recipientGuestName: 'Arya',
    message: null,
    postCaption: 'Sunset in Cabo',
    postHasMedia: true,
    postThumbUrl: 'https://example.com/thumb.jpg',
    isUnread: true,
    createdAt: '2026-12-12T20:00:00.000Z',
    ...overrides,
  }
}

describe('formatActorSummary', () => {
  it('formats 0, 1, 2, 3, and 4+ actors naturally', () => {
    assert.equal(formatActorSummary([]), 'Someone')
    assert.equal(
      formatActorSummary([{ id: '1', name: 'Sarah', profileThumbUrl: null }]),
      'Sarah'
    )
    assert.equal(
      formatActorSummary([
        { id: '1', name: 'Sarah', profileThumbUrl: null },
        { id: '2', name: 'Mike', profileThumbUrl: null },
      ]),
      'Sarah and Mike'
    )
    assert.equal(
      formatActorSummary([
        { id: '1', name: 'Sarah', profileThumbUrl: null },
        { id: '2', name: 'Mike', profileThumbUrl: null },
        { id: '3', name: 'Maya', profileThumbUrl: null },
      ]),
      'Sarah, Mike, and 1 other'
    )
    assert.equal(
      formatActorSummary([
        { id: '1', name: 'Sarah', profileThumbUrl: null },
        { id: '2', name: 'Mike', profileThumbUrl: null },
        { id: '3', name: 'Maya', profileThumbUrl: null },
        { id: '4', name: 'Alex', profileThumbUrl: null },
      ]),
      'Sarah, Mike, and 2 others'
    )
  })
})

describe('groupNotifications', () => {
  it('collapses unread likes on the same post into one group, newest actor first', () => {
    const groups = groupNotifications([
      makeRec({
        id: 'n1',
        kind: 'like',
        actor: { id: 'g1', name: 'Sarah', profileThumbUrl: null },
        createdAt: '2026-12-12T20:00:00.000Z',
      }),
      makeRec({
        id: 'n2',
        kind: 'like',
        actor: { id: 'g2', name: 'Mike', profileThumbUrl: null },
        createdAt: '2026-12-12T20:05:00.000Z',
      }),
      makeRec({
        id: 'n3',
        kind: 'like',
        actor: { id: 'g3', name: 'Maya', profileThumbUrl: null },
        createdAt: '2026-12-12T20:10:00.000Z',
      }),
    ])

    assert.equal(groups.length, 1)
    assert.equal(groups[0].count, 3)
    assert.deepEqual(
      groups[0].actors.map((a) => a.name),
      ['Maya', 'Mike', 'Sarah']
    )
    assert.equal(groups[0].latestAt, '2026-12-12T20:10:00.000Z')
    assert.equal(groups[0].isUnread, true)
  })

  it('keeps unread and read likes on the same post separate', () => {
    const groups = groupNotifications([
      makeRec({
        id: 'n1',
        kind: 'like',
        isUnread: false,
        actor: { id: 'g1', name: 'Sarah', profileThumbUrl: null },
        createdAt: '2026-12-12T18:00:00.000Z',
      }),
      makeRec({
        id: 'n2',
        kind: 'like',
        isUnread: true,
        actor: { id: 'g2', name: 'Mike', profileThumbUrl: null },
        createdAt: '2026-12-12T20:00:00.000Z',
      }),
    ])

    assert.equal(groups.length, 2)
    assert.equal(groups[0].isUnread, true)
    assert.equal(groups[1].isUnread, false)
  })

  it('keeps individual comments ungrouped so every comment preview is shown', () => {
    const groups = groupNotifications([
      makeRec({
        id: 'c1',
        kind: 'comment',
        commentId: 'cm1',
        message: 'Love this!',
        actor: { id: 'g1', name: 'Sarah', profileThumbUrl: null },
        createdAt: '2026-12-12T20:00:00.000Z',
      }),
      makeRec({
        id: 'c2',
        kind: 'comment',
        commentId: 'cm2',
        message: 'Such a great shot!',
        actor: { id: 'g2', name: 'Mike', profileThumbUrl: null },
        createdAt: '2026-12-12T20:01:00.000Z',
      }),
    ])

    assert.equal(groups.length, 2)
    assert.equal(groups[0].commentPreview, 'Such a great shot!')
    assert.equal(groups[1].commentPreview, 'Love this!')
  })

  it('groups multiple tags on the same post and deduplicates the tagger', () => {
    const groups = groupNotifications([
      makeRec({
        id: 't1',
        kind: 'tagged',
        mediaId: 'm1',
        actor: { id: 'g1', name: 'Christa', profileThumbUrl: null },
        createdAt: '2026-12-12T20:00:00.000Z',
      }),
      makeRec({
        id: 't2',
        kind: 'tagged',
        mediaId: 'm2',
        actor: { id: 'g1', name: 'Christa', profileThumbUrl: null },
        createdAt: '2026-12-12T20:01:00.000Z',
      }),
    ])

    assert.equal(groups.length, 1)
    assert.equal(groups[0].count, 2)
    assert.equal(groups[0].actors.length, 1)
    assert.equal(groups[0].actors[0].name, 'Christa')
  })
})
