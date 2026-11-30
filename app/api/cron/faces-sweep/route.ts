import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAdminSession } from '@/lib/auth'
import { enqueueFaceJobs } from '@/lib/faceQueue'

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return req.headers.get('authorization') === `Bearer ${secret}`
}

export async function GET(req: Request) {
  if (!isAuthorizedCron(req) && !(await isAdminSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000)

  // Reset stalled processing jobs (>10 min old) back to waiting
  await db.media.updateMany({
    where: {
      faceStatus: 'processing',
      updatedAt: { lt: tenMinutesAgo },
      faceAttempts: { lt: 3 },
    },
    data: { faceStatus: 'waiting' },
  })

  const waiting = await db.media.findMany({
    where: {
      faceStatus: 'waiting',
      kind: { in: ['photo', 'profile', 'seed'] },
      updatedAt: { lt: new Date(Date.now() - 60 * 1000) },
    },
    select: { id: true },
    take: 100,
    orderBy: { createdAt: 'asc' },
  })

  if (waiting.length > 0) {
    await enqueueFaceJobs(waiting.map((m) => m.id))
  }

  return NextResponse.json({ requeued: waiting.length })
}
