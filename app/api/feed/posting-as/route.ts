import { NextResponse } from 'next/server'
import { setSessionGuest } from '@/lib/auth'

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { guestId?: string } | null
  if (!body?.guestId || typeof body.guestId !== 'string') {
    return NextResponse.json({ error: 'Missing guestId' }, { status: 400 })
  }

  const result = await setSessionGuest(body.guestId)
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
