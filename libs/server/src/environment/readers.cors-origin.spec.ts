import type { Reader } from './readers'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asCorsOrigin, asList } from './readers'

/**
 * Describes a reader by what a declaration reads from it.
 *
 * @param reader - The reader under test.
 * @returns Its phrase, its secrecy and whether it is frozen.
 */
function shapeOf(reader: Reader<unknown>): Record<string, unknown> {
  return { expected: reader.expected, secret: reader.secret, frozen: Object.isFrozen(reader) }
}

describe('asCorsOrigin', () => {
  it('describes an https origin or pattern', () => {
    expect(shapeOf(asCorsOrigin())).toEqual({
      expected: 'an https origin (scheme, host and optional port), or one whose host holds one "*" in its first label',
      secret: false,
      frozen: true,
    })
  })

  it('describes an origin or pattern of either scheme', () => {
    expect(asCorsOrigin({ allowHttp: true }).expected).toBe(
      'an http or https origin (scheme, host and optional port), or one whose host holds one "*" in its first label'
    )
  })

  it.each([
    ['https://site.example', 'https://site.example'],
    ['https://site.example:443/', 'https://site.example'],
    ['https://site.example:8443', 'https://site.example:8443'],
    ['http://localhost:5173', 'http://localhost:5173'],
  ])('reads the origin %s as asOrigin does', (raw: string, origin: string) => {
    expect(asCorsOrigin().read(raw)).toBe(origin)
  })

  it.each([
    ['https://docs-site-*-hyperfrontend.previews.example'],
    ['https://*.site.example'],
    ['https://*.site.example:8443'],
    ['https://site-*'],
  ])('reads the pattern %s as written', (raw: string) => {
    expect(asCorsOrigin().read(raw)).toBe(raw)
  })

  it.each([
    ['*', 'a bare "*"'],
    ['https://*.*.site.example', 'two of them'],
    ['https://site.*.example', 'one outside the first label'],
    ['http*://site.example', 'one in the scheme'],
    ['https://site.example:*', 'one in the port'],
    ['https://*.site.example/', 'a trailing slash'],
    ['https://*.Site.example', 'an upper-case host'],
    ['https://*.site.example:443', 'the default port'],
    ['https://user@*.site.example', 'credentials'],
    ['ftp://*.site.example', 'a scheme that is no http'],
  ])('refuses the pattern %s, with %s', (raw: string) => {
    expect(asCorsOrigin({ allowHttp: true }).read(raw)).toBeUndefined()
  })

  it('refuses an http pattern', () => {
    expect(asCorsOrigin().read('http://*.site.example')).toBeUndefined()
  })

  it('reads an http pattern when http is allowed', () => {
    expect(asCorsOrigin({ allowHttp: true }).read('http://*.site.example')).toBe('http://*.site.example')
  })

  it.each([['http://site.example'], ['https://site.example/app'], ['https://%2A.site.example']])(
    'refuses %s, as asOrigin does',
    (raw: string) => {
      expect(asCorsOrigin().read(raw)).toBeUndefined()
    }
  )

  it('refuses a member that is no option by its name', () => {
    expect(() => asCorsOrigin({ allowHTTP: true } as never)).toThrow(
      new TypeError('Invalid asCorsOrigin options:\n  - "allowHTTP" is not an option.')
    )
  })

  it('reads the site and its previews from one list', () => {
    expect(asList(asCorsOrigin()).read('https://www.hyperfrontend.dev, https://docs-site-*-hyperfrontend.previews.example')).toEqual([
      'https://www.hyperfrontend.dev',
      'https://docs-site-*-hyperfrontend.previews.example',
    ])
  })
})
