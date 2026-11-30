import type { Metadata } from 'next'
import { getOptionalAuthenticatedFamily } from '@/lib/auth'
import InstallGuide from './InstallGuide'

export const metadata: Metadata = {
  title: 'Install App | Arya & Christa',
  description: 'Add Arya & Christa’s wedding website to your home screen for one-tap access and notifications.',
}

export default async function InstallPage() {
  const family = await getOptionalAuthenticatedFamily()

  return (
    <div className="w-full max-w-3xl px-4 py-8 md:py-12 mx-auto animate-fade-in">
      <div className="text-center mb-10">
        <h1 className="text-5xl md:text-7xl font-script mb-4">Install App</h1>
        <p className="text-zinc-600 font-karla text-base md:text-lg max-w-xl mx-auto leading-relaxed">
          If you&apos;d like to install this website as an app so it&apos;s available from your home screen and works offline, follow the steps below. You can always just use the link.
        </p>
      </div>

      <InstallGuide isLoggedIn={Boolean(family)} />
    </div>
  )
}
