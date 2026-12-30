import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { ForwardedRequest, PrincipalForwarder, PrincipalForwarderOptions } from './principal-forwarder'
import type { Principal } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { FORWARDED_CALLER, forwardedPayload, signForwarded } from './__test-utils__/forwarded'
import { ringOf } from './__test-utils__/rings'
import { createPrincipalForwarder } from './principal-forwarder'

/** A signer under test with what a spec drives it by. */
interface Bench {
  /** The signer of a gateway towards the service named `reports`. */
  readonly forwarder: PrincipalForwarder
  /** The clock the signer reads. */
  readonly clock: HandClock
}

const REQUEST: ForwardedRequest = { method: 'POST', target: '/reports/7?page=2' }
const NO_RING = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'
const NO_AUDIENCE = '"audience" must be 1 to 63 characters of a-z, 0-9, "." and "-", the first a letter or a digit.'
const NO_LIFETIME = '"lifetimeMs" must be an integer between 1000 and 300000.'

/**
 * Builds a signer on a hand clock whose random bytes are a counter, so every id is known and no two are equal.
 *
 * @param options - Options that replace the sound ones.
 * @returns The signer and the clock.
 */
const bench = (options: Partial<PrincipalForwarderOptions> = {}): Bench => {
  const clock = handClock()
  let drawn = 0
  const randomBytes = (length: number): Uint8Array => {
    drawn += 1
    return new Uint8Array(length).fill(drawn)
  }
  return {
    forwarder: createPrincipalForwarder({ keys: ringOf('k2', 'k1'), audience: 'reports', ...options }, { clock, randomBytes }),
    clock,
  }
}

/**
 * Reads the payload out of a header value.
 *
 * @param value - The value a signer wrote.
 * @returns The payload as parsed.
 */
const payloadOf = (value: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(value.split('.')[2] ?? '', 'base64url').toString()) as Record<string, unknown>

/**
 * Builds the signer from options no compiler has seen and gives back the lines of the error it threw.
 *
 * @param options - The options as a caller without types would write them.
 * @returns The problem lines, without their indent, or `null` when the signer was built.
 */
const problems = (options: unknown): string[] | null => {
  try {
    createPrincipalForwarder(options as PrincipalForwarderOptions, { clock: handClock() })
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

/**
 * Settles a signature into what a spec asserts on.
 *
 * @param pending - The signature.
 * @returns The value's length, or the type and message of what it rejected with.
 */
const settled = (pending: Promise<string>): Promise<unknown> =>
  pending.then(
    (value) => value.length,
    (error: Error) => ({ type: error instanceof TypeError, message: error.message })
  )

/**
 * Builds a target that makes the signed value of the sound caller exactly as long as asked, by padding its query.
 *
 * @param length - The number of characters the value must have.
 * @returns The method and the padded target.
 */
const requestOfLength = (length: number): ForwardedRequest => {
  const lengthWith = (query: string): number =>
    signForwarded(ringOf('k2', 'k1'), 'k2', 'reports', forwardedPayload(handClock().now(), { query })).length
  const room = length - lengthWith('')
  for (const trim of [-2, -1, 0, 1, 2, 3]) {
    const query = 'x'.repeat(Math.floor((room * 3) / 4) - trim)
    if (lengthWith(query) === length) {
      return { method: 'POST', target: `/reports/7?${query}` }
    }
  }
  throw new Error('no target of that length')
}

describe('createPrincipalForwarder, its options', () => {
  it('builds a frozen signer with one method', () => {
    const { forwarder } = bench()
    expect({ frozen: Object.isFrozen(forwarder), members: Object.keys(forwarder) }).toEqual({ frozen: true, members: ['sign'] })
  })

  it('builds a signer on the system clock and the platform generator when nothing is injected', async () => {
    const value = await createPrincipalForwarder({ keys: ringOf('k1'), audience: 'reports' }).sign(FORWARDED_CALLER, REQUEST)
    expect(payloadOf(value)).toEqual(expect.objectContaining({ id: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), audience: 'reports' }))
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      createPrincipalForwarder(undefined as unknown as PrincipalForwarderOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid createPrincipalForwarder options:\n  - "options" must be an object.',
    })
  })

  it('refuses an option it does not know, such as the lifetime under a mistyped name', () => {
    expect(problems({ keys: ringOf('k1'), audience: 'reports', lifetime: 5000 })).toEqual(['"lifetime" is not an option.'])
  })

  for (const keys of [undefined, 'k1:c2VjcmV0', { ids: ['k1'] }]) {
    it(`refuses keys that are ${JSON.stringify(keys) ?? 'undefined'}`, () => {
      expect(problems({ keys, audience: 'reports' })).toEqual([NO_RING])
    })
  }

  for (const audience of [undefined, 'Reports', 'r'.repeat(64), '.reports']) {
    it(`refuses the audience ${JSON.stringify(audience) ?? 'undefined'}`, () => {
      expect(problems({ keys: ringOf('k1'), audience })).toEqual([NO_AUDIENCE])
    })
  }

  for (const lifetimeMs of [999, 300001, 1000.5, '30000', null]) {
    it(`refuses a lifetime of ${JSON.stringify(lifetimeMs)}`, () => {
      expect(problems({ keys: ringOf('k1'), audience: 'reports', lifetimeMs })).toEqual([NO_LIFETIME])
    })
  }

  for (const lifetimeMs of [1000, 300000]) {
    it(`accepts a lifetime of ${lifetimeMs}`, () => {
      expect(problems({ keys: ringOf('k1'), audience: 'reports', lifetimeMs })).toBeNull()
    })
  }

  it('refuses a clock that does not read Unix time', () => {
    let thrown: unknown
    try {
      createPrincipalForwarder({ keys: ringOf('k1'), audience: 'reports' }, { clock: { ...handClock(), now: () => 5000 } })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe(
      'Invalid createPrincipalForwarder options:\n  - "clock.now()" must be Unix time in milliseconds.'
    )
  })

  it('lists every problem in the stated order', () => {
    expect(problems({ keys: 'marker-value-given', audience: 'marker value given', lifetimeMs: 'marker-value-given' })).toEqual([
      NO_RING,
      NO_AUDIENCE,
      NO_LIFETIME,
    ])
  })
})

describe('createPrincipalForwarder, sign', () => {
  it('signs under the first key of the ring, for the audience, the same text an independent signer writes', async () => {
    const { forwarder, clock } = bench()
    const id = Buffer.alloc(16, 1).toString('base64url')
    expect(await forwarder.sign(FORWARDED_CALLER, REQUEST)).toBe(
      signForwarded(ringOf('k2', 'k1'), 'k2', 'reports', forwardedPayload(clock.now(), { id }))
    )
  })

  it('stamps the clock reading and the default lifetime of thirty seconds', async () => {
    const { forwarder, clock } = bench()
    clock.shift(5000)
    const { issuedAt, expiresAt } = payloadOf(await forwarder.sign(FORWARDED_CALLER, REQUEST))
    expect({ issuedAt, expiresAt }).toEqual({ issuedAt: clock.now(), expiresAt: clock.now() + 30000 })
  })

  it('stamps the lifetime it was given', async () => {
    const { forwarder, clock } = bench({ lifetimeMs: 1000 })
    expect(payloadOf(await forwarder.sign(FORWARDED_CALLER, REQUEST))['expiresAt']).toBe(clock.now() + 1000)
  })

  it('writes whole milliseconds on a clock that reads fractions, since the receiver refuses anything else', async () => {
    const { forwarder, clock } = bench()
    clock.shift(0.75)
    const { issuedAt, expiresAt } = payloadOf(await forwarder.sign(FORWARDED_CALLER, REQUEST))
    expect({ issuedAt, expiresAt }).toEqual({ issuedAt: handClock().now(), expiresAt: handClock().now() + 30000 })
  })

  it('gives two signatures of one request two ids', async () => {
    const { forwarder } = bench()
    const ids = [await forwarder.sign(FORWARDED_CALLER, REQUEST), await forwarder.sign(FORWARDED_CALLER, REQUEST)].map(
      (value) => payloadOf(value)['id']
    )
    expect(ids).toEqual([Buffer.alloc(16, 1).toString('base64url'), Buffer.alloc(16, 2).toString('base64url')])
  })

  it('binds a target with an encoded segment by its decoded path, and its query as written', async () => {
    const { forwarder } = bench()
    const { method, path, query } = payloadOf(
      await forwarder.sign(FORWARDED_CALLER, { method: 'QUERY', target: '/reports/a%20b/%C3%A9?q=a%20b&x=%2F' })
    )
    expect({ method, path, query }).toEqual({ method: 'QUERY', path: '/reports/a b/é', query: 'q=a%20b&x=%2F' })
  })

  it('binds a target without a query to an empty query', async () => {
    const { forwarder } = bench()
    expect(payloadOf(await forwarder.sign(FORWARDED_CALLER, { method: 'GET', target: '/reports' }))['query']).toBe('')
  })

  it('forwards the kind, the id and the scopes of the credential and leaves out a via it already had', async () => {
    const { forwarder } = bench()
    const twice: Principal = { ...FORWARDED_CALLER, credential: { kind: 'session', id: 's-1', scopes: null, via: 'edge-1' } }
    expect((payloadOf(await forwarder.sign(twice, REQUEST))['principal'] as Record<string, unknown>)['credential']).toStrictEqual({
      kind: 'session',
      id: 's-1',
      scopes: null,
    })
  })

  for (const [label, principal] of [
    ['a subject with a space', { ...FORWARDED_CALLER, subject: 'Jo Doe' }],
    ['65 roles', { ...FORWARDED_CALLER, roles: Array.from({ length: 65 }, (_, index) => `r${index}`) }],
    ['no credential', { ...FORWARDED_CALLER, credential: undefined }],
    ['null', null],
  ] as const) {
    it(`rejects with a TypeError for a principal with ${label}`, async () => {
      expect(await settled(bench().forwarder.sign(principal as unknown as Principal, REQUEST))).toEqual({
        type: true,
        message: 'sign: the principal is outside the alphabets and bounds of a principal.',
      })
    })
  }

  for (const method of ['post', 'M-SEARCH', '', 'M'.repeat(17), undefined]) {
    it(`rejects with a TypeError for the method ${JSON.stringify(method) ?? 'undefined'}`, async () => {
      expect(await settled(bench().forwarder.sign(FORWARDED_CALLER, { method, target: '/reports' } as ForwardedRequest))).toEqual({
        type: true,
        message: 'sign: the method must be 1 to 16 upper-case letters.',
      })
    })
  }

  it('rejects with a TypeError for a request that is no object', async () => {
    expect(await settled(bench().forwarder.sign(FORWARDED_CALLER, null as unknown as ForwardedRequest))).toEqual({
      type: true,
      message: 'sign: the method must be 1 to 16 upper-case letters.',
    })
  })

  for (const [label, target] of [
    ['a dot segment', '/reports/../keys'],
    ['an encoded slash', '/reports/a%2Fb'],
    ['an absolute URL', 'https://reports.internal/reports'],
    ['no leading slash', 'reports'],
    ['a raw space', '/reports/a b'],
    ['an empty interior segment', '/reports//7'],
    ['no string', undefined],
  ] as const) {
    it(`rejects with a TypeError for a target with ${label}, which the kernel would refuse`, async () => {
      expect(await settled(bench().forwarder.sign(FORWARDED_CALLER, { method: 'GET', target } as ForwardedRequest))).toEqual({
        type: true,
        message: 'sign: the target must be a request target the listener accepts.',
      })
    })
  }

  it('refuses a ring that has no secret under its first id when it is built', () => {
    expect(problems({ keys: { ids: ['k1'], reveal: () => undefined }, audience: 'reports' })).toEqual([NO_RING])
  })

  it('rejects with a TypeError for a ring that revealed its first secret when it was checked and reveals none afterwards', async () => {
    const ring = ringOf('k1')
    let withdrawn = false
    const keys = { ids: ring.ids, reveal: (id: string) => (withdrawn ? undefined : ring.reveal(id)) }
    const forwarder = createPrincipalForwarder({ keys, audience: 'reports' }, { clock: handClock() })
    withdrawn = true
    expect(await settled(forwarder.sign(FORWARDED_CALLER, REQUEST))).toEqual({
      type: true,
      message: 'sign: the key ring holds no secret under its first id.',
    })
  })

  it('signs a principal and a target that make exactly 8192 characters', async () => {
    expect(await settled(bench().forwarder.sign(FORWARDED_CALLER, requestOfLength(8192)))).toBe(8192)
  })

  it('rejects with a TypeError for one character more', async () => {
    expect(await settled(bench().forwarder.sign(FORWARDED_CALLER, requestOfLength(8193)))).toEqual({
      type: true,
      message: 'identity: a forwarded principal must not be longer than 8192 characters.',
    })
  })

  it('puts nothing of the principal or the target into the error of a value that is too long', async () => {
    const principal = { ...FORWARDED_CALLER, subject: 'marker-value-given' }
    const rejection = (await settled(
      bench().forwarder.sign(principal, { method: 'GET', target: `/marker-value-given?${'x'.repeat(9000)}` })
    )) as {
      message: string
    }
    expect(rejection.message.includes('marker')).toBe(false)
  })

  it('rejects, and does not throw, for a call it refuses', () => {
    const pending = bench().forwarder.sign(null as unknown as Principal, REQUEST)
    pending.catch(() => undefined)
    expect(pending).toBeInstanceOf(Promise)
  })
})
