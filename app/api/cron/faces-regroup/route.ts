import { NextResponse } from 'next/server'
import { isAdminSession } from '@/lib/auth'
import { triggerGlobalRegroup } from '@/lib/faceQueue'

export const maxDuration = 800

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return req.headers.get('authorization') === `Bearer ${secret}`
}

export async function GET(req: Request) {
  if (!isAuthorizedCron(req) && !(await isAdminSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const result = await triggerGlobalRegroup()
  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}
