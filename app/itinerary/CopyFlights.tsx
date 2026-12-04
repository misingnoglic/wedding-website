'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { copyGuestFlights } from '@/app/actions/flights'

/** "Ben, same flights as Amy?" on the itinerary's missing-flights card, with a button per guest to copy from */
export default function CopyFlights({ guestId, question, sources }: { guestId: string; question: string; sources: { id: string; label: string }[] }) {
    const [error, setError] = useState<string>()
    const [pending, startTransition] = useTransition()

    const copy = (sourceId: string) => {
        setError(undefined)
        startTransition(async () => {
            const result = await copyGuestFlights(sourceId, guestId)
            if (result.error) {
                setError(result.error)
                toast.error(result.error)
            } else {
                toast.success('Flight details copied')
            }
        })
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className="text-black">{question}</span>
            {sources.map((s) => (
                <button
                    key={s.id}
                    type="button"
                    disabled={pending}
                    onClick={() => copy(s.id)}
                    className="px-3 py-1.5 rounded-sm bg-white border border-zinc-200 text-zinc-700 text-xs font-sans uppercase tracking-wider hover:bg-zinc-100 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {s.label}
                </button>
            ))}
            {error && <span className="w-full text-red-700">{error}</span>}
        </div>
    )
}
