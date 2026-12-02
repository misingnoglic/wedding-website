'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useDetectedDevice, useInstallState } from '@/lib/installPromptStore'
import { checkPushSubscription, subscribeToPush } from '@/lib/pushClient'

type Push = 'offer' | 'subscribing' | 'subscribed' | null

/**
 * The bottom of a guest's itinerary: installing the app (unless it's running as the app), and
 * subscribing to notifications where the browser can (not iPhones in the browser, which need the app)
 */
export default function AppLinks() {
    const { isStandalone } = useInstallState()
    const device = useDetectedDevice()
    const [push, setPush] = useState<Push>(null)

    useEffect(() => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission === 'denied') return
        checkPushSubscription().then((sub) => {
            if (!sub) setPush('offer')
        })
    }, [])

    const subscribe = async () => {
        setPush('subscribing')
        const sub = await subscribeToPush()
        setPush(sub ? 'subscribed' : Notification.permission === 'denied' ? null : 'offer')
    }

    const showPush = push && !(device?.isIOS && !isStandalone)
    if (isStandalone && !showPush) return null

    return (
        <div className="w-full max-w-2xl mt-16 pt-6 border-t border-zinc-100 flex flex-col items-center gap-4 font-karla text-sm text-zinc-500">
            {!isStandalone && (
                <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                    Get the app to keep your schedule on your phone, even without signal.
                    <Link
                        href="/install"
                        className="px-3 py-1.5 rounded-sm border border-zinc-300 text-xs font-sans uppercase tracking-wider text-black hover:border-sage hover:text-sage transition-colors"
                    >
                        Get the app
                    </Link>
                </p>
            )}
            {showPush &&
                (push === 'subscribed' ? (
                    <p>You&apos;ll get a notification if anything changes.</p>
                ) : (
                    <button
                        type="button"
                        onClick={subscribe}
                        disabled={push === 'subscribing'}
                        className="underline underline-offset-4 hover:text-sage transition-colors cursor-pointer disabled:opacity-50"
                    >
                        🔔 Get notified about schedule changes
                    </button>
                ))}
        </div>
    )
}
