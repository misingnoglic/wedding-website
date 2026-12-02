import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAdminSession } from '@/lib/auth'
import { sendFamilyPushNotification } from '@/lib/push'
import { sendSms } from '@/lib/sms'

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return req.headers.get('authorization') === `Bearer ${secret}`
}

export async function GET(req: Request) {
  if (!isAuthorizedCron(req) && !(await isAdminSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const pending = await db.notificationQueue.findMany({
    where: {
      OR: [{ sentPushAt: null }, { sentSmsAt: null }],
    },
    include: {
      family: {
        select: {
          id: true,
          name: true,
          notifyPushEnabled: true,
          notifySmsEnabled: true,
          notifyTags: true,
          notifyComments: true,
          notifyAnnouncements: true,
          guests: { select: { phoneNumber: true }, orderBy: { createdAt: 'asc' } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
    take: 500,
  })

  const byFamily = new Map<string, typeof pending>()
  for (const item of pending) {
    const arr = byFamily.get(item.familyId) ?? []
    arr.push(item)
    byFamily.set(item.familyId, arr)
  }

  let pushSent = 0
  let smsSent = 0
  const now = new Date()

  for (const [familyId, items] of byFamily) {
    const family = items[0].family

    const allowed = items.filter((item) => {
      if (item.kind === 'tagged') return family.notifyTags
      if (item.kind === 'comment') return family.notifyComments
      if (item.kind === 'announcement') return family.notifyAnnouncements
      return true
    })

    const tagCount = allowed.filter((i) => i.kind === 'tagged').length
    const commentCount = allowed.filter((i) => i.kind === 'comment').length
    const announcement = allowed.find((i) => i.kind === 'announcement')?.message ?? null

    const parts: string[] = []
    if (announcement) parts.push(announcement)
    if (tagCount > 0) parts.push(`You're in ${tagCount} new wedding photo${tagCount === 1 ? '' : 's'}!`)
    if (commentCount > 0) parts.push(`${commentCount} new comment${commentCount === 1 ? '' : 's'} on your posts.`)

    const digestText = parts.join(' ')
    const ids = items.map((i) => i.id)

    if (digestText && family.notifyPushEnabled && items.some((i) => !i.sentPushAt)) {
      const sent = await sendFamilyPushNotification(
        familyId,
        'Arya & Christa Photo Feed',
        digestText,
        '/feed'
      )
      if (sent > 0) pushSent++
    }

    if (digestText && family.notifySmsEnabled && items.some((i) => !i.sentSmsAt)) {
      const phone = family.guests.find((g) => g.phoneNumber)?.phoneNumber
      if (phone) {
        const res = await sendSms({
          to: phone,
          body: `${digestText} View them at https://www.aryachrista.wedding/feed`,
          sentByName: 'Photo Feed Digest',
        })
        if (res.success) smsSent++
      }
    }

    await db.notificationQueue.updateMany({
      where: { id: { in: ids } },
      data: { sentPushAt: now, sentSmsAt: now },
    })
  }

  return NextResponse.json({ families: byFamily.size, pushSent, smsSent })
}
