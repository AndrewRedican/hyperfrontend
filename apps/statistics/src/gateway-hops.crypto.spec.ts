import type { IncomingHttpHeaders } from 'node:http'
import type { Secret } from '@hyperfrontend/server/environment'
import type { Mock } from '@hyperfrontend/testing'
import { timingSafeEqual } from 'node:crypto'
import { beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { GATEWAY_KEY_HEADER, trustedHops } from './gateway-hops'

// why: the module binds `timingSafeEqual` at link time, so a replacement that calls through is the only way to see what it compares
jest.mock('node:crypto', () => {
  const actual = jest.requireActual<typeof import('node:crypto')>('node:crypto')
  return { ...actual, timingSafeEqual: jest.fn(actual.timingSafeEqual) }
})

const compared = timingSafeEqual as unknown as Mock

// note: A key of 40 visible characters, the shape the gateway's own variable takes.
const KEY = 'a-gateway-key-the-specs-know-it-by-00040'

/**
 * Asks the trusted hops of a service that knows the key how many entries it believes of one request.
 *
 * @param headers - The request's headers.
 * @returns The count it believes.
 */
function hopsOf(headers: IncomingHttpHeaders): number {
  const secret: Secret = { reveal: () => KEY }
  const hops = trustedHops(secret, 2)
  return typeof hops === 'function' ? hops(headers) : hops
}

describe('the comparison of a presented key', () => {
  beforeEach(() => compared.mockClear())

  it('compares two digests of 32 bytes in constant time, whatever the length of the guess', () => {
    hopsOf({ [GATEWAY_KEY_HEADER]: 'short' })
    hopsOf({ [GATEWAY_KEY_HEADER]: `${KEY}${KEY}` })
    expect(compared.mock.calls.map((call) => (call as Buffer[]).map((argument) => argument.length))).toEqual([
      [32, 32],
      [32, 32],
    ])
  })

  it('makes no comparison for a request without the header', () => {
    hopsOf({})
    expect(compared.mock.calls).toEqual([])
  })
})
