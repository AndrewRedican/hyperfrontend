import type { CookieJar } from './google-cookies'
import { describe, expect, it } from 'vitest'
import { clearUngrantedGoogleCookies, cookieDomains, documentCookieJar } from './google-cookies'

/**
 * A cookie jar that holds a fixed cookie string and records every write.
 *
 * @param cookies - What `read` returns.
 * @returns The jar and the writes it received.
 */
function recordingJar(cookies: string): CookieJar & { writes: string[] } {
  const writes: string[] = []
  return { writes, read: () => cookies, write: (cookie) => writes.push(cookie) }
}

/**
 * The cookie names a set of writes expired.
 *
 * @param writes - The cookie strings written.
 * @returns Each expired name once, in order.
 */
function expiredNames(writes: string[]): string[] {
  return [...new Set(writes.map((write) => write.split('=')[0]))]
}

describe('cookieDomains', () => {
  it('names the host and every parent domain', () => {
    expect(cookieDomains('www.hyperfrontend.dev')).toEqual(['www.hyperfrontend.dev', 'hyperfrontend.dev'])
  })

  it('names a single-label host alone', () => {
    expect(cookieDomains('localhost')).toEqual(['localhost'])
  })
})

describe('clearUngrantedGoogleCookies', () => {
  const cookies = '_ga=GA1.1.1; _ga_ABC123=GS1.1; _gcl_au=1.1; theme=dark; _gat=1; _ga_=1; _gcl_=1; _gax=1; _ga_A-B=1; hf-consent=x'

  it('expires analytics and advertising cookies when neither is granted', () => {
    const jar = recordingJar(cookies)
    expect(clearUngrantedGoogleCookies({ analytics: false, advertising: false }, jar, 'www.hyperfrontend.dev')).toEqual([
      '_ga',
      '_ga_ABC123',
      '_gcl_au',
    ])
  })

  it('keeps analytics cookies under the analytics grant', () => {
    const jar = recordingJar(cookies)
    clearUngrantedGoogleCookies({ analytics: true, advertising: false }, jar, 'www.hyperfrontend.dev')
    expect(expiredNames(jar.writes)).toEqual(['_gcl_au'])
  })

  it('keeps advertising cookies under the advertising grant', () => {
    const jar = recordingJar(cookies)
    clearUngrantedGoogleCookies({ analytics: false, advertising: true }, jar, 'www.hyperfrontend.dev')
    expect(expiredNames(jar.writes)).toEqual(['_ga', '_ga_ABC123'])
  })

  it('expires each cookie on the host and on every parent domain', () => {
    const jar = recordingJar('_ga=1')
    clearUngrantedGoogleCookies({ analytics: false, advertising: false }, jar, 'www.hyperfrontend.dev')
    expect(jar.writes.map((write) => write.match(/domain=(.*)$/)?.[1] ?? 'host-only')).toEqual([
      'host-only',
      'www.hyperfrontend.dev',
      'hyperfrontend.dev',
    ])
  })

  it('writes nothing to an empty jar', () => {
    const jar = recordingJar('')
    clearUngrantedGoogleCookies({ analytics: false, advertising: false }, jar, 'www.hyperfrontend.dev')
    expect(jar.writes).toEqual([])
  })
})

describe('documentCookieJar', () => {
  it('reads and writes the page cookies', () => {
    const jar = documentCookieJar()
    jar.write('_ga=1; path=/')
    const seen = jar.read()
    jar.write('_ga=; max-age=0; path=/')
    expect([seen, jar.read()]).toEqual(['_ga=1', ''])
  })
})
