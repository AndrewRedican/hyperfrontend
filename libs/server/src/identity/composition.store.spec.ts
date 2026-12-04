import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { KeyValueStore } from '../store/index'
import type { RecordingContext } from './__test-utils__/requests'
import type { Authenticator, IdentityStore, PrincipalForwarder, Sessions } from './index'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { isStoreError, memoryKeyValueStore, tenantTextStore } from '../store/index'
import { FORWARDED_CALLER } from './__test-utils__/forwarded'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { carrying, cookiePair, WHO } from './__test-utils__/sessions'
import { createPrincipalForwarder, createSessions, forwardedPrincipal } from './index'

/** One key-value store of the store entry on a hand clock, as two instances of a service share it. */
interface Shared {
  /** The clock the store and both instances read. */
  readonly clock: HandClock
  /** The key-value store. */
  readonly keyValue: KeyValueStore
  /**
   * Binds the store to a tenant, as each instance does for itself, and hands it over typed as what the identity entry takes.
   *
   * @param tenant - The service's own constant; `my-service` when omitted.
   * @returns The bridge, which compiles only while a text store is assignable to an identity store.
   */
  bridge(tenant?: string): IdentityStore
}

const RING = ringOf('k1')
const TARGET = { method: 'POST', target: '/reports/7?page=2' }
const REVOCATION_LIFETIME = 2592060000

/**
 * Builds the shared store.
 *
 * @param maxEntries - The most entries the store holds; its default when omitted.
 * @returns The store, its clock and the way an instance binds it.
 */
const shared = (maxEntries?: number): Shared => {
  const clock = handClock()
  const keyValue = memoryKeyValueStore({ maxEntries }, { now: clock.now })
  return { clock, keyValue, bridge: (tenant = 'my-service') => tenantTextStore(keyValue, tenant) }
}

/**
 * Builds the sessions of one instance over the shared store.
 *
 * @param world - The shared store and its clock.
 * @param tenant - The tenant this instance binds the store to; `my-service` when omitted.
 * @returns Sessions that revoke through the bridge of that tenant.
 */
const sessionsOn = (world: Shared, tenant?: string): Sessions =>
  createSessions({ keys: RING, store: world.bridge(tenant) }, { clock: world.clock })

/**
 * Signs the usual caller in.
 *
 * @param sessions - The sessions of the instance that signs in.
 * @returns The session's id and the `cookie` header that carries it back.
 */
const signIn = async (sessions: Sessions): Promise<{ id: string; cookie: string }> => {
  const issued = await sessions.issue(WHO, recordingContext())
  return { id: issued.session.id, cookie: cookiePair(issued.cookies[0]) }
}

/**
 * Reads the state a cookie has at an instance.
 *
 * @param sessions - The sessions of the instance that reads.
 * @param cookie - The `cookie` header.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns The state of the reading, or the status and code the read rejected with.
 */
const stateOf = (sessions: Sessions, cookie: string, context: RecordingContext = recordingContext()): Promise<unknown> =>
  sessions.read(carrying(cookie), context).then(
    (reading) => reading.state,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

/**
 * Builds a gateway that signs for the service named `reports`, and that service's authenticator over the shared store.
 *
 * @param world - The shared store and its clock.
 * @returns The signer and the authenticator of one instance.
 */
const gatewayOn = (world: Shared): { forwarder: PrincipalForwarder; authenticator: Authenticator } => ({
  forwarder: createPrincipalForwarder({ keys: RING, audience: 'reports' }, { clock: world.clock }),
  authenticator: forwardedPrincipal({ keys: RING, audience: 'reports', store: world.bridge() }, { clock: world.clock }),
})

/**
 * Presents a forwarded value to an authenticator.
 *
 * @param authenticator - The service's authenticator.
 * @param value - The value of the `Forwarded-Principal` header.
 * @param context - The context to read with; a fresh one when omitted.
 * @returns `'identified'`, the status and code of a refusal, or the status and code the read rejected with.
 */
const presented = (authenticator: Authenticator, value: string, context: RecordingContext = recordingContext()): Promise<unknown> =>
  Promise.resolve(authenticator.read(requestFor(TARGET.method, TARGET.target, { 'forwarded-principal': value }), context)).then(
    (reading) => (reading.outcome === 'refused' ? [reading.status, reading.code] : reading.outcome),
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('sessions over a text store of the store entry', () => {
  it('reads a session as valid before it is revoked', async () => {
    const sessions = sessionsOn(shared())
    const { cookie } = await signIn(sessions)
    expect(await stateOf(sessions, cookie)).toBe('valid')
  })

  it('refuses a session that was revoked by its id', async () => {
    const sessions = sessionsOn(shared())
    const { id, cookie } = await signIn(sessions)
    await sessions.revoke({ id }, recordingContext())
    expect(await stateOf(sessions, cookie)).toBe('revoked')
  })

  it('keeps the revocation as one byte under the tenant of the service, for thirty days and a minute', async () => {
    const world = shared()
    const sessions = sessionsOn(world)
    const { id } = await signIn(sessions)
    await sessions.revoke({ id }, recordingContext())
    const entry = await world.keyValue.get('my-service', `identity:sid:${id}`)
    expect(entry === null ? null : { value: [...entry.value], lifetime: (entry.expiresAt ?? 0) - world.clock.now() }).toEqual({
      value: [49],
      lifetime: REVOCATION_LIFETIME,
    })
  })

  it('refuses every session of a caller that was revoked, and accepts the one issued afterwards', async () => {
    const sessions = sessionsOn(shared())
    const before = await signIn(sessions)
    await sessions.revoke({ issuer: WHO.issuer, subject: WHO.subject }, recordingContext())
    const after = await signIn(sessions)
    expect([await stateOf(sessions, before.cookie), await stateOf(sessions, after.cookie)]).toEqual(['revoked', 'valid'])
  })

  it('refuses at one instance a session that was revoked at another, each with a bridge of its own', async () => {
    const world = shared()
    const [first, second] = [sessionsOn(world), sessionsOn(world)]
    const { id, cookie } = await signIn(first)
    await second.revoke({ id }, recordingContext())
    expect([await stateOf(first, cookie), await stateOf(second, cookie)]).toEqual(['revoked', 'revoked'])
  })

  it('refuses at one instance every session of a caller that was revoked at another', async () => {
    const world = shared()
    const [first, second] = [sessionsOn(world), sessionsOn(world)]
    const { cookie } = await signIn(first)
    await second.revoke({ issuer: WHO.issuer, subject: WHO.subject }, recordingContext())
    expect(await stateOf(first, cookie)).toBe('revoked')
  })

  it('lets the revocation run out on the clock of the store', async () => {
    const world = shared()
    const sessions = sessionsOn(world)
    const { id } = await signIn(sessions)
    await sessions.revoke({ id }, recordingContext())
    world.clock.shift(REVOCATION_LIFETIME - 1)
    const before = await world.bridge().get(`identity:sid:${id}`)
    world.clock.shift(1)
    expect({ before, after: await world.bridge().get(`identity:sid:${id}`) }).toEqual({ before: '1', after: null })
  })

  it('keeps what a service revoked apart from a service bound to another tenant of the same store', async () => {
    const world = shared()
    const [mine, other] = [sessionsOn(world), sessionsOn(world, 'other-service')]
    const { id, cookie } = await signIn(mine)
    await other.revoke({ id }, recordingContext())
    expect([await stateOf(mine, cookie), await stateOf(other, cookie)]).toEqual(['valid', 'revoked'])
  })

  it('answers 503 and reports the code of the store when the store is at its bound', async () => {
    const world = shared(1)
    const sessions = sessionsOn(world)
    await world.keyValue.set('my-service', 'rate/anonymous/bucket', new Uint8Array([49]))
    const { id } = await signIn(sessions)
    const context = recordingContext()
    const refused = await sessions.revoke({ id }, context).then(
      () => 'resolved',
      (error: HttpError) => ({ status: error.status, code: error.code })
    )
    expect({ refused, reported: context.reports.map(([code, error]) => [code, isStoreError(error) ? error.code : null]) }).toEqual({
      refused: { status: 503, code: 'identity-unavailable' },
      reported: [['identity-store-failed', 'store-full']],
    })
  })
})

describe('forwarded principals over a text store of the store entry', () => {
  it('accepts the first presentation of a value and refuses its replay', async () => {
    const { forwarder, authenticator } = gatewayOn(shared())
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    expect([await presented(authenticator, value), await presented(authenticator, value)]).toEqual([
      'identified',
      [401, 'forwarded-replayed'],
    ])
  })

  it('refuses at one instance the replay of a value another instance accepted', async () => {
    const world = shared()
    const [first, second] = [gatewayOn(world), gatewayOn(world)]
    const value = await first.forwarder.sign(FORWARDED_CALLER, TARGET)
    expect([await presented(first.authenticator, value), await presented(second.authenticator, value)]).toEqual([
      'identified',
      [401, 'forwarded-replayed'],
    ])
  })

  it('accepts one of ten presentations of one value started together', async () => {
    const { forwarder, authenticator } = gatewayOn(shared())
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => presented(authenticator, value)))
    expect(outcomes.filter((outcome) => outcome === 'identified').length).toBe(1)
  })

  it('accepts a second signature of the same request, which is a value of its own', async () => {
    const { forwarder, authenticator } = gatewayOn(shared())
    const first = await presented(authenticator, await forwarder.sign(FORWARDED_CALLER, TARGET))
    expect([first, await presented(authenticator, await forwarder.sign(FORWARDED_CALLER, TARGET))]).toEqual(['identified', 'identified'])
  })

  it('keeps the single-use mark as one byte under the tenant of the service, with a lifetime', async () => {
    const world = shared()
    const { forwarder, authenticator } = gatewayOn(world)
    const value = await forwarder.sign(FORWARDED_CALLER, TARGET)
    await presented(authenticator, value)
    const { id } = JSON.parse(Buffer.from(value.split('.')[2] ?? '', 'base64url').toString('utf8')) as { id: string }
    const entry = await world.keyValue.get('my-service', `identity:fwd:${id}`)
    expect(entry === null ? null : { value: [...entry.value], expires: (entry.expiresAt ?? 0) > world.clock.now() }).toEqual({
      value: [49],
      expires: true,
    })
  })

  it('answers 503 and reports the code of the store when the store is at its bound', async () => {
    const world = shared(1)
    const { forwarder, authenticator } = gatewayOn(world)
    await world.keyValue.set('my-service', 'rate/anonymous/bucket', new Uint8Array([49]))
    const context = recordingContext()
    const outcome = await presented(authenticator, await forwarder.sign(FORWARDED_CALLER, TARGET), context)
    expect({ outcome, reported: context.reports.map(([code, error]) => [code, isStoreError(error) ? error.code : null]) }).toEqual({
      outcome: { status: 503, code: 'identity-unavailable' },
      reported: [['identity-store-failed', 'store-full']],
    })
  })
})
