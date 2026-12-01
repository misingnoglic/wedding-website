import { send } from '@vercel/queue'

export async function enqueueFaceJob(mediaId: string): Promise<void> {
  // Primary path: Vercel Queues (delivers to faces/worker.py with automatic retries)
  try {
    await send('faces', { mediaId })
    return
  } catch (err) {
    // Fallback when running locally or if Queues is unavailable: hit the private service binding directly
    const facesUrl = process.env.FACES_URL
    if (facesUrl) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (process.env.FACE_SERVICE_SECRET) {
        headers['x-face-secret'] = process.env.FACE_SERVICE_SECRET
      }
      await fetch(`${facesUrl.replace(/\/$/, '')}/process`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mediaId }),
      }).catch((e) => console.error('Fallback FACES_URL call failed:', e))
      return
    }
    console.warn('Face queue enqueue skipped (no Vercel Queue or FACES_URL configured):', err)
  }
}

export async function enqueueFaceJobs(mediaIds: string[]): Promise<void> {
  await Promise.allSettled(mediaIds.map((id) => enqueueFaceJob(id)))
}

export async function triggerGlobalRegroup(): Promise<{ ok: boolean; detail?: unknown }> {
  const facesUrl = process.env.FACES_URL
  if (!facesUrl) {
    return { ok: false, detail: 'FACES_URL not configured' }
  }
  const headers: Record<string, string> = {}
  if (process.env.FACE_SERVICE_SECRET) {
    headers['x-face-secret'] = process.env.FACE_SERVICE_SECRET
  }
  const res = await fetch(`${facesUrl.replace(/\/$/, '')}/regroup`, {
    method: 'POST',
    headers,
  })
  const detail = await res.json().catch(() => null)
  return { ok: res.ok, detail }
}
