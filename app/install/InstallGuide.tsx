'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  defaultGuideTabFor,
  type GuideTab,
} from '@/lib/installDevice'
import {
  triggerNativeInstall,
  useDetectedDevice,
  useInstallState,
} from '@/lib/installPromptStore'
import { checkPushSubscription, subscribeToPush } from '@/lib/pushClient'

type PushStatus = 'checking' | 'enabled' | 'ready' | 'blocked' | 'unsupported'

const GUIDE_TABS: Array<{ id: GuideTab; label: string }> = [
  { id: 'ios', label: 'iPhone & iPad' },
  { id: 'android', label: 'Android' },
  { id: 'desktop-chromium', label: 'Chrome & Edge' },
  { id: 'desktop-mac-safari', label: 'Safari on Mac' },
]

export default function InstallGuide({ isLoggedIn }: { isLoggedIn: boolean }) {
  const { isStandalone, deferredPrompt } = useInstallState()
  const device = useDetectedDevice()
  const [manualTab, setManualTab] = useState<GuideTab | null>(null)
  const [showOtherDevices, setShowOtherDevices] = useState(false)
  const [copied, setCopied] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [pushStatus, setPushStatus] = useState<PushStatus>('checking')
  const [enablingPush, setEnablingPush] = useState(false)

  const selectedTab: GuideTab = manualTab ?? (device ? defaultGuideTabFor(device) : 'ios')

  useEffect(() => {
    if (!isStandalone) return
    let cancelled = false

    async function loadPushState() {
      if (
        typeof window === 'undefined' ||
        !('Notification' in window) ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window)
      ) {
        if (!cancelled) setPushStatus('unsupported')
        return
      }
      if (Notification.permission === 'denied') {
        if (!cancelled) setPushStatus('blocked')
        return
      }
      const sub = await checkPushSubscription()
      if (!cancelled) {
        setPushStatus(sub ? 'enabled' : 'ready')
      }
    }

    loadPushState()
    return () => {
      cancelled = true
    }
  }, [isStandalone])

  async function handleCopyLink() {
    const url = typeof window !== 'undefined' ? window.location.origin + '/install' : ''
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      // Fallback for restricted in-app webviews
      const input = document.createElement('input')
      input.value = url
      document.body.appendChild(input)
      input.select()
      try {
        document.execCommand('copy')
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2500)
      } finally {
        document.body.removeChild(input)
      }
    }
  }

  async function handleNativeInstall() {
    setInstalling(true)
    try {
      await triggerNativeInstall()
    } finally {
      setInstalling(false)
    }
  }

  async function handleTurnOnNotifications() {
    setEnablingPush(true)
    try {
      const sub = await subscribeToPush()
      if (sub) {
        setPushStatus('enabled')
      } else if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied') {
        setPushStatus('blocked')
      }
    } finally {
      setEnablingPush(false)
    }
  }

  // Already installed (opened from the home screen / dock icon)
  if (isStandalone) {
    return (
      <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 md:p-10 border border-zinc-200/80 shadow-sm text-center space-y-6">
        <div className="mx-auto w-14 h-14 rounded-full bg-sage/15 text-sage flex items-center justify-center">
          <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl md:text-3xl font-sans text-black">You&apos;re all set</h2>
          <p className="text-zinc-600 font-karla max-w-md mx-auto">
            Arya &amp; Christa&apos;s wedding app is installed on this device.
          </p>
        </div>

        <div className="pt-2">
          {!isLoggedIn ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-500 font-karla">
                Log in with your family code to turn on notifications on this device.
              </p>
              <Link
                href="/login?redirect=/install"
                className="inline-flex items-center justify-center px-6 py-3 bg-black text-white rounded-lg font-karla font-medium hover:bg-zinc-800 transition-colors"
              >
                Log in to enable notifications
              </Link>
            </div>
          ) : pushStatus === 'checking' ? (
            <p className="text-sm text-zinc-400 font-karla">Checking notification status...</p>
          ) : pushStatus === 'enabled' ? (
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-sage/15 text-sage font-karla text-sm font-medium">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Notifications are on for this device
              </div>
              <div>
                <Link href="/account" className="text-sm text-sage hover:underline font-karla">
                  Manage settings in Account
                </Link>
              </div>
            </div>
          ) : pushStatus === 'blocked' ? (
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 text-left max-w-md mx-auto space-y-1">
              <p className="text-sm font-karla font-semibold text-black">Notifications are blocked on this device</p>
              <p className="text-sm font-karla text-zinc-600">
                Open your phone&apos;s Settings → Notifications → Arya &amp; Christa and turn on Allow Notifications.
              </p>
            </div>
          ) : pushStatus === 'unsupported' ? (
            <p className="text-sm text-zinc-500 font-karla">
              This browser doesn&apos;t support push notifications.
            </p>
          ) : (
            <button
              type="button"
              onClick={handleTurnOnNotifications}
              disabled={enablingPush}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-black text-white rounded-lg font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                />
              </svg>
              {enablingPush ? 'Turning on...' : 'Turn on notifications'}
            </button>
          )}
        </div>
      </div>
    )
  }

  const isInApp = device?.platform === 'in-app'
  const recommendedBrowser = device?.isAndroid ? 'Chrome' : 'Safari'

  return (
    <div className="space-y-8">
      {/* In-app browser blocker */}
      {isInApp && !showOtherDevices && (
        <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 md:p-8 border border-amber-200 shadow-sm space-y-5">
          <div className="space-y-2">
            <span className="inline-block text-xs font-karla uppercase tracking-widest text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
              Open in {recommendedBrowser} first
            </span>
            <h2 className="text-2xl font-sans text-black">
              {device.inAppName
                ? `You're viewing this inside ${device.inAppName}`
                : "You're inside another app's browser"}
            </h2>
            <p className="text-zinc-600 font-karla leading-relaxed">
              Built-in browsers can&apos;t install apps to your home screen. Open this page in{' '}
              <strong className="text-black">{recommendedBrowser}</strong> instead — tap the menu or compass icon in the corner, or copy the link below and paste it into {recommendedBrowser}.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-black text-white rounded-lg font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <svg className="w-5 h-5 text-sage" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Link copied — paste in {recommendedBrowser}
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
                Copy link
              </>
            )}
          </button>
        </div>
      )}

      {/* Main device guide (hidden only when in-app blocker is the primary view and user hasn't opened other devices) */}
      {(!isInApp || showOtherDevices) && (
        <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 md:p-8 border border-zinc-200/80 shadow-sm space-y-6">
          {showOtherDevices && (
            <div className="flex flex-wrap gap-2 pb-4 border-b border-zinc-200">
              {GUIDE_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setManualTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-karla transition-colors cursor-pointer ${
                    selectedTab === tab.id
                      ? 'bg-black text-white'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {selectedTab === 'ios' && (
            <IOSGuide
              isNonSafari={Boolean(device?.isIOSNonSafari && !showOtherDevices)}
              iosMajorVersion={device?.iosMajorVersion ?? null}
            />
          )}

          {selectedTab === 'android' && (
            <AndroidGuide
              canPrompt={Boolean(deferredPrompt)}
              installing={installing}
              onInstall={handleNativeInstall}
            />
          )}

          {selectedTab === 'desktop-chromium' && (
            <DesktopChromiumGuide
              canPrompt={Boolean(deferredPrompt)}
              installing={installing}
              onInstall={handleNativeInstall}
            />
          )}

          {selectedTab === 'desktop-mac-safari' && <DesktopMacSafariGuide />}

          {device?.platform === 'desktop-other' && !showOtherDevices && (
            <p className="text-sm text-zinc-500 font-karla pt-2 border-t border-zinc-100">
              Tip: Firefox on desktop doesn&apos;t support installing web apps — open this page in Chrome, Edge, or Safari on Mac.
            </p>
          )}
        </div>
      )}

      {/* Switcher to view instructions for another device */}
      <div className="text-center">
        <button
          type="button"
          onClick={() => setShowOtherDevices((v) => !v)}
          className="text-sm font-karla text-zinc-500 hover:text-black underline underline-offset-4 transition-colors cursor-pointer"
        >
          {showOtherDevices ? 'Hide other devices' : 'Show steps for another device'}
        </button>
      </div>
    </div>
  )
}

function IOSGuide({
  isNonSafari,
  iosMajorVersion,
}: {
  isNonSafari: boolean
  iosMajorVersion: number | null
}) {
  const detectedStyle: 'ios26' | 'legacy' =
    iosMajorVersion !== null && iosMajorVersion < 26 ? 'legacy' : 'ios26'
  const [manualStyle, setManualStyle] = useState<'ios26' | 'legacy' | null>(null)
  const style = manualStyle ?? detectedStyle

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-sans text-black">iPhone &amp; iPad</h2>
          <p className="text-sm text-zinc-500 font-karla mt-1">
            {isNonSafari
              ? 'Works best in Safari (in Chrome on iPhone, tap the Share icon in the top-right address bar).'
              : 'Takes about 10 seconds in Safari.'}
          </p>
        </div>

        <div className="inline-flex self-start rounded-full bg-zinc-100 p-0.5 text-xs font-karla">
          <button
            type="button"
            onClick={() => setManualStyle('ios26')}
            className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
              style === 'ios26' ? 'bg-white text-black shadow-xs font-medium' : 'text-zinc-500 hover:text-black'
            }`}
          >
            iOS 26
          </button>
          <button
            type="button"
            onClick={() => setManualStyle('legacy')}
            className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
              style === 'legacy' ? 'bg-white text-black shadow-xs font-medium' : 'text-zinc-500 hover:text-black'
            }`}
          >
            iOS 18 &amp; earlier
          </button>
        </div>
      </div>

      {style === 'ios26' ? (
        <ol className="space-y-5">
          <StepRow
            number={1}
            title="Tap the three lines (≡), then Share"
            description="Tap the three lines on the left side of the bottom address bar, then tap Share."
            illustration={<IOS26ShareIllustration />}
          />
          <StepRow
            number={2}
            title="Tap Add to Home Screen"
            description="Tap View More (⌄) if you don’t see it right away, then scroll down and tap Add to Home Screen."
            illustration={<IOSAddToHomeIllustration />}
          />
          <StepRow
            number={3}
            title="Tap Add"
            description="Leave Open as Web App turned on, tap Add in the top right, then open A & C Wedding from your home screen."
            illustration={<IOSHomeIconIllustration />}
          />
        </ol>
      ) : (
        <ol className="space-y-5">
          <StepRow
            number={1}
            title="Tap the Share button"
            description="Tap the square-with-arrow Share icon at the bottom of Safari (or top-right on iPad)."
            illustration={<IOSLegacyShareIllustration />}
          />
          <StepRow
            number={2}
            title="Tap Add to Home Screen"
            description="Scroll down in the share sheet and tap Add to Home Screen."
            illustration={<IOSAddToHomeIllustration />}
          />
          <StepRow
            number={3}
            title="Tap Add"
            description="Tap Add in the top right, then open A & C Wedding from your home screen."
            illustration={<IOSHomeIconIllustration />}
          />
        </ol>
      )}
    </div>
  )
}

function AndroidGuide({
  canPrompt,
  installing,
  onInstall,
}: {
  canPrompt: boolean
  installing: boolean
  onInstall: () => void
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-sans text-black">Android</h2>
        <p className="text-sm text-zinc-500 font-karla mt-1">
          {canPrompt
            ? 'Tap below to install the app on your phone.'
            : 'Use Chrome’s menu in the top-right corner.'}
        </p>
      </div>

      {canPrompt ? (
        <button
          type="button"
          onClick={onInstall}
          disabled={installing}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-black text-white rounded-lg font-karla font-medium hover:bg-zinc-800 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
        >
          {installing ? 'Opening install dialog...' : 'Install App'}
        </button>
      ) : (
        <ol className="space-y-4">
          <StepRow
            number={1}
            title="Open Chrome’s menu (⋮)"
            description="Tap the three dots in the top-right corner of Chrome."
          />
          <StepRow
            number={2}
            title="Tap Install app"
            description="Select Install app (or Add to Home screen), then tap Install to confirm."
          />
          <StepRow
            number={3}
            title="Open from your home screen"
            description="The A & C Wedding icon will appear on your home screen and in your app drawer."
          />
        </ol>
      )}
    </div>
  )
}

function DesktopChromiumGuide({
  canPrompt,
  installing,
  onInstall,
}: {
  canPrompt: boolean
  installing: boolean
  onInstall: () => void
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-sans text-black">Chrome &amp; Edge (Computer)</h2>
        <p className="text-sm text-zinc-500 font-karla mt-1">
          {canPrompt
            ? 'Click below to install the site as its own app window.'
            : 'Install the site as its own window on Mac or Windows.'}
        </p>
      </div>

      {canPrompt ? (
        <button
          type="button"
          onClick={onInstall}
          disabled={installing}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-black text-white rounded-lg font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
        >
          {installing ? 'Opening install dialog...' : 'Install App'}
        </button>
      ) : (
        <ol className="space-y-4">
          <StepRow
            number={1}
            title="Click the install icon in the address bar"
            description="Look on the right side of the URL bar for the small monitor-with-arrow icon (or open the browser menu → Cast, save, and share → Install page as app)."
          />
          <StepRow
            number={2}
            title="Click Install"
            description="The site opens in its own app window and can be pinned to your Dock or taskbar."
          />
        </ol>
      )}
    </div>
  )
}

function DesktopMacSafariGuide() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-sans text-black">Safari on Mac</h2>
        <p className="text-sm text-zinc-500 font-karla mt-1">
          Requires macOS Sonoma (14) or newer.
        </p>
      </div>

      <ol className="space-y-4">
        <StepRow
          number={1}
          title="Open File → Add to Dock"
          description="In the Mac menu bar at the top of your screen, click File, then click Add to Dock… (or click the Share button in Safari’s toolbar → Add to Dock)."
        />
        <StepRow
          number={2}
          title="Click Add"
          description="Arya & Christa will appear in your Dock and open in its own clean window."
        />
      </ol>
    </div>
  )
}

function StepRow({
  number,
  title,
  description,
  illustration,
}: {
  number: number
  title: string
  description: string
  illustration?: React.ReactNode
}) {
  return (
    <li className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-zinc-100 last:border-b-0 last:pb-0">
      <div className="flex items-start gap-3.5 flex-1">
        <span className="w-7 h-7 rounded-full bg-sage/15 text-sage font-karla font-bold text-sm flex items-center justify-center shrink-0 mt-0.5">
          {number}
        </span>
        <div>
          <h3 className="font-sans text-base font-medium text-black">{title}</h3>
          <p className="font-karla text-sm text-zinc-600 leading-relaxed mt-0.5">{description}</p>
        </div>
      </div>
      {illustration && <div className="shrink-0 self-center sm:self-auto">{illustration}</div>}
    </li>
  )
}

function IOS26ShareIllustration() {
  return (
    <div
      className="w-44 h-16 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-center gap-2 px-3"
      aria-hidden="true"
    >
      <span className="w-8 h-8 rounded-lg bg-sage/20 border-2 border-sage flex items-center justify-center text-black">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </span>
      <span className="text-zinc-400 text-xs">→</span>
      <span className="h-8 px-2.5 rounded-lg bg-white border border-zinc-200 flex items-center gap-1.5 text-xs font-karla font-medium text-black">
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
        Share
      </span>
    </div>
  )
}

function IOSLegacyShareIllustration() {
  return (
    <div
      className="w-44 h-16 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-around px-3"
      aria-hidden="true"
    >
      <span className="text-zinc-300 text-lg">‹</span>
      <span className="text-zinc-300 text-lg">›</span>
      <span className="w-10 h-10 rounded-lg bg-sage/20 border-2 border-sage flex items-center justify-center text-black">
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
      </span>
      <span className="w-4 h-4 rounded-sm border border-zinc-300" />
    </div>
  )
}

function IOSAddToHomeIllustration() {
  return (
    <div
      className="w-44 h-16 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-between px-3"
      aria-hidden="true"
    >
      <span className="font-karla text-xs font-medium text-black leading-tight">
        Add to Home
        <br />
        Screen
      </span>
      <span className="w-7 h-7 rounded-md border-2 border-sage bg-sage/15 flex items-center justify-center text-black">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m-7-7h14" />
        </svg>
      </span>
    </div>
  )
}

function IOSHomeIconIllustration() {
  return (
    <div
      className="w-44 h-16 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-center gap-2.5 px-3"
      aria-hidden="true"
    >
      <div className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center font-script text-xl text-black">
        A&amp;C
      </div>
      <div className="text-left">
        <div className="font-karla text-xs font-semibold text-black">A &amp; C Wedding</div>
        <div className="font-karla text-[11px] text-zinc-400">Home Screen</div>
      </div>
    </div>
  )
}
