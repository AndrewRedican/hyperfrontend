import type { IncomingHttpHeaders } from 'node:http'
import type { TrustedProxyHops } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GATEWAY_KEY_HEADER, trustedHops } from './gateway-hops'

// note: A key of 40 visible characters, the shape the gateway's own variable takes.
const KEY = 'a-gateway-key-the-specs-know-it-by-00040'

/**
 * Wraps a text as the environment's reader hands it over.
 *
 * @param text - What `reveal` returns.
 * @returns A value whose `reveal` gives the text back.
 */
const secretOf = (text: string): Secret => ({ reveal: () => text })

/**
 * Asks a service's trusted hops how many entries it believes of one request.
 *
 * @param hops - The trusted hops, a count or a choice per request.
 * @param headers - The request's headers.
 * @returns The count it believes.
 */
const hopsFor = (hops: TrustedProxyHops, headers: IncomingHttpHeaders): number => (typeof hops === 'function' ? hops(headers) : hops)

describe('GATEWAY_KEY_HEADER', () => {
  it('is the header the gateway sends its key under', () => {
    expect(GATEWAY_KEY_HEADER).toBe('x-gateway-key')
  })
})

describe('trustedHops', () => {
  it('is the platform count itself while no key is set', () => {
    expect(trustedHops(null, 2)).toBe(2)
  })

  it('believes one entry of a request that presents the key', () => {
    expect(hopsFor(trustedHops(secretOf(KEY), 2), { [GATEWAY_KEY_HEADER]: KEY })).toBe(1)
  })

  it.each([
    ['without the header', {}],
    ['with another key of the same length', { [GATEWAY_KEY_HEADER]: `${KEY.slice(0, -1)}1` }],
    ['with the key and one character more', { [GATEWAY_KEY_HEADER]: `${KEY}0` }],
    ['with all of the key but its last character', { [GATEWAY_KEY_HEADER]: KEY.slice(0, -1) }],
    ['with an empty header', { [GATEWAY_KEY_HEADER]: '' }],
    ['with the key under another header', { 'x-api-key': KEY }],
  ])('believes the platform count of a request %s', (_name, headers: IncomingHttpHeaders) => {
    expect(hopsFor(trustedHops(secretOf(KEY), 2), headers)).toBe(2)
  })

  it('believes the platform count of the service, whatever it is, for a request without the key', () => {
    expect(hopsFor(trustedHops(secretOf(KEY), 0), {})).toBe(0)
  })
})
