export type InstallPlatform =
  | 'ios'
  | 'android'
  | 'desktop-mac-safari'
  | 'desktop-chromium'
  | 'desktop-other'
  | 'in-app'

export type GuideTab = 'ios' | 'android' | 'desktop-mac-safari' | 'desktop-chromium'

export interface DetectedDevice {
  platform: InstallPlatform
  inAppName: string | null
  isIOS: boolean
  isAndroid: boolean
  isMac: boolean
  isSafari: boolean
  isIOSNonSafari: boolean
}

const IN_APP_PATTERNS: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /Instagram/i, name: 'Instagram' },
  { pattern: /WhatsApp/i, name: 'WhatsApp' },
  { pattern: /FBAN|FBAV|FB_IAB/i, name: 'Facebook' },
  { pattern: /Messenger/i, name: 'Messenger' },
  { pattern: /\bGSA\//i, name: 'Google' },
  { pattern: /BytedanceWebview|musical_ly|TikTok/i, name: 'TikTok' },
  { pattern: /Snapchat/i, name: 'Snapchat' },
  { pattern: /LinkedInApp/i, name: 'LinkedIn' },
  { pattern: /Line\//i, name: 'LINE' },
  { pattern: /Twitter/i, name: 'X' },
  { pattern: /MicroMessenger/i, name: 'WeChat' },
]

export function detectInstallDevice(userAgent: string, maxTouchPoints = 0): DetectedDevice {
  const ua = userAgent || ''

  const isIPhoneOrIPod = /iPhone|iPod/i.test(ua)
  const isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)
  const isIOS = isIPhoneOrIPod || isIPad
  const isAndroid = /Android/i.test(ua)
  const isMac = /Macintosh/i.test(ua) && !isIPad

  const isIOSNonSafari = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  const isSafari =
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|EdgiOS|FxiOS|Firefox|OPR|OPiOS/i.test(ua)

  for (const { pattern, name } of IN_APP_PATTERNS) {
    if (pattern.test(ua)) {
      return {
        platform: 'in-app',
        inAppName: name,
        isIOS,
        isAndroid,
        isMac,
        isSafari: false,
        isIOSNonSafari: false,
      }
    }
  }

  // Generic Android WebView ("; wv)") or iOS WebView (AppleWebKit without Safari and without known iOS browser)
  const isAndroidWebView = isAndroid && /;\s*wv\)/i.test(ua)
  const isIOSWebView =
    isIOS && /AppleWebKit/i.test(ua) && !/Safari/i.test(ua) && !isIOSNonSafari

  if (isAndroidWebView || isIOSWebView) {
    return {
      platform: 'in-app',
      inAppName: null,
      isIOS,
      isAndroid,
      isMac,
      isSafari: false,
      isIOSNonSafari: false,
    }
  }

  if (isIOS) {
    return {
      platform: 'ios',
      inAppName: null,
      isIOS: true,
      isAndroid: false,
      isMac: false,
      isSafari,
      isIOSNonSafari,
    }
  }

  if (isAndroid) {
    return {
      platform: 'android',
      inAppName: null,
      isIOS: false,
      isAndroid: true,
      isMac: false,
      isSafari: false,
      isIOSNonSafari: false,
    }
  }

  if (isMac && isSafari) {
    return {
      platform: 'desktop-mac-safari',
      inAppName: null,
      isIOS: false,
      isAndroid: false,
      isMac: true,
      isSafari: true,
      isIOSNonSafari: false,
    }
  }

  if (/Chrome|Chromium|Edg\//i.test(ua) && !/Firefox/i.test(ua)) {
    return {
      platform: 'desktop-chromium',
      inAppName: null,
      isIOS: false,
      isAndroid: false,
      isMac,
      isSafari: false,
      isIOSNonSafari: false,
    }
  }

  return {
    platform: 'desktop-other',
    inAppName: null,
    isIOS: false,
    isAndroid: false,
    isMac,
    isSafari,
    isIOSNonSafari: false,
  }
}

export function defaultGuideTabFor(device: DetectedDevice): GuideTab {
  switch (device.platform) {
    case 'ios':
      return 'ios'
    case 'android':
      return 'android'
    case 'desktop-mac-safari':
      return 'desktop-mac-safari'
    case 'desktop-chromium':
      return 'desktop-chromium'
    case 'in-app':
      return device.isAndroid ? 'android' : 'ios'
    case 'desktop-other':
      return device.isMac ? 'desktop-mac-safari' : 'desktop-chromium'
  }
}
