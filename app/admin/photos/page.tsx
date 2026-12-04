import Link from 'next/link'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { getAuthenticatedAdmin } from '@/lib/auth'
import AdminPhotosClient from './AdminPhotosClient'

export default async function AdminPhotosPage() {
  await getAuthenticatedAdmin()

  return (
    <div className="w-full max-w-6xl px-4 py-8 mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl md:text-4xl font-sans text-black">Photos &amp; Face Admin</h1>
          <p className="text-sm font-karla text-zinc-500 mt-1">
            Name face groups, seed guests ahead of time, tune cutoffs, pin posts, and moderate.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/feed"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-200 bg-white text-sm font-karla text-zinc-700 hover:border-sage transition-colors"
          >
            <span>Open Photo Feed</span>
            <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black text-white text-sm font-karla hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Admin Home</span>
          </Link>
        </div>
      </div>

      <AdminPhotosClient />
    </div>
  )
}
