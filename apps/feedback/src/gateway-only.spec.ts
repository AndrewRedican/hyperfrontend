import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GATEWAY_KEY_HEADER, gatewayHops } from './gateway-only'

const KEY = 'a-key-of-the-gateway-of-32-characters-0'
const hops = gatewayHops(freeze({ reveal: () => KEY })) as (headers: Record<string, string | string[] | undefined>) => number

describe('gatewayHops', () => {
  it('believes the one entry the gateway writes for a request that carries its key', () => {
    expect(hops({ [GATEWAY_KEY_HEADER]: KEY })).toBe(1)
  })

  it.each([
    ['no key', {}],
    ['another key', { [GATEWAY_KEY_HEADER]: `${KEY}x` }],
    ['the key twice', { [GATEWAY_KEY_HEADER]: [KEY, KEY] }],
  ])('believes no entry for a request with %s', (_case, headers) => {
    expect(hops(headers)).toBe(0)
  })
})

describe('GATEWAY_KEY_HEADER', () => {
  it('is the header the gateway sends its key under', () => {
    expect(GATEWAY_KEY_HEADER).toBe('x-gateway-key')
  })
})
