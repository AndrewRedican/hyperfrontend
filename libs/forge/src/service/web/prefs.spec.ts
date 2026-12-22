import type { ServiceRequest, ServiceResponse, StepContext } from '@hyperfrontend/server'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ADDRESS_MOST_BYTES, isLocalAddress, LOOKS, preferAddress, preferencesOf, preferRoute, STANCES } from './prefs'

const YEAR = 'Path=/; Max-Age=31536000; SameSite=Lax'

// note: Addresses that would take a reader to another origin, or split the header a redirect is written in.
const ELSEWHERE = [
  ['an address of another origin', 'https://elsewhere.example/'],
  ['an address of plain http', 'http://elsewhere.example/'],
  ['an address without its scheme', '//elsewhere.example/'],
  ['an address a browser reads as one without its scheme', '/\\elsewhere.example/'],
  ['a backslash further in', '/acme\\widgets'],
  ['a script', 'javascript:alert(1)'],
  ['a path that does not start at the root', 'acme/widgets'],
  ['the empty text', ''],
  ['a line feed', '/acme\nSet-Cookie: session=1'],
  ['a carriage return', '/acme\r\nLocation: https://elsewhere.example/'],
  ['a tab', '/\t/elsewhere.example'],
  ['a null character', '/acme\u0000'],
  ['a delete character', '/acme\u007f'],
  ['a space, which no request address holds unencoded', '/acme widgets'],
  ['a letter above ASCII, which a header would hold', '/acme/r\u00e9sum\u00e9'],
  ['a character no header can carry', '/acme/\u2713'],
  ['an address over the bound', `/${'a'.repeat(ADDRESS_MOST_BYTES)}`],
] as const

/**
 * Builds a request as the preferences are read from one.
 *
 * @param query - The query string, without its question mark.
 * @param cookie - The `Cookie` header, or nothing for a request without one.
 * @returns What a page is asked with, of which only that header and that query can be read.
 */
function request(query: string, cookie?: string): ServiceRequest {
  const parsed = createURLSearchParams(query)
  return {
    headers: cookie === undefined ? {} : { cookie },
    query: { get: (name: string) => parsed.get(name) },
  } as unknown as ServiceRequest
}

/**
 * Asks the route that keeps a preference.
 *
 * @param query - The query string, without its question mark.
 * @param secure - Whether the instance is served over `https:`.
 * @returns What the route answers.
 */
function prefer(query: string, secure = false): ServiceResponse {
  return preferRoute(secure).handler(request(query) as never, {} as StepContext) as ServiceResponse
}

describe('the choices of a reader', () => {
  it('go through the schemes from automatic to light to dark', () => {
    expect(LOOKS).toEqual(['auto', 'light', 'dark'])
  })

  it('show the stances as read, inspect and trace', () => {
    expect(STANCES).toEqual(['read', 'inspect', 'trace'])
  })
})

describe('preferencesOf', () => {
  it('reads automatic and Read for a reader who chose nothing', () => {
    expect(preferencesOf(request(''))).toEqual({ look: 'auto', stance: 'read' })
  })

  it('reads the scheme and the stance from their cookies', () => {
    expect(preferencesOf(request('', 'forge-look=dark; forge-stance=trace'))).toEqual({ look: 'dark', stance: 'trace' })
  })

  it('reads a cookie among others, whatever the spaces around it', () => {
    expect(preferencesOf(request('', 'session=abc;  forge-stance = inspect ;theme=x; forge-look=light'))).toEqual({
      look: 'light',
      stance: 'inspect',
    })
  })

  it('reads the stance of the address before the one of the cookie', () => {
    expect(preferencesOf(request('as=inspect', 'forge-stance=trace'))).toEqual({ look: 'auto', stance: 'inspect' })
  })

  it('reads a stance of the address that is no stance as Read, whatever the cookie says', () => {
    expect(preferencesOf(request('as=sideways', 'forge-stance=trace')).stance).toBe('read')
  })

  it.each([
    ['a scheme that is none', 'forge-look=neon'],
    ['a scheme in capitals', 'forge-look=DARK'],
    ['a cookie whose name only ends as the scheme', 'x-forge-look=dark'],
    ['a cookie without a value', 'forge-look'],
    ['an empty cookie header', ''],
  ])('reads %s as automatic', (_name, cookie) => {
    expect(preferencesOf(request('', cookie)).look).toBe('auto')
  })

  it('reads a stance of the cookie that is none as Read', () => {
    expect(preferencesOf(request('', 'forge-stance=__proto__')).stance).toBe('read')
  })

  it('never reads the scheme from the address', () => {
    expect(preferencesOf(request('look=dark&as=trace')).look).toBe('auto')
  })

  it('answers what cannot be changed', () => {
    expect(isFrozen(preferencesOf(request('')))).toBe(true)
  })
})

describe('isLocalAddress', () => {
  it.each([
    ['the home page', '/'],
    ['a page of a repository', '/acme/widgets'],
    ['a page with a query and a fragment', '/acme/widgets/blob/main/docs/first%20steps.md?face=source#L3'],
    ['a path that holds an address further in', '/acme/widgets?next=https://elsewhere.example/'],
    ['an address of exactly the bound', `/${'a'.repeat(ADDRESS_MOST_BYTES - 1)}`],
  ])('takes %s', (_name, address) => {
    expect(isLocalAddress(address)).toBe(true)
  })

  it.each(ELSEWHERE)('refuses %s', (_name, address) => {
    expect(isLocalAddress(address)).toBe(false)
  })

  it('bounds an address at 2,048', () => {
    expect(ADDRESS_MOST_BYTES).toBe(2048)
  })
})

describe('preferAddress', () => {
  it('writes the address that sets a scheme and returns to the page, the page encoded', () => {
    expect(preferAddress('look', 'dark', '/acme/widgets')).toBe('/-/prefer?look=dark&back=%2Facme%2Fwidgets')
  })

  it('writes the address that sets a stance, the query of the page kept whole', () => {
    expect(preferAddress('stance', 'trace', '/acme/widgets/tree/main?as=inspect&page=2')).toBe(
      '/-/prefer?stance=trace&back=%2Facme%2Fwidgets%2Ftree%2Fmain%3Fas%3Dinspect%26page%3D2'
    )
  })

  it.each(ELSEWHERE)('returns to the home page in place of %s', (_name, back) => {
    expect(preferAddress('look', 'light', back)).toBe('/-/prefer?look=light&back=%2F')
  })
})

describe('preferRoute', () => {
  it('answers GET /-/prefer', () => {
    expect({ method: preferRoute(false).method, pattern: preferRoute(false).pattern }).toEqual({ method: 'GET', pattern: '/-/prefer' })
  })

  it('keeps a scheme for a year in a cookie of one word and sends the reader back, the answer kept by no cache', () => {
    expect(prefer('look=dark&back=%2Facme%2Fwidgets%3Fas%3Dinspect')).toEqual({
      status: 303,
      headers: { Location: '/acme/widgets?as=inspect', 'Set-Cookie': `forge-look=dark; ${YEAR}`, 'Cache-Control': 'no-store' },
      body: null,
    })
  })

  it('keeps a stance the same way', () => {
    expect(prefer('stance=trace&back=%2Facme').headers).toEqual({
      Location: '/acme',
      'Set-Cookie': `forge-stance=trace; ${YEAR}`,
      'Cache-Control': 'no-store',
    })
  })

  it('marks the cookie Secure on an instance served over https', () => {
    expect(prefer('look=light', true).headers['Set-Cookie']).toBe(`forge-look=light; ${YEAR}; Secure`)
  })

  it('sends a reader who names no page back to the home page', () => {
    expect(prefer('stance=inspect').headers['Location']).toBe('/')
  })

  it('keeps the scheme of an address that names both a scheme and a stance', () => {
    expect(prefer('look=auto&stance=trace').headers['Set-Cookie']).toBe(`forge-look=auto; ${YEAR}`)
  })

  it('keeps the stance beside a scheme that is none', () => {
    expect(prefer('look=neon&stance=read').headers['Set-Cookie']).toBe(`forge-stance=read; ${YEAR}`)
  })

  it.each([
    ['no preference', 'back=%2F'],
    ['a scheme that is none', 'look=neon'],
    ['a stance that is none', 'stance=sideways'],
    ['a scheme that would end the cookie and start another', `look=${encodeURIComponent('dark; Domain=elsewhere.example')}`],
  ])('refuses %s', (_name, query) => {
    expect(() => prefer(query)).toThrow(expect.objectContaining({ status: 400, code: 'invalid-preference' }))
  })

  it.each(ELSEWHERE)('never redirects to %s', (_name, back) => {
    expect(() => prefer(`look=dark&back=${encodeURIComponent(back)}`)).toThrow(
      expect.objectContaining({ status: 400, code: 'invalid-preference' })
    )
  })

  it.each(ELSEWHERE)('never redirects a change of stance to %s', (_name, back) => {
    expect(() => prefer(`stance=trace&back=${encodeURIComponent(back)}`, true)).toThrow(
      expect.objectContaining({ status: 400, code: 'invalid-preference' })
    )
  })
})
