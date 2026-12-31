import { describe, expect, it } from 'vitest'
import { isLoopbackOrigin, relayAddress } from './relay-address'

const ORIGIN = 'https://stats.hyperfrontend.dev'

describe('relayAddress', () => {
  it('writes the path and query at the origin', () => {
    expect(relayAddress(ORIGIN, '/v1/packages?limit=1&from=a b')).toBe(`${ORIGIN}/v1/packages?limit=1&from=a%20b`)
  })

  it('encodes a segment that decodes to a slash, so it stays one segment', () => {
    expect(relayAddress(ORIGIN, '/v1/%2F%2Fevil.dev')).toBe(`${ORIGIN}/v1/%2F%2Fevil.dev`)
  })

  it.each(['//evil.dev/x', '/a//b', 'v1/packages', '/%E0%A4%A'])('refuses %s', (path) => {
    expect(relayAddress(ORIGIN, path)).toBeNull()
  })
})

describe('isLoopbackOrigin', () => {
  it.each(['http://127.0.0.1:4310', 'http://localhost:4310', 'http://[::1]:4310'])('takes %s', (origin) => {
    expect(isLoopbackOrigin(origin)).toBe(true)
  })

  it.each([
    'https://runs.hyperfrontend.dev',
    'https://127.0.0.1:4310',
    'http://127.0.0.1:4310/path',
    'http://127.0.0.1.evil.dev',
    'not a url',
  ])('refuses %s', (origin) => {
    expect(isLoopbackOrigin(origin)).toBe(false)
  })
})
