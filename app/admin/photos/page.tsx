import Link from 'next/link'
import { getAuthenticatedAdminViewer } from '@/lib/auth'
import { isFullAdmin } from '@/lib/adminRole'
import ReadOnlyBanner from '@/app/admin/components/ReadOnlyBanner'
import AdminPhotosClient from './AdminPhotosClient'

export default async function AdminPhotosPage() {
  const adminFamily = await getAuthenticatedAdminViewer()
  const canEdit = isFullAdmin(adminFamily.adminRole)

  return (
    <div className="w-full max-w-6xl px-4 py-8 mx-auto space-y-6">
      {!canEdit && <ReadOnlyBanner />}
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
            className="px-4 py-2 rounded-lg border border-zinc-200 bg-white text-sm font-karla text-zinc-700 hover:border-sage"
          >
            Open Photo Feed ↗
          </Link>
          <Link
            href="/admin"
            className="px-4 py-2 rounded-lg bg-black text-white text-sm font-karla hover:bg-zinc-800"
          >
            ← Admin Home
          </Link>
        </div>
      </div>

      <AdminPhotosClient canEdit={canEdit} />
    </div>
  )
}
