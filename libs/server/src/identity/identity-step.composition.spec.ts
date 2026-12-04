import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { MemoryStore } from './__test-utils__/memory-store'
import type { AnyStep, Driven } from './__test-utils__/steps'
import type { Authenticator, IdentityOptions, Principal, Sessions } from './types'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { callerOf } from './__test-utils__/authenticators'
import { FORWARDED_CALLER } from './__test-utils__/forwarded'
import { memoryStore } from './__test-utils__/memory-store'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { drive } from './__test-utils__/steps'
import { bearerToken } from './bearer-token'
import { forwardedPrincipal } from './forwarded-principal'
import { optionalIdentity, requireIdentity } from './identity-step'
import { createPrincipalForwarder } from './principal-forwarder'
import { serviceKey } from './service-key'
import { sessionCookie } from './session-cookie'
import { createSessions } from './sessions'

/** The four real authenticators of a service and a valid credential for each. */
interface Bench {
  /** The clock every part reads. */
  readonly clock: HandClock
  /** The store sessions are revocable through. */
  readonly store: MemoryStore
  /** The sessions behind the cookie authenticator. */
  readonly sessions: Sessions
  /** The authenticator for `X-Api-Key`. */
  readonly key: Authenticator
  /** The authenticator for a signed token; it accepts the one token `aaa.bbb.ccc`. */
  readonly bearer: Authenticator
  /** The authenticator for a forwarded principal. */
  readonly forwarded: Authenticator
  /** The authenticator for the session cookie. */
  readonly session: Authenticator
  /** The headers of a valid credential of each kind, for `GET /reports`. */
  readonly valid: Readonly<Record<'key' | 'bearer' | 'forwarded' | 'session', Record<string, string>>>
}

const KEY = createHash('sha256').update('composition-spec').digest('base64url')
const WRONG_KEY = createHash('sha256').update('composition-spec, wrong').digest('base64url')
const UNCLAIMED = [['failure', 'credential-unclaimed']]
const AMBIGUOUS = [['failure', 'credential-ambiguous']]

/**
 * Builds the four authenticators the tier ships besides the registry token, on one clock, and a valid credential for each.
 *
 * @returns The authenticators and the headers that present each credential.
 */
const bench = async (): Promise<Bench> => {
  const clock = handClock()
  const store = memoryStore(clock)
  const sessions = createSessions({ keys: ringOf('k1'), store }, { clock })
  const issued = await sessions.issue(
    { issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] },
    recordingContext()
  )
  const gateway = ringOf('g1')
  const signed = await createPrincipalForwarder({ keys: gateway, audience: 'reports' }, { clock }).sign(FORWARDED_CALLER, {
    method: 'GET',
    target: '/reports',
  })
  return {
    clock,
    store,
    sessions,
    key: serviceKey({
      realm: 'reports',
      keys: { ci: { secret: { reveal: () => KEY }, tenant: 'acme', roles: ['deployer'], scopes: null } },
    }),
    bearer: bearerToken({
      verify: async (token) =>
        token === 'aaa.bbb.ccc' ? { ok: true, principal: callerOf('bearer') } : { ok: false, code: 'token-signature' },
    }),
    forwarded: forwardedPrincipal({ keys: gateway, audience: 'reports' }, { clock }),
    session: sessionCookie(sessions, { refresh: 'keep' }),
    valid: {
      key: { 'x-api-key': KEY },
      bearer: { authorization: 'Bearer aaa.bbb.ccc' },
      forwarded: { 'forwarded-principal': signed },
      session: { cookie: (issued.cookies[0] as string).split(';', 1)[0] as string },
    },
  }
}

/**
 * Sends `GET /reports` through a step that requires a caller.
 *
 * @param authenticators - The authenticators, in listed order.
 * @param headers - The request headers.
 * @param options - The options of the step; no challenge when omitted.
 * @returns What the request left behind.
 */
const required = (
  authenticators: readonly Authenticator[],
  headers: Record<string, string>,
  options: IdentityOptions = { challenge: null }
): Promise<Driven> => drive([requireIdentity(authenticators, options).step as AnyStep], requestFor('GET', '/reports', headers))

/**
 * Sends `GET /reports` through a step that lets a request without a credential through as nobody.
 *
 * @param authenticators - The authenticators, in listed order.
 * @param headers - The request headers.
 * @returns What the request left behind.
 */
const optional = (authenticators: readonly Authenticator[], headers: Record<string, string>): Promise<Driven> =>
  drive([optionalIdentity(authenticators, { challenge: null }).step as AnyStep], requestFor('GET', '/reports', headers))

/**
 * Reads the outcome of a request as a spec states it.
 *
 * @param driven - What a request left behind.
 * @returns The status, the annotations and the kind of credential of each caller the handler saw.
 */
const told = (driven: Driven): unknown[] => [
  driven.response.status,
  driven.context.annotations,
  driven.callers.map((caller) => (caller as Principal | null)?.credential.kind ?? null),
]

describe('real authenticators, each alone', () => {
  it.each([['key'], ['bearer'], ['forwarded'], ['session']] as const)('identifies the caller of a valid %s credential', async (name) => {
    const all = await bench()
    const kind = name === 'forwarded' ? 'bearer' : name
    expect(told(await required([all.session, all.key, all.bearer, all.forwarded], all.valid[name]))).toEqual([
      200,
      [['auth', name]],
      [kind],
    ])
  })

  it('answers a request without any credential 401 unauthenticated', async () => {
    const all = await bench()
    expect(told(await required([all.session, all.key, all.bearer, all.forwarded], {}))).toEqual([401, [['failure', 'unauthenticated']], []])
  })
})

describe('real authenticators, explicit beats ambient', () => {
  it.each([['the cookie listed first'], ['the key listed first']])(
    'reads the key and not the session cookie beside it, %s',
    async (order) => {
      const all = await bench()
      const listed = order === 'the cookie listed first' ? [all.session, all.key] : [all.key, all.session]
      expect(told(await required(listed, { ...all.valid.session, ...all.valid.key }))).toEqual([200, [['auth', 'key']], ['key']])
    }
  )

  it('does not rotate a due session it did not read', async () => {
    const all = await bench()
    all.clock.shift(300000)
    const { response } = await required([all.session, all.bearer], { ...all.valid.session, ...all.valid.bearer })
    expect(response.cookies).toBeUndefined()
  })
})

describe('real authenticators, a credential that reads as refused', () => {
  it.each([['the cookie listed first'], ['the key listed first']])(
    'answers a wrong key 401 key-unknown although a valid session is presented beside it, %s',
    async (order) => {
      const all = await bench()
      const listed = order === 'the cookie listed first' ? [all.session, all.key] : [all.key, all.session]
      expect(told(await required(listed, { ...all.valid.session, 'x-api-key': WRONG_KEY }))).toEqual([
        401,
        [['failure', 'key-unknown']],
        [],
      ])
    }
  )

  it('answers a wrong key 401 from an optional step: a wrong credential is never an anonymous request', async () => {
    const all = await bench()
    expect(told(await optional([all.key, all.session], { 'x-api-key': WRONG_KEY }))).toEqual([401, [['failure', 'key-unknown']], []])
  })

  it('answers a token the verifier turns down 401 with the code of the verifier, beside a valid session', async () => {
    const all = await bench()
    const headers = { ...all.valid.session, authorization: 'Bearer xxx.yyy.zzz' }
    expect(told(await optional([all.session, all.bearer], headers))).toEqual([401, [['failure', 'token-signature']], []])
  })

  it('answers a revoked session 401 from an optional step, with the line that clears it', async () => {
    const all = await bench()
    await all.sessions.revoke({ issuer: 'https://issuer.example', subject: 'u-1' }, recordingContext())
    const driven = await optional([all.session, all.key], all.valid.session)
    expect([driven.response.status, driven.response.cookies, driven.callers]).toEqual([
      401,
      ['__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'],
      [],
    ])
  })
})

describe('real authenticators, an Authorization header none of them claims', () => {
  it('answers a bearer value that is no signed token 401 credential-unclaimed', async () => {
    const all = await bench()
    expect(told(await optional([all.bearer, all.key], { authorization: 'Bearer opaque-token' }))).toEqual([401, UNCLAIMED, []])
  })

  it.each([['key'], ['forwarded'], ['session']] as const)('does not let a valid %s credential rescue the request', async (name) => {
    const all = await bench()
    const headers = { ...all.valid[name], authorization: 'Basic dXNlcjpwYXNz' }
    expect(told(await required([all.session, all.key, all.bearer, all.forwarded], headers))).toEqual([401, UNCLAIMED, []])
  })

  it('refuses a forwarded principal beside an Authorization header when no listed authenticator reads that header', async () => {
    const all = await bench()
    const headers = { ...all.valid.forwarded, ...all.valid.bearer }
    expect(told(await required([all.forwarded], headers))).toEqual([401, UNCLAIMED, []])
  })

  it('lets the key through once the scheme of the header is listed in ignoreSchemes, and only then', async () => {
    const all = await bench()
    const headers = { ...all.valid.key, authorization: 'Basic dXNlcjpwYXNz' }
    const ignoring = await required([all.key, all.bearer], headers, { challenge: null, ignoreSchemes: ['Basic'] })
    expect([told(ignoring), told(await required([all.key, all.bearer], headers))]).toEqual([
      [200, [['auth', 'key']], ['key']],
      [401, UNCLAIMED, []],
    ])
  })
})

describe('real authenticators, two explicit credentials on one request', () => {
  it.each([['the key listed first'], ['the token listed first']])(
    'answers a valid key beside a valid token 401 credential-ambiguous, %s',
    async (order) => {
      const all = await bench()
      const listed = order === 'the key listed first' ? [all.key, all.bearer] : [all.bearer, all.key]
      expect(told(await required(listed, { ...all.valid.key, ...all.valid.bearer }))).toEqual([401, AMBIGUOUS, []])
    }
  )

  it.each([['the gateway listed first'], ['the token listed first']])(
    'answers a Forwarded-Principal header beside a claimed Authorization header 401 credential-ambiguous, %s',
    async (order) => {
      const all = await bench()
      const listed = order === 'the gateway listed first' ? [all.forwarded, all.bearer] : [all.bearer, all.forwarded]
      expect(told(await required(listed, { ...all.valid.forwarded, ...all.valid.bearer }))).toEqual([401, AMBIGUOUS, []])
    }
  )

  it('answers a Forwarded-Principal header beside a key 401 credential-ambiguous when both authenticators are listed', async () => {
    const all = await bench()
    expect(told(await required([all.key, all.forwarded], { ...all.valid.forwarded, ...all.valid.key }))).toEqual([401, AMBIGUOUS, []])
  })

  it('answers the same pair 401 credential-ambiguous when only the gateway is listed, from the authenticator itself', async () => {
    const all = await bench()
    expect(told(await required([all.forwarded], { ...all.valid.forwarded, ...all.valid.key }))).toEqual([401, AMBIGUOUS, []])
  })

  it('answers three credentials at once 401 from an optional step, never as nobody', async () => {
    const all = await bench()
    const headers = { ...all.valid.session, ...all.valid.key, ...all.valid.bearer }
    expect(told(await optional([all.session, all.key, all.bearer], headers))).toEqual([401, AMBIGUOUS, []])
  })
})

describe('real authenticators, their names', () => {
  it('refuses two authenticators of one kind in a step, since they share a name', async () => {
    const all = await bench()
    const other = serviceKey({
      realm: 'other',
      keys: { ops: { secret: { reveal: () => WRONG_KEY }, tenant: 'acme', roles: [], scopes: null } },
    })
    expect(() => requireIdentity([all.key, all.session, other], { challenge: null })).toThrow(
      new TypeError('Invalid requireIdentity options:\n  - "authenticators" must not hold two authenticators of one name.')
    )
  })
})
