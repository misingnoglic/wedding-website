'use client'

import { useRouter } from 'next/navigation'
import { PREVIEW_DECLINED, PREVIEW_LOGGED_OUT } from '@/lib/itinerary'

export default function ViewAsPicker({ families, current }: { families: { id: string; name: string }[]; current: string }) {
    const router = useRouter()
    return (
        <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs uppercase tracking-wider text-zinc-500">View as</span>
            <select
                value={current}
                onChange={(e) => router.push(e.target.value ? `/itinerary?as=${e.target.value}` : '/itinerary')}
                className="max-w-56 px-2 py-1.5 bg-white border border-zinc-200 rounded-sm text-sm text-black outline-none focus:border-sage"
            >
                <option value="">Admin (everything)</option>
                <option value={PREVIEW_LOGGED_OUT}>Logged out</option>
                <option value={PREVIEW_DECLINED}>Declined</option>
                {families.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.name}
                    </option>
                ))}
            </select>
        </label>
    )
}
