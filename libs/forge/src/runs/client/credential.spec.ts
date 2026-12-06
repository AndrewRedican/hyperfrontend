import { btoa } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ciHostWith, handClock, START, tokenWith } from './__test-utils__/harness'
import { credentialOf, tokenEnd } from './credential'

const OPTIONS = { service: 'https://runs.example.com', tenant: 'acme-app', host: 'ci', audience: 'acme-run-state' }

/**
 * Builds a credential on a CI host that hands out the tokens given, in turn, and records each audience it was asked for.
 *
 * @param tokens - The tokens, in the order they are handed out.
 * @returns The credential, the clock and the audiences asked for.
 */
function issuing(tokens: readonly string[]): {
  readonly credential: NonNullable<ReturnType<typeof credentialOf>>
  readonly clock: ReturnType<typeof handClock>
  readonly asked: string[]
} {
  const clock = handClock()
  const asked: string[] = []
  const ciHost = ciHostWith(async (audience) => {
    asked.push(audience)
    return tokens[asked.length - 1] as string
  })
  return { credential: credentialOf({ ...OPTIONS, ciHost }, clock.now) as NonNullable<ReturnType<typeof credentialOf>>, clock, asked }
}

describe('tokenEnd', () => {
  it('reads the end of a token from its exp claim', () => {
    expect(tokenEnd(tokenWith({ exp: 1765000600 }))).toBe(1765000600000)
  })

  it('answers null for a token that is no JWT', () => {
    expect(tokenEnd('an-opaque-token')).toBeNull()
  })

  it('answers null for a payload that is no JSON', () => {
    expect(tokenEnd(`e30.${btoa('not json')}.c2ln`)).toBeNull()
  })

  it('answers null for a payload that is no object', () => {
    expect(tokenEnd(tokenWith([1765000600]))).toBeNull()
  })

  it('answers null for an exp that is no number', () => {
    expect(tokenEnd(tokenWith({ exp: '1765000600' }))).toBeNull()
  })

  it('answers null for an exp too large to be a time', () => {
    expect(tokenEnd(`e30.${btoa('{"exp":1e400}')}.c2ln`)).toBeNull()
  })
})

describe('credentialOf', () => {
  it('answers none off a CI host, even with a service key', () => {
    expect(credentialOf({ ...OPTIONS, ciHost: null, serviceKey: 'key' }, handClock().now)).toBeNull()
  })

  it('answers none on a CI host that issues no token where no key was given', () => {
    expect(credentialOf({ ...OPTIONS, ciHost: ciHostWith(null) }, handClock().now)).toBeNull()
  })

  it('proves the writer with the service key on a CI host that issues no token', async () => {
    const credential = credentialOf({ ...OPTIONS, ciHost: ciHostWith(null), serviceKey: 'key-of-the-ci' }, handClock().now)
    expect(await credential?.()).toEqual({ 'X-Api-Key': 'key-of-the-ci' })
  })

  it('carries a workload token asked for the audience as a bearer token', async () => {
    const token = tokenWith({ exp: START / 1000 + 600 })
    const { credential, asked } = issuing([token])
    expect({ headers: await credential(), asked }).toEqual({ headers: { Authorization: `Bearer ${token}` }, asked: ['acme-run-state'] })
  })

  it('keeps a token until a minute before its end', async () => {
    const { credential, clock, asked } = issuing([tokenWith({ exp: START / 1000 + 600 }), tokenWith({ exp: START / 1000 + 1200 })])
    await credential()
    await clock.sleep(539000)
    await credential()
    expect(asked).toHaveLength(1)
  })

  it('asks for another token once the last is a minute from its end', async () => {
    const second = tokenWith({ exp: START / 1000 + 1200 })
    const { credential, clock } = issuing([tokenWith({ exp: START / 1000 + 600 }), second])
    await credential()
    await clock.sleep(540000)
    expect(await credential()).toEqual({ Authorization: `Bearer ${second}` })
  })

  it('asks for another token a minute after one whose end it cannot read', async () => {
    const { credential, clock, asked } = issuing(['opaque-1', 'opaque-2'])
    await credential()
    await clock.sleep(59999)
    await credential()
    await clock.sleep(1)
    await credential()
    expect(asked).toHaveLength(2)
  })
})
