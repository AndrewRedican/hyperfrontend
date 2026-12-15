import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { MemoryStore } from './__test-utils__/memory-store'
import type { RecordingContext } from './__test-utils__/requests'
import type { ForwardedPrincipalOptions } from './forwarded-principal'
import type { PrincipalForwarder } from './principal-forwarder'
import type { Authenticator, IdentifiedReading, Principal } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { assertionId, FORWARDED_CALLER, forwardedPayload, signForwarded } from './__test-utils__/forwarded'
import { memoryStore } from './__test-utils__/memory-store'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { forwardedPrincipal } from './forwarded-principal'
import { createPrincipalForwarder } from './principal-forwarder'

/** A gateway and the private service behind it, on one clock. */
interface Bench {
  /** The gateway's signer towards the service named `reports`. */
  readonly forwarder: PrincipalForwarder
  /** The authenticator of the service named `reports`. */
  readonly authenticator: Authenticator
  /** The clock both sides read. */
  readonly clock: HandClock
  /** The store the service was given, which a spec may or may not have handed over. */
  readonly store: MemoryStore
}

const RING = ringOf('k2', 'k1')
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const NO_RING = '"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.'
const NO_AUDIENCE = '"audience" must be 1 to 63 characters of a-z, 0-9, "." and "-", the first a letter or a digit.'
const NO_PREFIX = '"storePrefix" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'

/**
 * Builds a gateway that signs for the service named `reports` and that service's authenticator, on one hand clock.
 *
 * @param options - Options of the authenticator that replace the sound ones. `store: true` hands the bench's memory store over.
 * @returns Both sides, the clock and the store.
 */
const bench = (options: Partial<Omit<ForwardedPrincipalOptions, 'store'>> & { store?: boolean } = {}): Bench => {
  const clock = handClock()
  const store = memoryStore(clock)
  const { store: withStore, ...rest } = options
  return {
    forwarder: createPrincipalForwarder({ keys: RING, audience: 'reports' }, { clock }),
    authenticator: forwardedPrincipal({ keys: RING, audience: 'reports', ...rest, ...(withStore === true ? { store } : {}) }, { clock }),
    clock,
    store,
  }
}

/**
 * Builds the request a gateway passes on, with headers.
 *
 * @param headers - The request headers, names in lower case.
 * @param method - The request method; `POST` when omitted.
 * @param target - The request target; `/reports/7?page=2` when omitted.
 * @returns The request.
 */
const passedOn = (headers: Record<string, string>, method = 'POST', target = '/reports/7?page=2'): ReturnType<typeof requestFor> =>
  requestFor(method, target, headers)

/**
 * Reads a request and settles the outcome into what a spec asserts on.
 *
 * @param authenticator - The service's authenticator.
 * @param request - What the gateway passed on.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns The code of a refusal, `'identified'`, or the status and code the read rejected with.
 */
const outcomeOf = (
  authenticator: Authenticator,
  request: ReturnType<typeof requestFor>,
  context: RecordingContext = recordingContext()
): Promise<unknown> =>
  Promise.resolve(authenticator.read(request, context)).then(
    (reading) => (reading.outcome === 'refused' ? [reading.status, reading.code] : reading.outcome),
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('forwardedPrincipal, its options', () => {
  /**
   * Builds the authenticator from options no compiler has seen and gives back the lines of the error it threw.
   *
   * @param options - The options as a caller without types would write them.
   * @returns The problem lines, without their indent, or `null` when the authenticator was built.
   */
  const problems = (options: unknown): string[] | null => {
    try {
      forwardedPrincipal(options as ForwardedPrincipalOptions, { clock: handClock() })
      return null
    } catch (error) {
      return (error as Error).message
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.slice(4))
    }
  }

  it('builds an explicit authenticator named forwarded that does not read Authorization', () => {
    const { name, ambient, authorization } = forwardedPrincipal({ keys: RING, audience: 'reports' })
    expect({ name, ambient, authorization }).toEqual({ name: 'forwarded', ambient: false, authorization: false })
  })

  it('freezes the authenticator', () => {
    expect(Object.isFrozen(bench().authenticator)).toBe(true)
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      forwardedPrincipal(undefined as unknown as ForwardedPrincipalOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid forwardedPrincipal options:\n  - "options" must be an object.',
    })
  })

  it('refuses keys that are no ring', () => {
    expect(problems({ keys: 'k1:c2VjcmV0', audience: 'reports' })).toEqual([NO_RING])
  })

  it.each([
    ['the store', 'stores', {}],
    ['the longest lifetime', 'maxLifetimeMS', 30000],
  ])('refuses an option it does not know, such as %s under a mistyped name', (_label, name, value) => {
    expect(problems({ keys: RING, audience: 'reports', [name]: value })).toEqual([`"${name}" is not an option.`])
  })

  it('refuses an audience outside its grammar', () => {
    expect(problems({ keys: RING, audience: 'Reports' })).toEqual([NO_AUDIENCE])
  })

  for (const clockSkewMs of [-1, 60001, 0.5, '10000', null]) {
    it(`refuses a clock tolerance of ${JSON.stringify(clockSkewMs)}`, () => {
      expect(problems({ keys: RING, audience: 'reports', clockSkewMs })).toEqual(['"clockSkewMs" must be an integer between 0 and 60000.'])
    })
  }

  for (const maxLifetimeMs of [999, 300001, 1000.5, null]) {
    it(`refuses a longest lifetime of ${JSON.stringify(maxLifetimeMs)}`, () => {
      expect(problems({ keys: RING, audience: 'reports', maxLifetimeMs })).toEqual([
        '"maxLifetimeMs" must be an integer between 1000 and 300000.',
      ])
    })
  }

  it('accepts the bounds of both numbers', () => {
    expect([
      problems({ keys: RING, audience: 'reports', clockSkewMs: 0, maxLifetimeMs: 1000 }),
      problems({ keys: RING, audience: 'reports', clockSkewMs: 60000, maxLifetimeMs: 300000 }),
    ]).toEqual([null, null])
  })

  for (const [label, store, lines] of [
    ['null', null, ['"store.get" must be a function.', '"store.set" must be a function.', '"store.compareAndSet" must be a function.']],
    [
      'a string',
      'memory',
      ['"store.get" must be a function.', '"store.set" must be a function.', '"store.compareAndSet" must be a function.'],
    ],
    ['without compareAndSet', { get: () => null, set: () => undefined }, ['"store.compareAndSet" must be a function.']],
    ['without get', { set: () => undefined, compareAndSet: () => true }, ['"store.get" must be a function.']],
  ] as const) {
    it(`refuses a store that is ${label}`, () => {
      expect(problems({ keys: RING, audience: 'reports', store })).toEqual(lines)
    })
  }

  for (const storePrefix of ['Identity', '1identity', 'identity:fwd', 'i'.repeat(33), '', 7, null]) {
    it(`refuses the store prefix ${JSON.stringify(storePrefix)}`, () => {
      expect(problems({ keys: RING, audience: 'reports', storePrefix })).toEqual([NO_PREFIX])
    })
  }

  it('refuses a clock that does not read Unix time', () => {
    let thrown: unknown
    try {
      forwardedPrincipal({ keys: RING, audience: 'reports' }, { clock: { ...handClock(), now: () => 5000 } })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('Invalid forwardedPrincipal options:\n  - "clock.now()" must be Unix time in milliseconds.')
  })

  it('lists every problem in the stated order', () => {
    expect(problems({ clockSkewMs: -1, maxLifetimeMs: 1, store: { get: () => null }, storePrefix: 'Marker-Value-Given' })).toEqual([
      NO_RING,
      NO_AUDIENCE,
      '"clockSkewMs" must be an integer between 0 and 60000.',
      '"maxLifetimeMs" must be an integer between 1000 and 300000.',
      '"store.set" must be a function.',
      '"store.compareAndSet" must be a function.',
      NO_PREFIX,
    ])
  })
})

describe('forwardedPrincipal, what it claims and what it refuses beside it', () => {
  it('claims a request with the header, whatever it holds', () => {
    expect(bench().authenticator.claims(passedOn({ 'forwarded-principal': 'anything' }))).toBe(true)
  })

  it('does not claim a request without the header', () => {
    expect(bench().authenticator.claims(passedOn({ authorization: 'Bearer v1.k2.e30.c2ln' }))).toBe(false)
  })

  it('refuses a validly signed header beside an X-Api-Key header', async () => {
    const { forwarder, authenticator } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, { method: 'POST', target: '/reports/7?page=2' })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value, 'x-api-key': 'anything' }))).toEqual([
      401,
      'credential-ambiguous',
    ])
  })

  it('refuses beside an empty X-Api-Key header too', async () => {
    const { forwarder, authenticator } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, { method: 'POST', target: '/reports/7?page=2' })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value, 'x-api-key': '' }))).toEqual([
      401,
      'credential-ambiguous',
    ])
  })

  it('spends nothing of a header it refuses beside another credential', async () => {
    const { forwarder, authenticator, store } = bench({ store: true })
    const value = await forwarder.sign(FORWARDED_CALLER, { method: 'POST', target: '/reports/7?page=2' })
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value, 'x-api-key': 'anything' }))
    expect(store.writes).toEqual([])
  })

  it('refuses a request it would not have claimed', async () => {
    expect(await outcomeOf(bench().authenticator, passedOn({}))).toEqual([401, 'forwarded-malformed'])
  })
})

describe('forwardedPrincipal, a gateway and the service behind it', () => {
  const TARGET = { method: 'POST', target: '/reports/7?page=2' }

  it('identifies the caller the gateway signed, with via set and the credential otherwise as sent', async () => {
    const { forwarder, authenticator } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    expect(await authenticator.read(passedOn({ 'forwarded-principal': value }), recordingContext())).toStrictEqual({
      outcome: 'identified',
      principal: { ...FORWARDED_CALLER, credential: { ...FORWARDED_CALLER.credential, via: 'k2' } },
    })
  })

  it('keeps a session credential a session on the far side of the gateway', async () => {
    const { forwarder, authenticator } = bench()
    const signedIn: Principal = { ...FORWARDED_CALLER, credential: { kind: 'session', id: 's-1', scopes: null, via: null } }
    const reading = (await authenticator.read(
      passedOn({ 'forwarded-principal': await forwarder.sign(signedIn, TARGET) }),
      recordingContext()
    )) as IdentifiedReading
    expect(reading.principal.credential).toEqual({ kind: 'session', id: 's-1', scopes: null, via: 'k2' })
  })

  it('freezes the reading and the principal', async () => {
    const { forwarder, authenticator } = bench()
    const reading = (await authenticator.read(
      passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }),
      recordingContext()
    )) as IdentifiedReading
    expect([reading, reading.principal, reading.principal.credential].map((part) => Object.isFrozen(part))).toEqual([true, true, true])
  })

  it('accepts a target with an encoded segment, read on both sides by the same function', async () => {
    const { forwarder, authenticator } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, { method: 'GET', target: '/reports/a%20b?q=%2F' })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }, 'GET', '/reports/a%20b?q=%2F'))).toBe('identified')
  })

  it('identifies the caller of a value signed for the service it was named as', async () => {
    const clock = handClock()
    const forBilling = createPrincipalForwarder({ keys: RING, audience: 'billing' }, { clock })
    const billing = forwardedPrincipal({ keys: RING, audience: 'billing' }, { clock })
    expect(await outcomeOf(billing, passedOn({ 'forwarded-principal': await forBilling.sign(FORWARDED_CALLER, TARGET) }))).toBe(
      'identified'
    )
  })

  it('refuses a value the gateway signed for another service', async () => {
    const { authenticator, clock } = bench()
    const forBilling = createPrincipalForwarder({ keys: RING, audience: 'billing' }, { clock })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forBilling.sign(FORWARDED_CALLER, TARGET) }))).toEqual([
      401,
      'forwarded-signature',
    ])
  })

  it('refuses a payload that names another audience under this service own key', async () => {
    const { authenticator, clock } = bench()
    const value = signForwarded(RING, 'k2', 'reports', forwardedPayload(clock.now(), { audience: 'billing' }))
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))).toEqual([401, 'forwarded-audience'])
  })

  for (const [label, method, target] of [
    ['another method', 'DELETE', '/reports/7?page=2'],
    ['another path', 'POST', '/reports/8?page=2'],
    ['another query', 'POST', '/reports/7?page=3'],
    ['no query', 'POST', '/reports/7'],
  ] as const) {
    it(`refuses a value presented with ${label}`, async () => {
      const { forwarder, authenticator } = bench()
      const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
      expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }, method, target))).toEqual([401, 'forwarded-target'])
    })
  }

  it('accepts a value up to its expiry and the default tolerance of ten seconds', async () => {
    const { forwarder, authenticator, clock } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    clock.shift(30000 + 10000)
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))).toBe('identified')
  })

  it('refuses an expired value one millisecond past the tolerance', async () => {
    const { forwarder, authenticator, clock } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    clock.shift(30000 + 10000 + 1)
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))).toEqual([401, 'forwarded-expired'])
  })

  it('refuses a value from the future, issued further ahead than the tolerance', async () => {
    const { forwarder, authenticator, clock } = bench()
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    clock.shift(-10001)
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))).toEqual([401, 'forwarded-expired'])
  })

  it('holds the times to the tolerance it is given', async () => {
    const { forwarder, authenticator, clock } = bench({ clockSkewMs: 0 })
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    clock.shift(30001)
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))).toEqual([401, 'forwarded-expired'])
  })

  it('accepts a lifetime of five minutes when it was told no longest one', async () => {
    const { authenticator, clock } = bench()
    const longLived = createPrincipalForwarder({ keys: RING, audience: 'reports', lifetimeMs: 300000 }, { clock })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await longLived.sign(FORWARDED_CALLER, TARGET) }))).toBe(
      'identified'
    )
  })

  it('refuses a lifetime longer than the longest it accepts', async () => {
    const { authenticator, clock } = bench({ maxLifetimeMs: 20000 })
    const longLived = createPrincipalForwarder({ keys: RING, audience: 'reports', lifetimeMs: 20001 }, { clock })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await longLived.sign(FORWARDED_CALLER, TARGET) }))).toEqual([
      401,
      'forwarded-malformed',
    ])
  })

  it('refuses a key the ring lacks', async () => {
    const { authenticator, clock } = bench()
    const stranger = createPrincipalForwarder({ keys: ringOf('k9'), audience: 'reports' }, { clock })
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await stranger.sign(FORWARDED_CALLER, TARGET) }))).toEqual([
      401,
      'forwarded-key-unknown',
    ])
  })

  it('refuses a payload that was changed after it was signed', async () => {
    const { forwarder, authenticator, clock } = bench()
    const [version, keyId, , mac] = (await forwarder.sign(FORWARDED_CALLER, TARGET)).split('.')
    const admin = forwardedPayload(clock.now(), { principal: { ...(forwardedPayload(0)['principal'] as object), roles: ['admin'] } })
    const forged = `${version}.${keyId}.${Buffer.from(JSON.stringify(admin)).toString('base64url')}.${mac}`
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': forged }))).toEqual([401, 'forwarded-signature'])
  })

  it('refuses a header a client wrote without the key', async () => {
    const { authenticator, clock } = bench()
    const guessed = signForwarded(ringOf('k2'), 'k2', 'reports', forwardedPayload(clock.now())).replace(/.{43}$/, 'A'.repeat(43))
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': guessed }))).toEqual([401, 'forwarded-signature'])
  })

  it('accepts a value signed under a key the service holds in a later place of its ring, as during a rotation', async () => {
    const { clock } = bench()
    const gateway = createPrincipalForwarder({ keys: ringOf('k3', 'k2'), audience: 'reports' }, { clock })
    const service = forwardedPrincipal({ keys: ringOf('k2', 'k3'), audience: 'reports' }, { clock })
    const reading = (await service.read(
      passedOn({ 'forwarded-principal': await gateway.sign(FORWARDED_CALLER, TARGET) }),
      recordingContext()
    )) as IdentifiedReading
    expect(reading.principal.credential.via).toBe('k3')
  })

  it('annotates and reports nothing, of a caller it accepts or of a header it refuses', async () => {
    const { forwarder, authenticator } = bench()
    const context = recordingContext()
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }), context)
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': 'v1.k2.e30.c2ln' }), context)
    expect({ annotations: context.annotations, reports: context.reports }).toEqual({ annotations: [], reports: [] })
  })
})

describe('forwardedPrincipal, a replay', () => {
  const TARGET = { method: 'POST', target: '/reports/7?page=2' }

  it('accepts the second presentation of a value without a store', async () => {
    const { forwarder, authenticator } = bench()
    const request = passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) })
    expect([await outcomeOf(authenticator, request), await outcomeOf(authenticator, request)]).toEqual(['identified', 'identified'])
  })

  it('refuses the second presentation of a value with a store', async () => {
    const { forwarder, authenticator } = bench({ store: true })
    const request = passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) })
    expect([await outcomeOf(authenticator, request), await outcomeOf(authenticator, request)]).toEqual([
      'identified',
      [401, 'forwarded-replayed'],
    ])
  })

  it('accepts a second signature of the same request, since a gateway that retries signs again', async () => {
    const { forwarder, authenticator } = bench({ store: true })
    const first = await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }))
    const second = await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }))
    expect([first, second]).toEqual(['identified', 'identified'])
  })

  it('marks an assertion as spent under the default prefix, for its remaining life, the tolerance and a minute', async () => {
    const { authenticator, clock, store } = bench({ store: true })
    const value = signForwarded(RING, 'k2', 'reports', forwardedPayload(clock.now()))
    clock.shift(12000)
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))
    expect(store.writes).toEqual([{ key: `identity:fwd:${assertionId('assertion')}`, value: '1', ttlMs: 18000 + 10000 + 60000 }])
  })

  it('writes under the prefix and with the tolerance it is given', async () => {
    const { authenticator, clock, store } = bench({ store: true, storePrefix: 'gateway', clockSkewMs: 0 })
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': signForwarded(RING, 'k2', 'reports', forwardedPayload(clock.now())) }))
    expect(store.writes).toEqual([{ key: `gateway:fwd:${assertionId('assertion')}`, value: '1', ttlMs: 30000 + 60000 }])
  })

  it('hands the store a whole number of milliseconds on a clock that reads fractions', async () => {
    const { authenticator, clock, store } = bench({ store: true })
    const value = signForwarded(RING, 'k2', 'reports', forwardedPayload(clock.now()))
    clock.shift(0.25)
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }))
    expect(store.writes.map((write) => write.ttlMs)).toEqual([100000])
  })

  it('keeps an assertion spent for as long as it could be presented: a replay at the last accepted instant is still refused', async () => {
    const { forwarder, authenticator, clock } = bench({ store: true })
    const request = passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) })
    await outcomeOf(authenticator, request)
    clock.shift(40000)
    expect(await outcomeOf(authenticator, request)).toEqual([401, 'forwarded-replayed'])
  })

  it('spends nothing for a value it refuses before the store is asked', async () => {
    const { forwarder, authenticator, store } = bench({ store: true })
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': value }, 'DELETE'))
    expect(store.writes).toEqual([])
  })

  it('refuses a store that answers something other than true, as a replay', async () => {
    const { forwarder, clock } = bench()
    const odd = {
      get: () => Promise.resolve(null),
      set: () => Promise.resolve(),
      compareAndSet: () => Promise.resolve('yes' as unknown as boolean),
    }
    const service = forwardedPrincipal({ keys: RING, audience: 'reports', store: odd }, { clock })
    expect(await outcomeOf(service, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }))).toEqual([
      401,
      'forwarded-replayed',
    ])
  })

  it('rejects with 503 when the store cannot be reached, and never lets the caller through', async () => {
    const { forwarder, authenticator, store } = bench({ store: true })
    store.fail()
    expect(await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }))).toEqual(
      UNAVAILABLE
    )
  })

  it('reports a store that cannot be reached once, as identity-store-failed, with the store own error', async () => {
    const { forwarder, authenticator, store } = bench({ store: true })
    const fault = new Error('connection reset')
    store.fail(fault)
    const context = recordingContext()
    await outcomeOf(authenticator, passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) }), context)
    expect(context.reports).toEqual([['identity-store-failed', fault]])
  })

  it('accepts the value again once the store is back, since the failed presentation spent nothing', async () => {
    const { forwarder, authenticator, store } = bench({ store: true })
    const request = passedOn({ 'forwarded-principal': await forwarder.sign(FORWARDED_CALLER, TARGET) })
    store.fail()
    await outcomeOf(authenticator, request)
    store.heal()
    expect(await outcomeOf(authenticator, request)).toBe('identified')
  })
})
