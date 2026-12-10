import { describe, expect, it } from '@hyperfrontend/testing'
import { isSerialisedOrigin, parseOriginPattern } from './origins'

// note: The shape of the docs site's per-deployment and per-branch preview origins.
const PREVIEWS = 'https://docs-site-*-hyperfrontend.vercel.app'

describe('isSerialisedOrigin', () => {
  it.each([
    ['https://site.example', true],
    ['https://site.example/', false],
    ['null', false],
    [7, false],
  ])('judges %j', (entry, expected) => {
    expect(isSerialisedOrigin(entry)).toBe(expected)
  })
})

describe('parseOriginPattern', () => {
  it.each([
    [PREVIEWS],
    ['https://*.site.example'],
    ['http://*.site.example'],
    ['https://*.site.example:8443'],
    ['https://site-*'],
    ['https://*'],
  ])('accepts %s', (entry) => {
    expect(typeof parseOriginPattern(entry)).toBe('function')
  })

  it.each([
    ['an origin without a "*"', 'https://site.example'],
    ['a bare "*"', '*'],
    ['two of them', 'https://*-*.site.example'],
    ['one outside the first label', 'https://site.*.example'],
    ['one in the scheme', 'http*://site.example'],
    ['one in the port', 'https://site.example:*'],
    ['one in the last label', 'https://site.*'],
    ['a trailing slash', 'https://*.site.example/'],
    ['a path', 'https://*.site.example/app'],
    ['an upper-case host', 'https://*.Site.example'],
    ['an upper-case scheme', 'HTTPS://*.site.example'],
    ['the default port', 'https://*.site.example:443'],
    ['credentials', 'https://user@*.site.example'],
    ['a scheme that is no http', 'wss://*.site.example'],
    ['an address', 'http://*.0.0.1'],
    ['a bracketed host', 'http://[*::1]'],
    ['no string', 7],
  ])('refuses %s', (_label, entry) => {
    expect(parseOriginPattern(entry)).toBeUndefined()
  })

  it.each([
    ['https://docs-site-4f2a9c1de-hyperfrontend.vercel.app'],
    ['https://docs-site-git-feature-cors-patterns-hyperfrontend.vercel.app'],
    ['https://docs-site-a-hyperfrontend.vercel.app'],
  ])('matches %s', (origin) => {
    expect(parseOriginPattern(PREVIEWS)?.(origin)).toBe(true)
  })

  it.each([
    ['nothing in place of the "*"', 'https://docs-site--hyperfrontend.vercel.app'],
    ['a dot in place of the "*"', 'https://docs-site-a.b-hyperfrontend.vercel.app'],
    ['more after the suffix', 'https://docs-site-abc-hyperfrontend.vercel.app.attacker.example'],
    ['a port the pattern lacks', 'https://docs-site-abc-hyperfrontend.vercel.app:8443'],
    ['another scheme', 'http://docs-site-abc-hyperfrontend.vercel.app'],
    ['an upper-case letter in place of the "*"', 'https://docs-site-ABC-hyperfrontend.vercel.app'],
    ['another prefix', 'https://www-site-abc-hyperfrontend.vercel.app'],
    ['the prefix alone', 'https://docs-site-'],
  ])('does not match an origin with %s', (_label, origin) => {
    expect(parseOriginPattern(PREVIEWS)?.(origin)).toBe(false)
  })

  it('never lets the "*" span a label of a pattern on the first label alone', () => {
    expect(parseOriginPattern('https://*.site.example')?.('https://a.b.site.example')).toBe(false)
  })
})
