import { afterEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { isMobileDevice } from './is-mobile-device'

describe('isMobileDevice', () => {
  const originalUserAgent = navigator.userAgent

  afterEach(() => {
    jest.restoreAllMocks()
    delete (navigator as { maxTouchPoints?: number }).maxTouchPoints
    Object.defineProperty(navigator, 'userAgent', {
      value: originalUserAgent,
      writable: true,
      configurable: true,
    })
  })

  it('returns true for Android device', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36',
      writable: true,
      configurable: true,
    })
    expect(isMobileDevice()).toBe(true)
  })

  it('returns true for iPhone device', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15',
      writable: true,
      configurable: true,
    })
    expect(isMobileDevice()).toBe(true)
  })

  it('returns true for iPad device', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPad; CPU OS 14_0 like Mac OS X) AppleWebKit/605.1.15',
      writable: true,
      configurable: true,
    })
    expect(isMobileDevice()).toBe(true)
  })

  it('returns false for desktop device', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      writable: true,
      configurable: true,
    })
    expect(isMobileDevice()).toBe(false)
  })

  it('returns false for Mac device', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      writable: true,
      configurable: true,
    })
    expect(isMobileDevice()).toBe(false)
  })

  it('returns true for an iPad that reports a desktop Mac user agent', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      writable: true,
      configurable: true,
    })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true })
    expect(isMobileDevice()).toBe(true)
  })

  it('returns false where there is no navigator', () => {
    jest.stubGlobal('navigator', undefined)
    expect(isMobileDevice()).toBe(false)
  })
})
