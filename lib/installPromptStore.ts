'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { detectInstallDevice, type DetectedDevice } from './installDevice'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface InstallSnapshot {
  isStandalone: boolean
  deferredPrompt: BeforeInstallPromptEvent | null
}

let snapshot: InstallSnapshot = {
  isStandalone: false,
  deferredPrompt: null,
}

const SERVER_SNAPSHOT: InstallSnapshot = {
  isStandalone: false,
  deferredPrompt: null,
}

const listeners = new Set<() => void>()
let initialized = false

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function initInstallPromptStore() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  // Register service worker so PWA installability and push notifications work everywhere
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.log('ServiceWorker registration failed:', err)
    })
  }

  const updateStandalone = () => {
    const next = checkStandalone()
    if (next !== snapshot.isStandalone) {
      snapshot = { ...snapshot, isStandalone: next }
      emit()
    }
  }

  updateStandalone()

  const mediaQuery = window.matchMedia('(display-mode: standalone)')
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', updateStandalone)
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    snapshot = { ...snapshot, deferredPrompt: e as BeforeInstallPromptEvent }
    emit()
  })

  window.addEventListener('appinstalled', () => {
    snapshot = { isStandalone: true, deferredPrompt: null }
    emit()
  })
}

export async function triggerNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const promptEvent = snapshot.deferredPrompt
  if (!promptEvent) return 'unavailable'
  await promptEvent.prompt()
  const { outcome } = await promptEvent.userChoice
  if (outcome === 'accepted') {
    snapshot = { ...snapshot, deferredPrompt: null }
    emit()
  }
  return outcome
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): InstallSnapshot {
  return snapshot
}

function getServerSnapshot(): InstallSnapshot {
  return SERVER_SNAPSHOT
}

export function useInstallState(): InstallSnapshot {
  useEffect(() => {
    initInstallPromptStore()
  }, [])
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

let cachedDevice: DetectedDevice | null = null
const noopSubscribe = () => () => {}

function getClientDevice(): DetectedDevice | null {
  if (typeof window === 'undefined') return null
  if (!cachedDevice) {
    cachedDevice = detectInstallDevice(
      window.navigator.userAgent,
      window.navigator.maxTouchPoints ?? 0
    )
  }
  return cachedDevice
}

export function useDetectedDevice(): DetectedDevice | null {
  return useSyncExternalStore(noopSubscribe, getClientDevice, () => null)
}

