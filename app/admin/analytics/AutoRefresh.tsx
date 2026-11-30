'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// Re-fetches the server-rendered analytics every so often while the tab is visible
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter()
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, seconds * 1000)
    return () => clearInterval(id)
  }, [router, seconds])
  return null
}
