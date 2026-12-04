import type { AnyStep, Driven } from './__test-utils__/steps'
import type { Principal } from './types'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { chain } from '../service/pipeline'
import { callerOf } from './__test-utils__/authenticators'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { drive } from './__test-utils__/steps'
import { bearerToken } from './bearer-token'
import { ambientOrigin, requireRole, requireScope } from './caller-checks'
import { forwardedPrincipal } from './forwarded-principal'
import { optionalIdentity, requireIdentity } from './identity-step'
import { createPrincipalForwarder } from './principal-forwarder'
import { serviceKey } from './service-key'
import { sessionCookie } from './session-cookie'
import { createSessions } from './sessions'

const SITE = 'https://app.example'
const KEY = createHash('sha256').update('caller-checks-spec').digest('base64url')
const WIRING = [['failure', 'identity-step-missing']]
const NO_ORIGINS = '"origins" must be an array of 1 to 32 serialised origins.'
const NO_ORIGIN = 'must be a serialised origin such as "https://site.example".'

/**
 * Builds a step that puts something under `principal`, as an identity step does, without reading any credential.
 *
 * @param principal - What a later step finds in the context.
 * @returns The step.
 */
const placing =
  (principal: unknown): AnyStep =>
  (_request, _context, next) =>
    next({ principal })

/**
 * Builds a check from arguments no compiler has seen and gives back the lines of the error it threw.
 *
 * @param build - Builds the check.
 * @returns The problem lines, without their indent, or `null` when the check was built.
 */
const problems = (build: () => unknown): string[] | null => {
  try {
    build()
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

/**
 * Sends a request through steps and reads what a spec asserts on.
 *
 * @param steps - The steps, outermost first.
 * @param method - The request method.
 * @param headers - The request headers.
 * @returns The status and the annotations.
 */
const outcome = async (steps: readonly AnyStep[], method = 'POST', headers: Record<string, string> = {}): Promise<unknown[]> => {
  const { response, context }: Driven = await drive(steps, requestFor(method, '/settings/name', headers))
  return [response.status, context.annotations]
}

/**
 * Builds the caller a session stands for.
 *
 * @returns A principal with a credential of kind `session`.
 */
const visitor = (): Principal => callerOf('session')

describe('requireRole, its options', () => {
  it('throws a TypeError whose first line names the function', () => {
    expect(() => requireRole()).toThrow(new TypeError('Invalid requireRole options:\n  - "roles" must be 1 to 16 roles.'))
  })

  it('accepts sixteen roles', () => {
    expect(problems(() => requireRole(...Array.from({ length: 16 }, (_, index) => `role-${index}`)))).toBeNull()
  })

  it('refuses seventeen roles', () => {
    expect(problems(() => requireRole(...Array.from({ length: 17 }, (_, index) => `role-${index}`)))).toEqual([
      '"roles" must be 1 to 16 roles.',
    ])
  })

  it.each([['Domain Users'], [''], ['r'.repeat(65)], ['rôle'], [7]])('refuses the role %s by its place and never by its text', (role) => {
    expect(problems(() => requireRole('reader', role as string))).toEqual(['"roles[1]" must be 1 to 64 visible ASCII characters.'])
  })

  it('accepts a role of 64 characters', () => {
    expect(problems(() => requireRole('r'.repeat(64)))).toBeNull()
  })
})

describe('requireRole', () => {
  it('lets a caller through who has one of several roles', async () => {
    expect(await outcome([placing(callerOf('key', { roles: ['reader', 'publisher'] })), requireRole('admin', 'publisher')])).toEqual([
      200,
      [],
    ])
  })

  it('answers a caller with none of the roles 403 role-missing', async () => {
    expect(await outcome([placing(callerOf('key', { roles: ['reader'] })), requireRole('admin', 'publisher')])).toEqual([
      403,
      [['failure', 'role-missing']],
    ])
  })

  it('answers a caller without any role 403 role-missing', async () => {
    expect(await outcome([placing(callerOf('key', { roles: [] })), requireRole('admin')])).toEqual([403, [['failure', 'role-missing']]])
  })

  it('answers 500 identity-step-missing when no identity step ran', async () => {
    expect(await outcome([requireRole('admin') as AnyStep])).toEqual([500, WIRING])
  })

  it('answers 500 identity-step-missing when an optional identity step found nobody', async () => {
    expect(await outcome([placing(null), requireRole('admin')])).toEqual([500, WIRING])
  })

  it('answers every request without a credential 500 when it is chained behind an optional identity step', async () => {
    const visitors = optionalIdentity(
      [serviceKey({ realm: 'reports', keys: { ci: { secret: { reveal: () => KEY }, tenant: 'acme', roles: [], scopes: null } } })],
      {
        challenge: null,
      }
    )
    expect(await outcome([chain(visitors.step, requireRole('admin') as never) as AnyStep])).toEqual([500, WIRING])
  })
})

describe('requireScope, its options', () => {
  it.each([[''], ['s'.repeat(129)], ['deploys write'], [undefined], [['deploys:write']]])('refuses the scope %s', (scope) => {
    expect(() => requireScope(scope as string)).toThrow(
      new TypeError('Invalid requireScope options:\n  - "scope" must be 1 to 128 visible ASCII characters.')
    )
  })

  it('accepts a scope of 128 characters', () => {
    expect(problems(() => requireScope('s'.repeat(128)))).toBeNull()
  })
})

describe('requireScope', () => {
  /**
   * Builds a caller whose credential has scopes.
   *
   * @param scopes - The scopes, or `null` for a credential that narrows nothing.
   * @returns The step that puts the caller in the context.
   */
  const scoped = (scopes: readonly string[] | null): AnyStep =>
    placing(callerOf('key', { credential: { kind: 'key', id: 'ci', scopes, via: null } }))

  it('lets a caller through whose credential narrows nothing', async () => {
    expect(await outcome([scoped(null), requireScope('deploys:write')])).toEqual([200, []])
  })

  it('lets a caller through whose credential lists the scope', async () => {
    expect(await outcome([scoped(['deploys:read', 'deploys:write']), requireScope('deploys:write')])).toEqual([200, []])
  })

  it('answers a caller whose credential does not list the scope 403 scope-missing', async () => {
    expect(await outcome([scoped(['deploys:read']), requireScope('deploys:write')])).toEqual([403, [['failure', 'scope-missing']]])
  })

  it('answers a caller whose credential lists no scope at all 403 scope-missing', async () => {
    expect(await outcome([scoped([]), requireScope('deploys:write')])).toEqual([403, [['failure', 'scope-missing']]])
  })

  it('answers 500 identity-step-missing when no identity step ran', async () => {
    expect(await outcome([requireScope('deploys:write') as AnyStep])).toEqual([500, WIRING])
  })

  it('answers 500 identity-step-missing when an optional identity step found nobody', async () => {
    expect(await outcome([placing(null), requireScope('deploys:write')])).toEqual([500, WIRING])
  })
})

describe('ambientOrigin, its options', () => {
  it('throws a TypeError whose first line names the function', () => {
    expect(() => ambientOrigin([])).toThrow(new TypeError(`Invalid ambientOrigin options:\n  - ${NO_ORIGINS}`))
  })

  it.each([[undefined], ['https://app.example'], [Array.from({ length: 33 }, (_, index) => `https://app-${index}.example`)]])(
    'refuses %s as the list',
    (origins) => {
      expect(problems(() => ambientOrigin(origins as string[]))).toEqual([NO_ORIGINS])
    }
  )

  it('can never list the opaque origin null', () => {
    expect(problems(() => ambientOrigin([SITE, 'null']))).toEqual([`"origins[1]" ${NO_ORIGIN}`])
  })

  it.each([['https://app.example/'], ['app.example'], ['HTTPS://APP.EXAMPLE'], ['*'], [null]])('refuses the entry %s', (origin) => {
    expect(problems(() => ambientOrigin([origin as string]))).toEqual([`"origins[0]" ${NO_ORIGIN}`])
  })

  it('accepts thirty-two origins', () => {
    expect(problems(() => ambientOrigin(Array.from({ length: 32 }, (_, index) => `https://app-${index}.example`)))).toBeNull()
  })
})

describe('ambientOrigin', () => {
  const step = ambientOrigin([SITE, 'https://admin.example'])

  it('answers 500 identity-step-missing when no identity step ran', async () => {
    expect(await outcome([step as AnyStep], 'POST', { origin: SITE })).toEqual([500, WIRING])
  })

  it('answers 500 identity-step-missing for a context whose principal is neither a caller nor null', async () => {
    expect(await outcome([placing(undefined), step], 'POST', { origin: SITE })).toEqual([500, WIRING])
  })

  it('lets nobody through untouched', async () => {
    expect(await outcome([placing(null), step], 'POST', { origin: 'https://evil.example' })).toEqual([200, []])
  })

  it.each([['bearer'], ['key'], ['token'], ['client-certificate']])(
    'lets a %s credential through on POST without an Origin',
    async (kind) => {
      expect(await outcome([placing(callerOf(kind)), step])).toEqual([200, []])
    }
  )

  it.each([['GET'], ['HEAD'], ['OPTIONS']])('lets a session through on %s from another site', async (method) => {
    expect(await outcome([placing(visitor()), step], method, { origin: 'https://evil.example' })).toEqual([200, []])
  })

  it.each([['POST'], ['PUT'], ['PATCH'], ['DELETE'], ['QUERY']])('lets a session through on %s from a listed origin', async (method) => {
    expect(await outcome([placing(visitor()), step], method, { origin: 'https://admin.example' })).toEqual([200, []])
  })

  it.each([['POST'], ['PUT'], ['PATCH'], ['DELETE'], ['QUERY']])(
    'refuses a session on %s from an origin that is not listed',
    async (method) => {
      expect(await outcome([placing(visitor()), step], method, { origin: 'https://evil.example' })).toEqual([
        403,
        [['failure', 'origin-not-allowed']],
      ])
    }
  )

  it.each([['POST'], ['PUT'], ['PATCH'], ['DELETE'], ['QUERY']])('refuses a session on %s without an Origin', async (method) => {
    expect(await outcome([placing(visitor()), step], method)).toEqual([403, [['failure', 'origin-not-allowed']]])
  })

  it.each([['POST'], ['PUT'], ['PATCH'], ['DELETE'], ['QUERY']])(
    'refuses a session on %s whose Origin is the text null',
    async (method) => {
      expect(await outcome([placing(visitor()), step], method, { origin: 'null' })).toEqual([403, [['failure', 'origin-not-allowed']]])
    }
  )

  it.each([['https://app.example/'], ['https://APP.example'], ['https://app.example:443'], ['http://app.example']])(
    'compares the origin exactly: %s is not the listed one',
    async (origin) => {
      expect(await outcome([placing(visitor()), step], 'POST', { origin })).toEqual([403, [['failure', 'origin-not-allowed']]])
    }
  )
})

describe('ambientOrigin behind the real authenticators', () => {
  /**
   * Builds a service with a session, a signed token and a key in front of one origin check, and a cookie of a session of it.
   *
   * @returns The two steps, and the `cookie` header of a visitor who is signed in.
   */
  const service = async (): Promise<[steps: AnyStep[], cookie: string]> => {
    const sessions = createSessions({ keys: ringOf('k1') }, { clock: handClock() })
    const issued = await sessions.issue({ issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: [] }, recordingContext())
    const callers = requireIdentity(
      [
        sessionCookie(sessions, { refresh: 'keep' }),
        bearerToken({ verify: async () => ({ ok: true, principal: callerOf('bearer') }) }),
        serviceKey({ realm: 'reports', keys: { ci: { secret: { reveal: () => KEY }, tenant: 'acme', roles: [], scopes: null } } }),
      ],
      { challenge: 'Bearer' }
    )
    return [[callers.step as AnyStep, ambientOrigin([SITE])], (issued.cookies[0] as string).split(';', 1)[0] as string]
  }

  it('refuses a POST another site makes a browser send with the session cookie of a visitor', async () => {
    const [steps, cookie] = await service()
    expect(await outcome(steps, 'POST', { cookie, origin: 'https://evil.example' })).toEqual([
      403,
      [
        ['auth', 'session'],
        ['failure', 'origin-not-allowed'],
      ],
    ])
  })

  it('lets the same POST through from the site itself', async () => {
    const [steps, cookie] = await service()
    expect(await outcome(steps, 'POST', { cookie, origin: SITE })).toEqual([200, [['auth', 'session']]])
  })

  it('passes a bearer token untouched, whatever the origin', async () => {
    const [steps] = await service()
    expect(await outcome(steps, 'POST', { authorization: 'Bearer aaa.bbb.ccc', origin: 'https://evil.example' })).toEqual([
      200,
      [['auth', 'bearer']],
    ])
  })

  it('passes a service key untouched, without an origin', async () => {
    const [steps] = await service()
    expect(await outcome(steps, 'DELETE', { 'x-api-key': KEY })).toEqual([200, [['auth', 'key']]])
  })

  it('holds a session credential a gateway forwarded to the listed origins too', async () => {
    const clock = handClock()
    const ring = ringOf('g1')
    const value = await createPrincipalForwarder({ keys: ring, audience: 'reports' }, { clock }).sign(visitor(), {
      method: 'POST',
      target: '/settings/name',
    })
    const behind = requireIdentity([forwardedPrincipal({ keys: ring, audience: 'reports' }, { clock })], { challenge: null })
    expect(await outcome([behind.step as AnyStep, ambientOrigin([SITE])], 'POST', { 'forwarded-principal': value })).toEqual([
      403,
      [
        ['auth', 'forwarded'],
        ['failure', 'origin-not-allowed'],
      ],
    ])
  })

  it('lets a forwarded session credential through when the gateway passed a listed Origin on', async () => {
    const clock = handClock()
    const ring = ringOf('g1')
    const value = await createPrincipalForwarder({ keys: ring, audience: 'reports' }, { clock }).sign(visitor(), {
      method: 'POST',
      target: '/settings/name',
    })
    const behind = requireIdentity([forwardedPrincipal({ keys: ring, audience: 'reports' }, { clock })], { challenge: null })
    expect(await outcome([behind.step as AnyStep, ambientOrigin([SITE])], 'POST', { 'forwarded-principal': value, origin: SITE })).toEqual([
      200,
      [['auth', 'forwarded']],
    ])
  })
})
