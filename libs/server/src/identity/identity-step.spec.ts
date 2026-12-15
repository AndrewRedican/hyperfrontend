import type { AuthenticatorScript, ScriptedAuthenticator } from './__test-utils__/authenticators'
import type { AnyStep, Driven } from './__test-utils__/steps'
import type { Authenticator, IdentityOptions, Principal } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { callerOf, scripted } from './__test-utils__/authenticators'
import { requestFor } from './__test-utils__/requests'
import { drive, wire } from './__test-utils__/steps'
import { optionalIdentity, requireIdentity } from './identity-step'

const UNAUTHORIZED = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
const CLEAR_A = 'a=; Max-Age=0'
const CLEAR_B = 'b=; Max-Age=0'

/**
 * Sends one request through a step that requires a caller.
 *
 * @param authenticators - The authenticators of the step.
 * @param headers - The request headers.
 * @param options - The options of the step; the challenge `Bearer` when omitted.
 * @returns What the request left behind.
 */
const required = (
  authenticators: readonly Authenticator[],
  headers: Record<string, string> = {},
  options: IdentityOptions = { challenge: 'Bearer' }
): Promise<Driven> => drive([requireIdentity(authenticators, options).step as AnyStep], requestFor('GET', '/reports', headers))

/**
 * Sends one request through a step that lets nobody through as nobody.
 *
 * @param authenticators - The authenticators of the step.
 * @param headers - The request headers.
 * @param options - The options of the step; the challenge `Bearer` when omitted.
 * @returns What the request left behind.
 */
const optional = (
  authenticators: readonly Authenticator[],
  headers: Record<string, string> = {},
  options: IdentityOptions = { challenge: 'Bearer' }
): Promise<Driven> => drive([optionalIdentity(authenticators, options).step as AnyStep], requestFor('GET', '/reports', headers))

/**
 * Reads the outcome of a request as a spec states it: the status, the failure and auth annotations, and the codes of the reports.
 *
 * @param driven - What a request left behind.
 * @returns The three.
 */
const told = (driven: Driven): unknown[] => [
  driven.response.status,
  driven.context.annotations,
  driven.context.reports.map(([code]) => code),
]

/**
 * Builds an ambient authenticator.
 *
 * @param name - Its name.
 * @param script - What it returns.
 * @returns The authenticator.
 */
const ambient = (name: string, script: AuthenticatorScript = {}): ScriptedAuthenticator => scripted(name, { ...script, ambient: true })

describe('an identity step, a second one in the pipeline', () => {
  it.each([
    ['requireIdentity', requireIdentity],
    ['optionalIdentity', optionalIdentity],
  ] as const)('answers 500 identity-step-repeated from %s when the context already holds a caller', async (_name, build) => {
    const inner = build([scripted('inner')], { challenge: null }).step as AnyStep
    expect(
      told(await drive([requireIdentity([scripted('outer')], { challenge: null }).step as AnyStep, inner], requestFor('GET', '/')))
    ).toEqual([
      500,
      [
        ['auth', 'outer'],
        ['failure', 'identity-step-repeated'],
      ],
      [],
    ])
  })

  it('answers 500 identity-step-repeated behind an optional step that found nobody, and asks no authenticator', async () => {
    const outer = optionalIdentity([scripted('outer', { claims: false })], { challenge: null }).step as AnyStep
    const inner = scripted('inner')
    const driven = await drive([outer, requireIdentity([inner], { challenge: null }).step as AnyStep], requestFor('GET', '/'))
    expect([told(driven), inner.calls]).toEqual([[500, [['failure', 'identity-step-repeated']], []], { claims: 0, read: 0 }])
  })
})

describe('an identity step, who claims', () => {
  it('asks every authenticator once, in listed order, explicit and ambient alike', async () => {
    const asked: string[] = []
    const noting = (name: string, script: AuthenticatorScript = {}): ScriptedAuthenticator =>
      scripted(name, { ...script, claims: () => (asked.push(name), false) })
    await optional([
      noting('cookie', { ambient: true }),
      noting('key'),
      noting('bearer', { authorization: true }),
      noting('other', { ambient: true }),
    ])
    expect(asked).toEqual(['cookie', 'key', 'bearer', 'other'])
  })

  it('asks an authenticator once even when it goes on to read', async () => {
    const key = scripted('key')
    await required([key])
    expect(key.calls).toEqual({ claims: 1, read: 1 })
  })

  it.each([[1], ['yes'], [{}], [[]]])('does not count a claim of %s, which is truthy and not true', async (claims) => {
    const key = scripted('key', { claims })
    const { response } = await required([key])
    expect([response.status, key.calls.read]).toEqual([401, 0])
  })

  it('does not catch a claims that throws: the boundary of the kernel answers 500', async () => {
    const broken = scripted('key', {
      claims: () => {
        throw new Error('broken')
      },
    })
    expect(told(await optional([broken]))).toEqual([500, [['failure', 'internal']], ['step-failed']])
  })
})

describe('an identity step, an Authorization header nobody claimed', () => {
  it('refuses the header alone with 401 credential-unclaimed and the challenge', async () => {
    const driven = await optional([scripted('bearer', { authorization: true, claims: false })], { authorization: 'Bearer opaque' })
    expect([wire(driven.response), driven.context.annotations]).toEqual([
      { status: 401, headers: { ...UNAUTHORIZED, 'WWW-Authenticate': 'Bearer' }, cookies: [], body: 'Unauthorized' },
      [['failure', 'credential-unclaimed']],
    ])
  })

  it('refuses the header beside a credential another authenticator claimed, and reads nothing', async () => {
    const key = scripted('key')
    const { response } = await required([key, scripted('bearer', { authorization: true, claims: false })], {
      authorization: 'Bearer opaque',
    })
    expect([response.status, key.calls.read]).toEqual([401, 0])
  })

  it('refuses the header beside an ambient credential, and reads nothing', async () => {
    const cookie = ambient('session')
    const { context } = await required([cookie], { authorization: 'Basic dXNlcjpwYXNz' })
    expect([context.annotations, cookie.calls.read]).toEqual([[['failure', 'credential-unclaimed']], 0])
  })

  it('is not satisfied by a claim of an authenticator that does not read Authorization', async () => {
    expect(told(await required([scripted('key', { authorization: false })], { authorization: 'Bearer opaque' }))).toEqual([
      401,
      [['failure', 'credential-unclaimed']],
      [],
    ])
  })

  it('lets a header through that an authenticator reading Authorization claimed', async () => {
    expect(told(await required([scripted('bearer', { authorization: true })], { authorization: 'Bearer opaque' }))).toEqual([
      200,
      [['auth', 'bearer']],
      [],
    ])
  })

  it.each([['Basic dXNlcjpwYXNz'], ['basic dXNlcjpwYXNz'], ['BASIC'], ['Basic two words']])(
    'treats %s as absent when its scheme is listed in ignoreSchemes, whatever the case',
    async (authorization) => {
      const driven = await optional([scripted('key', { claims: false })], { authorization }, { challenge: null, ignoreSchemes: ['BaSiC'] })
      expect([driven.response.status, driven.callers]).toEqual([200, [null]])
    }
  )

  it('takes the text before the first space as the scheme, so a Digest header listed as digest is ignored', async () => {
    const options = { challenge: null, ignoreSchemes: ['digest'] }
    const driven = await required([scripted('key')], { authorization: 'Digest username="x", realm="y"' }, options)
    expect(told(driven)).toEqual([200, [['auth', 'key']], []])
  })

  it.each([['Digest abc'], ['Negotiate abc']])(
    'treats %s as absent when ignoreSchemes lists its scheme among others',
    async (authorization) => {
      const options = { challenge: null, ignoreSchemes: ['digest', 'negotiate'] }
      expect(told(await required([scripted('key')], { authorization }, options))).toEqual([200, [['auth', 'key']], []])
    }
  )

  it('refuses a scheme that is not listed although another is', async () => {
    const options = { challenge: null, ignoreSchemes: ['digest'] }
    expect(told(await required([scripted('key')], { authorization: 'Negotiate abc' }, options))).toEqual([
      401,
      [['failure', 'credential-unclaimed']],
      [],
    ])
  })

  it.each([['\tBearer abc'], [''], [' Bearer abc'], ['Béarer abc'], ['=abc']])(
    'refuses the unreadable header %j, whose scheme no list can name',
    async (authorization) => {
      const options = { challenge: null, ignoreSchemes: ['bearer', 'basic'] }
      expect((await optional([scripted('key')], { authorization }, options)).context.annotations).toEqual([
        ['failure', 'credential-unclaimed'],
      ])
    }
  )
})

describe('an identity step, explicit credentials', () => {
  it.each([[['key', 'bearer']], [['bearer', 'key']]])(
    'refuses two explicit claims listed as %j with 401 credential-ambiguous',
    async (names) => {
      const listed = names.map((name) => scripted(name, { authorization: name === 'bearer' }))
      const driven = await required(listed, { authorization: 'Bearer aaa.bbb.ccc', 'x-api-key': 'k' })
      expect([told(driven), listed.map((entry) => entry.calls.read)]).toEqual([
        [401, [['failure', 'credential-ambiguous']], []],
        [0, 0],
      ])
    }
  )

  it('refuses two explicit claims from an optional step as well, never as nobody', async () => {
    const driven = await optional([scripted('key'), scripted('token')])
    expect([driven.response.status, driven.callers]).toEqual([401, []])
  })

  it('hands the caller of the one explicit claim to the rest of the pipeline', async () => {
    const driven = await required([scripted('key', { reading: { outcome: 'identified', principal: callerOf('key', { subject: 'ci' }) } })])
    expect((driven.callers[0] as Principal).subject).toBe('ci')
  })

  it('answers a reading refused with 401 with that status, its code as the failure and the challenge', async () => {
    const driven = await required([scripted('key', { reading: { outcome: 'refused', status: 401, code: 'key-unknown' } })])
    expect([wire(driven.response), driven.context.annotations, driven.callers]).toEqual([
      { status: 401, headers: { ...UNAUTHORIZED, 'WWW-Authenticate': 'Bearer' }, cookies: [], body: 'Unauthorized' },
      [['failure', 'key-unknown']],
      [],
    ])
  })

  it('answers a reading refused with 403 without the challenge', async () => {
    const driven = await required([scripted('token', { reading: { outcome: 'refused', status: 403, code: 'browser-credential' } })])
    expect([wire(driven.response), driven.context.annotations]).toEqual([
      { status: 403, headers: UNAUTHORIZED, cookies: [], body: 'Forbidden' },
      [['failure', 'browser-credential']],
    ])
  })

  it('sends no WWW-Authenticate with a 401 when the challenge is null', async () => {
    const reading = { outcome: 'refused', status: 401, code: 'key-unknown' }
    expect((await required([scripted('key', { reading })], {}, { challenge: null })).response.headers).toEqual(UNAUTHORIZED)
  })

  it('never falls through from a refused explicit credential to an ambient one, in either listing order', async () => {
    const cookie = ambient('session')
    const key = scripted('key', { reading: { outcome: 'refused', status: 401, code: 'key-unknown' } })
    const statuses = [(await optional([cookie, key])).response.status, (await optional([key, cookie])).response.status]
    expect([statuses, cookie.calls.read]).toEqual([[401, 401], 0])
  })

  it('reads the explicit credential and not the ambient one when both are presented, in either listing order', async () => {
    const cookie = ambient('session')
    const key = scripted('key')
    const first = await required([cookie, key])
    const second = await required([key, cookie])
    expect([first.context.annotations, second.context.annotations, cookie.calls.read]).toEqual([[['auth', 'key']], [['auth', 'key']], 0])
  })

  it('treats absent from an explicit authenticator as a fault: 500 authenticator-invalid, reported', async () => {
    const driven = await optional([scripted('key', { reading: { outcome: 'absent' } })])
    expect([told(driven), driven.callers]).toEqual([[500, [['failure', 'authenticator-invalid']], ['authenticator-invalid']], []])
  })
})

describe('an identity step, ambient credentials', () => {
  it('reads ambient authenticators in listed order and stops at the first that knows the caller', async () => {
    const first = ambient('first')
    const second = ambient('second')
    const driven = await required([first, second])
    expect([driven.context.annotations, second.calls.read]).toEqual([[['auth', 'first']], 0])
  })

  it('moves on from an absent reading to the next ambient authenticator', async () => {
    const driven = await required([ambient('stale', { reading: { outcome: 'absent' } }), ambient('session')])
    expect(told(driven)).toEqual([200, [['auth', 'session']], []])
  })

  it('keeps the cookies of an absent reading for the response of the caller that follows', async () => {
    const reading = { outcome: 'identified', principal: callerOf('session'), cookies: [CLEAR_B] }
    const driven = await required([
      ambient('stale', { reading: { outcome: 'absent', cookies: [CLEAR_A] } }),
      ambient('session', { reading }),
    ])
    expect(driven.response.cookies).toEqual([CLEAR_A, CLEAR_B])
  })

  it('answers the refusal of an ambient authenticator that follows an absent one, with the cookies of both', async () => {
    const refused = { outcome: 'refused', status: 401, code: 'session-revoked', cookies: [CLEAR_B] }
    const last = ambient('last')
    const driven = await optional([
      ambient('stale', { reading: { outcome: 'absent', cookies: [CLEAR_A] } }),
      ambient('session', { reading: refused }),
      last,
    ])
    expect([driven.response.status, driven.response.cookies, driven.context.annotations, last.calls.read]).toEqual([
      401,
      [CLEAR_A, CLEAR_B],
      [['failure', 'session-revoked']],
      0,
    ])
  })

  it('does not read an ambient authenticator that did not claim', async () => {
    const quiet = ambient('quiet', { claims: false })
    await optional([quiet, ambient('session')])
    expect(quiet.calls.read).toBe(0)
  })

  it('refuses a caller from an ambient authenticator whose credential is no session: 500 authenticator-invalid, reported', async () => {
    const driven = await required([ambient('cert', { reading: { outcome: 'identified', principal: callerOf('token') } })])
    expect([told(driven), driven.callers]).toEqual([[500, [['failure', 'authenticator-invalid']], ['authenticator-invalid']], []])
  })

  it('accepts a session credential from an explicit authenticator, as a forwarded one is', async () => {
    const driven = await required([scripted('forwarded', { reading: { outcome: 'identified', principal: callerOf('session') } })])
    expect(told(driven)).toEqual([200, [['auth', 'forwarded']], []])
  })
})

describe('an identity step, nobody', () => {
  it('answers 401 unauthenticated with the challenge from a step that requires a caller', async () => {
    const driven = await required([scripted('key', { claims: false })])
    expect([wire(driven.response), driven.context.annotations, driven.callers]).toEqual([
      { status: 401, headers: { ...UNAUTHORIZED, 'WWW-Authenticate': 'Bearer' }, cookies: [], body: 'Unauthorized' },
      [['failure', 'unauthenticated']],
      [],
    ])
  })

  it('answers 401 unauthenticated when every ambient credential read as absent, with their cookies', async () => {
    const driven = await required([ambient('stale', { reading: { outcome: 'absent', cookies: [CLEAR_A] } })], {}, { challenge: null })
    expect(wire(driven.response)).toEqual({ status: 401, headers: UNAUTHORIZED, cookies: [CLEAR_A], body: 'Unauthorized' })
  })

  it('runs the rest of the pipeline with a null caller from an optional step, and annotates nothing', async () => {
    const driven = await optional([scripted('key', { claims: false })])
    expect([driven.response.status, driven.callers, driven.context.annotations]).toEqual([200, [null], []])
  })

  it('carries the cookies of absent readings on the response of the pipeline an optional step let through', async () => {
    const driven = await optional([ambient('stale', { reading: { outcome: 'absent', cookies: [CLEAR_A] } })])
    expect([driven.callers, driven.response.cookies]).toEqual([[null], [CLEAR_A]])
  })
})

describe('an identity step, the caller it hands on', () => {
  it('hands on a frozen copy, with its roles and its credential frozen', async () => {
    const [caller] = (await required([scripted('key')])).callers as Principal[]
    expect([Object.isFrozen(caller), Object.isFrozen(caller?.roles), Object.isFrozen(caller?.credential)]).toEqual([true, true, true])
  })

  it('neither freezes nor hands on the object the authenticator built', async () => {
    const principal = callerOf('key')
    const [caller] = (await required([scripted('key', { reading: { outcome: 'identified', principal } })])).callers
    expect([caller === principal, Object.isFrozen(principal), caller]).toEqual([false, false, principal])
  })

  it('drops members of a principal it does not know', async () => {
    const reading = { outcome: 'identified', principal: callerOf('key', { admin: true }) }
    expect((await required([scripted('key', { reading })])).callers).toEqual([callerOf('key')])
  })

  it.each([
    ['without a tenant', callerOf('key', { tenant: undefined })],
    ['with a role that holds a space', callerOf('key', { roles: ['Domain Users'] })],
    ['with an upper-case kind', callerOf('KEY')],
    ['without a credential', callerOf('key', { credential: undefined })],
    ['that is no object', 'u-1'],
    ['that is left out', undefined],
  ])('answers 500 principal-invalid for a principal %s, reports it and never runs the handler', async (_label, principal) => {
    const driven = await optional([scripted('key', { reading: { outcome: 'identified', principal } })])
    expect([told(driven), driven.callers]).toEqual([[500, [['failure', 'principal-invalid']], ['principal-invalid']], []])
  })

  it('reports a failed principal with an error that holds nothing of it', async () => {
    const reading = { outcome: 'identified', principal: callerOf('key', { subject: 'MARKER VALUE' }) }
    const [[, error]] = (await required([scripted('key', { reading })])).context.reports as [[string, Error]]
    expect([error.name, error.message.includes('MARKER')]).toEqual(['TypeError', false])
  })
})

describe('an identity step, a reading of no valid shape', () => {
  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a text', 'identified'],
    ['an empty object', {}],
    ['an outcome it does not know', { outcome: 'maybe', principal: callerOf('session') }],
    ['a refusal with status 500', { outcome: 'refused', status: 500, code: 'broken' }],
    ['a refusal with status 404', { outcome: 'refused', status: 404, code: 'hidden' }],
    ['a refusal whose status is a text', { outcome: 'refused', status: '401', code: 'key-unknown' }],
    ['a refusal without a code', { outcome: 'refused', status: 401 }],
    ['a refusal whose code is no failure code', { outcome: 'refused', status: 401, code: 'Key Unknown' }],
    ['cookies that are a text', { outcome: 'absent', cookies: 'a=b' }],
    ['a cookie that is empty', { outcome: 'absent', cookies: ['a=b', ''] }],
    ['a cookie that is a number', { outcome: 'identified', principal: callerOf('session'), cookies: [7] }],
    ['a hole among the cookies', { outcome: 'absent', cookies: Object.assign(new Array(2), { 1: 'a=b' }) }],
    ['cookies that are null', { outcome: 'absent', cookies: null }],
  ])('answers 500 authenticator-invalid for %s and reports it', async (_label, reading) => {
    const driven = await optional([ambient('session', { reading })])
    expect([told(driven), driven.callers]).toEqual([[500, [['failure', 'authenticator-invalid']], ['authenticator-invalid']], []])
  })

  it('answers 500 authenticator-invalid for a reading that throws while it is read', async () => {
    const reading = Object.defineProperty({}, 'outcome', {
      get: () => {
        throw new Error('trap')
      },
    })
    expect(told(await optional([ambient('session', { reading })]))).toEqual([
      500,
      [['failure', 'authenticator-invalid']],
      ['authenticator-invalid'],
    ])
  })

  it('accepts a reading its authenticator resolves later', async () => {
    const reading = (): Promise<unknown> => Promise.resolve({ outcome: 'identified', principal: callerOf('key') })
    expect((await required([scripted('key', { reading })])).response.status).toBe(200)
  })
})

describe('an identity step, a read that fails', () => {
  it('passes a 503 on as the kernel renders it and does not report it again', async () => {
    const reading = (): never => {
      throw httpError(503, 'identity-unavailable')
    }
    expect(told(await optional([ambient('session', { reading })]))).toEqual([503, [['failure', 'identity-unavailable']], []])
  })

  it('leaves any other throw to the boundary of the kernel', async () => {
    const reading = (): never => {
      throw new Error('broken')
    }
    expect(told(await optional([scripted('key', { reading })]))).toEqual([500, [['failure', 'internal']], ['step-failed']])
  })
})
