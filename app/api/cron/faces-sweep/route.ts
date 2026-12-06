import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAdminSession } from '@/lib/auth'
import { enqueueFaceJobs } from '@/lib/faceQueue'

export const maxDuration = 300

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

  // Permanently fail stalled processing jobs that already exhausted 3 attempts
  const failedStalled = await db.media.updateMany({
    where: {
      faceStatus: 'processing',
      updatedAt: { lt: tenMinutesAgo },
      faceAttempts: { gte: 3 },
    },
    data: {
      faceStatus: 'failed',
      faceLastError: 'Worker timed out or terminated before completing after 3 attempts',
    },
  })

  // Find stalled processing jobs (<3 attempts), reset to waiting, and enqueue in this same run
  const stalledToRetry = await db.media.findMany({
    where: {
      faceStatus: 'processing',
      updatedAt: { lt: tenMinutesAgo },
      faceAttempts: { lt: 3 },
    },
    select: { id: true },
    take: 100,
    orderBy: { createdAt: 'asc' },
  })
  const stalledIds = stalledToRetry.map((m) => m.id)
  if (stalledIds.length > 0) {
    await db.media.updateMany({
      where: { id: { in: stalledIds } },
      data: { faceStatus: 'waiting' },
    })
  }

  const waiting = await db.media.findMany({
    where: {
      faceStatus: 'waiting',
      kind: { in: ['photo', 'profile', 'seed'] },
      updatedAt: { lt: new Date(Date.now() - 60 * 1000) },
      ...(stalledIds.length > 0 ? { id: { notIn: stalledIds } } : {}),
    },
    select: { id: true },
    take: Math.max(0, 100 - stalledIds.length),
    orderBy: { createdAt: 'asc' },
  })

  const toEnqueue = [...stalledIds, ...waiting.map((m) => m.id)]
  if (toEnqueue.length > 0) {
    await enqueueFaceJobs(toEnqueue)
  }

  return NextResponse.json({
    requeued: toEnqueue.length,
    retriedStalled: stalledIds.length,
    failedStalled: failedStalled.count,
  })
}
