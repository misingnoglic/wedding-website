import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { detectInstallDevice, defaultGuideTabFor } from './installDevice'

describe('detectInstallDevice', () => {
  it('detects iPhone Safari on iOS 18', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'ios')
    assert.equal(res.isIOS, true)
    assert.equal(res.isSafari, true)
    assert.equal(res.isIOSNonSafari, false)
    assert.equal(res.iosMajorVersion, 18)
    assert.equal(defaultGuideTabFor(res), 'ios')
  })

  it('detects iPhone Safari on iOS 26 even with frozen iPhone OS 18 token', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'ios')
    assert.equal(res.isIOS, true)
    assert.equal(res.isSafari, true)
    assert.equal(res.iosMajorVersion, 26)
  })

  it('detects iPhone Chrome as ios with isIOSNonSafari=true', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'ios')
    assert.equal(res.isIOS, true)
    assert.equal(res.isIOSNonSafari, true)
    assert.equal(res.isSafari, false)
  })

  it('detects iPadOS desktop-mode UA via maxTouchPoints', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'ios')
    assert.equal(res.isIOS, true)
    assert.equal(res.isMac, false)
  })

  it('detects Android Chrome', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.58 Mobile Safari/537.36'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'android')
    assert.equal(res.isAndroid, true)
    assert.equal(defaultGuideTabFor(res), 'android')
  })

  it('detects Mac Safari', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
    const res = detectInstallDevice(ua, 0)
    assert.equal(res.platform, 'desktop-mac-safari')
    assert.equal(res.isMac, true)
    assert.equal(res.isSafari, true)
  })

  it('detects Desktop Chrome and Edge', () => {
    const chromeUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
    assert.equal(detectInstallDevice(chromeUa, 0).platform, 'desktop-chromium')

    const edgeUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0'
    assert.equal(detectInstallDevice(edgeUa, 0).platform, 'desktop-chromium')
  })

  it('detects Desktop Firefox as desktop-other', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0'
    const res = detectInstallDevice(ua, 0)
    assert.equal(res.platform, 'desktop-other')
    assert.equal(defaultGuideTabFor(res), 'desktop-mac-safari')
  })

  it('detects Instagram in-app browser on iOS', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22A3354 Instagram 352.0.0.29.90'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'in-app')
    assert.equal(res.inAppName, 'Instagram')
    assert.equal(res.isIOS, true)
  })

  it('detects WhatsApp in-app browser on Android', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.18'
    const res = detectInstallDevice(ua, 5)
    assert.equal(res.platform, 'in-app')
    assert.equal(res.inAppName, 'WhatsApp')
    assert.equal(res.isAndroid, true)
    assert.equal(defaultGuideTabFor(res), 'android')
  })

  it('detects generic Android WebView and iOS WebView', () => {
    const androidWv =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36'
    assert.equal(detectInstallDevice(androidWv, 5).platform, 'in-app')
    assert.equal(detectInstallDevice(androidWv, 5).inAppName, null)

    const iosWv =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
    assert.equal(detectInstallDevice(iosWv, 5).platform, 'in-app')
    assert.equal(detectInstallDevice(iosWv, 5).isIOS, true)
  })
})
