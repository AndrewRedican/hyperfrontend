import type { Handler } from '../service/contract'
import type { RoutesBench } from './__test-utils__/routes-bench'
import type { Admit, AdmittedCaller } from './session-callback'
import type { IdentityProvider, ValidSession } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { FLOW_CLEARED, ISSUER } from './__test-utils__/provider-bench'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { routesBench } from './__test-utils__/routes-bench'
import { cookiePair, sessionBench } from './__test-utils__/sessions'
import { drive, wire } from './__test-utils__/steps'
import { callbackHandler, refuseHead, routeAnswer } from './session-callback'

const SESSION_LINE = /^__Host-session=[A-Za-z0-9_-]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax$/
const STRICT_LINE = /^__Host-session=[A-Za-z0-9_-]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict$/
const RENDERED = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
const AWKWARD = '/a?b="c"&d=<e>\'f\';url=//evil.example,x'

/**
 * Reads the session a callback's answer set, through the sessions of the bench.
 *
 * @param bench - The bench the sign-in ran on.
 * @param cookies - The cookies of the answer.
 * @returns The reading of a request that carries the answer's session cookie.
 */
const sessionOf = (bench: RoutesBench, cookies: readonly string[] | undefined): Promise<unknown> =>
  bench.signedIn.sessions.read(requestFor('GET', '/', { cookie: cookiePair((cookies ?? [])[1]) }), recordingContext())

/**
 * Builds a bench whose admission is the one given.
 *
 * @param admit - The service's say on who may sign in.
 * @param strict - Whether the session cookie is `SameSite=Strict`.
 * @returns The bench.
 */
const admitting = (admit: unknown, strict = false): RoutesBench =>
  routesBench({ routes: { admit: admit as Admit }, ...(strict ? { sessions: { sameSite: 'strict' } } : {}) })

/**
 * Builds a provider of another making that completes every callback with the place given.
 *
 * @param returnTo - What it says the flow sealed.
 * @returns The provider.
 */
const completing = (returnTo: unknown): IdentityProvider =>
  ({
    issuer: ISSUER,
    begin: async () => ({ url: 'https://idp.example/authorize', cookies: [] }),
    complete: async () => ({ claims: { sub: 'u-1' }, returnTo, cookies: [FLOW_CLEARED] }),
  }) as unknown as IdentityProvider

/**
 * Calls a callback handler with a stray answer, outside any boundary, and catches what it throws.
 *
 * @param handler - The handler under test.
 * @returns The thrown or rejected value, or `undefined` when the handler answered.
 */
const thrownBy = (handler: Handler): Promise<unknown> =>
  (async () => void (await handler(requestFor('GET', '/auth/callback'), recordingContext())))().catch((error: unknown) => error)

describe('routeAnswer', () => {
  it('says that nothing may store the answer or pass a referrer on, and gives it no body', () => {
    expect(routeAnswer(303, { Location: '/' }, ['a=b'])).toEqual({
      status: 303,
      headers: { Location: '/', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
      cookies: ['a=b'],
      body: null,
    })
  })

  it('replaces a lifetime and a referrer policy it was handed, in any spelling', () => {
    expect(routeAnswer(200, { 'cache-control': 'max-age=60', Expires: 'never', 'Referrer-Policy': 'origin' }, []).headers).toEqual({
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    })
  })

  it('copies the cookies it was handed', () => {
    const cookies = Object.freeze(['a=b'])
    expect(routeAnswer(303, {}, cookies).cookies).not.toBe(cookies)
  })
})

describe('refuseHead', () => {
  it('throws 405 method-not-allowed with Allow: GET for a HEAD request', () => {
    expect(() => refuseHead(requestFor('HEAD', '/auth/callback'))).toThrow(httpError(405, 'method-not-allowed', { Allow: 'GET' }))
  })

  it.each([['GET'], ['POST']])('returns for a %s request', (method) => {
    expect(refuseHead(requestFor(method, '/auth/callback'))).toBeUndefined()
  })
})

describe('the callback route, for a Lax session cookie', () => {
  it('answers 303 to the place sealed in the flow, clearing the flow cookie and then setting the session cookie', async () => {
    const { response } = await routesBench().signIn('/admin')
    expect(wire(response)).toEqual({
      status: 303,
      headers: { Location: '/admin', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
      cookies: [FLOW_CLEARED, expect.stringMatching(SESSION_LINE)],
      body: '',
    })
  })

  it('has no body', async () => {
    expect((await routesBench().signIn()).response.body).toBeNull()
  })

  it('issues a session for the admitted caller at the issuer of the provider', async () => {
    const bench = routesBench({ provider: { claims: { sub: 'u-7', groups: ['admin', 'reader'] } } })
    const { response } = await bench.signIn()
    expect(await sessionOf(bench, response.cookies)).toEqual({
      state: 'valid',
      due: false,
      session: expect.objectContaining({
        issuer: ISSUER,
        subject: 'u-7',
        tenant: 'acme',
        roles: ['admin', 'reader'],
        createdAt: 1700000000000,
      }),
    })
  })

  it('hands the admission the frozen claims of the id token and the context of the request', async () => {
    const bench = routesBench()
    const { context } = await bench.signIn()
    const [claims, given] = bench.admissions[0] as unknown[]
    expect([bench.admissions.length, Object.isFrozen(claims), (claims as { sub: string }).sub, given]).toEqual([1, true, 'u-1', context])
  })

  it('accepts an admission that answers with a promise', async () => {
    const bench = admitting(async () => ({ subject: 'u-9', tenant: 'globex', roles: [] }))
    const { response } = await bench.signIn()
    expect(await sessionOf(bench, response.cookies)).toEqual(
      expect.objectContaining({ session: expect.objectContaining({ subject: 'u-9', tenant: 'globex' }) })
    )
  })

  it('keeps only the three members of what the admission returned', async () => {
    const bench = admitting(() => ({ subject: 'u-1', tenant: 'acme', roles: ['reader'], issuer: 'https://evil.example', id: 'chosen' }))
    const { response } = await bench.signIn()
    expect(await sessionOf(bench, response.cookies)).toEqual(
      expect.objectContaining({ session: expect.objectContaining({ issuer: ISSUER }) })
    )
  })

  it('makes a new session and adopts nothing of one the browser already held', async () => {
    const bench = routesBench()
    const before = await bench.signedIn.signIn({ issuer: ISSUER, subject: 'u-0', tenant: 'other', roles: ['owner'] })
    const begun = await bench.begin()
    const { response } = await bench.send(bench.idp.answer(begun, {}, `${begun.cookie}; ${before.cookie}`))
    const after = ((await sessionOf(bench, response.cookies)) as ValidSession).session
    expect([after.id === before.session.id, after.subject, after.tenant, after.roles]).toEqual([false, 'u-1', 'acme', []])
  })

  it('does not revoke the session that was there before', async () => {
    const bench = routesBench({ sessions: { store: true } })
    const before = await bench.signedIn.signIn()
    const begun = await bench.begin()
    await bench.send(bench.idp.answer(begun, {}, `${begun.cookie}; ${before.cookie}`))
    expect(bench.signedIn.store.writes).toEqual([])
  })

  it('sends the browser to the root when a provider of another making names a place off this origin', async () => {
    const bench = routesBench({ routes: { provider: completing('//evil.example') } })
    expect((await bench.send(requestFor('GET', '/auth/callback'))).response.headers['Location']).toBe('/')
  })

  it.each([['https://evil.example/'], ['/\\evil.example'], [undefined], [7]])(
    'sends the browser to the root when such a provider names %j',
    async (returnTo) => {
      const bench = routesBench({ routes: { provider: completing(returnTo) } })
      expect((await bench.send(requestFor('GET', '/auth/callback'))).response.headers['Location']).toBe('/')
    }
  )
})

describe('the callback route, for a Strict session cookie', () => {
  it('answers 200 with a Refresh to the place sealed in the flow, a content type, both cookies, no Location and no referrer', async () => {
    const { response } = await routesBench({ sessions: { sameSite: 'strict' } }).signIn('/admin')
    expect(wire(response)).toEqual({
      status: 200,
      headers: {
        Refresh: '0; url=/admin',
        'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      },
      cookies: [FLOW_CLEARED, expect.stringMatching(STRICT_LINE)],
      body: '',
    })
  })

  it('has an empty body', async () => {
    expect((await routesBench({ sessions: { sameSite: 'strict' } }).signIn('/admin')).response.body).toBeNull()
  })

  it('writes a place that holds quotes, angle brackets and a second url= into the header only, as one address', async () => {
    const { response } = await routesBench({ sessions: { sameSite: 'strict' } }).signIn(AWKWARD)
    expect([response.headers['Refresh'], response.body]).toEqual([`0; url=${AWKWARD}`, null])
  })

  it('sends the browser to the root when nothing was asked for', async () => {
    expect((await routesBench({ sessions: { sameSite: 'strict' } }).signIn()).response.headers['Refresh']).toBe('0; url=/')
  })

  it('sends the browser to the root when a provider of another making names a place off this origin', async () => {
    const bench = routesBench({ sessions: { sameSite: 'strict' }, routes: { provider: completing('//evil.example') } })
    expect((await bench.send(requestFor('GET', '/auth/callback'))).response.headers['Refresh']).toBe('0; url=/')
  })
})

describe('the callback route, a sign-in the service does not admit', () => {
  it('answers a returned 403 that clears the flow cookie and sets no session, rendered as the kernel renders a 403', async () => {
    const { response } = await admitting(() => null).signIn()
    expect(wire(response)).toEqual({ status: 403, headers: RENDERED, cookies: [FLOW_CLEARED], body: 'Forbidden' })
  })

  it('notes the refusal as sign-in-not-admitted', async () => {
    const { context } = await admitting(async () => null).signIn()
    expect(context.annotations).toEqual([
      ['route', 'auth.callback'],
      ['failure', 'sign-in-not-admitted'],
    ])
  })

  it('answers the same 403 for a Strict session cookie', async () => {
    const { response } = await admitting(() => null, true).signIn()
    expect([response.status, response.cookies]).toEqual([403, [FLOW_CLEARED]])
  })

  it('answers 503 that clears the flow cookie and reports admission-failed when the admission throws', async () => {
    const failure = new Error('directory down')
    const { response, context } = await admitting(() => {
      throw failure
    }).signIn()
    expect([wire(response), context.reports]).toEqual([
      { status: 503, headers: { ...RENDERED, 'Set-Cookie': FLOW_CLEARED }, cookies: [], body: 'Service Unavailable' },
      [['admission-failed', failure]],
    ])
  })

  it('answers 503 when the admission rejects', async () => {
    const { response } = await admitting(() => Promise.reject(new Error('directory down'))).signIn()
    expect(response.status).toBe(503)
  })

  it('lets a failure the admission chose through unreported, with its own headers and the line that clears the flow cookie', async () => {
    const { response, context } = await admitting(() => {
      throw httpError(429, 'sign-ins-limited', { 'Retry-After': '30' })
    }).signIn()
    expect([response.status, response.headers['Retry-After'], response.headers['Set-Cookie'], context.reports]).toEqual([
      429,
      '30',
      FLOW_CLEARED,
      [],
    ])
  })

  it('throws a fault of the sessions that is no failure they chose on as it is', async () => {
    const fault = new Error('sealing broke')
    const sessions = { ...sessionBench().sessions, issue: () => Promise.reject(fault) }
    const handler = callbackHandler({ provider: completing('/'), sessions, admit: () => ({ subject: 'u-1', tenant: 'acme', roles: [] }) })
    expect(await thrownBy(handler)).toBe(fault)
  })

  it('throws a failure on unchanged behind a provider of another making that names no line to clear the flow with', async () => {
    const failure = httpError(429, 'sign-ins-limited')
    const provider = { ...completing('/'), complete: async () => ({ claims: { sub: 'u-1' }, returnTo: '/', cookies: [] }) }
    const handler = callbackHandler({ provider, sessions: sessionBench().sessions, admit: () => Promise.reject(failure) })
    expect(await thrownBy(handler)).toBe(failure)
  })

  it.each([
    ['nothing', undefined],
    ['a text', 'u-1'],
    ['an object without roles', { subject: 'u-1', tenant: 'acme' }],
    ['a subject that is a number', { subject: 7, tenant: 'acme', roles: [] }],
    ['a tenant that is null', { subject: 'u-1', tenant: null, roles: [] }],
    ['roles that are a text', { subject: 'u-1', tenant: 'acme', roles: 'admin' }],
    ['an object whose roles throw when read', Object.defineProperty({ subject: 'u-1', tenant: 'acme' }, 'roles', { get: failing })],
  ])('answers 500 lookup-invalid that clears the flow cookie when the admission returns %s', async (_label, returned) => {
    const { response, context } = await admitting(() => returned).signIn()
    expect([response.status, response.headers['Set-Cookie'], context.reports.map(([code]) => code)]).toEqual([
      500,
      FLOW_CLEARED,
      ['lookup-invalid'],
    ])
  })

  it.each([
    ['a role that holds a space', { subject: 'u-1', tenant: 'acme', roles: ['Domain Users'] }],
    ['65 roles', { subject: 'u-1', tenant: 'acme', roles: Array.from({ length: 65 }, (_, index) => `role-${index}`) }],
    ['an empty subject', { subject: '', tenant: 'acme', roles: [] }],
    ['a tenant of 129 characters', { subject: 'u-1', tenant: 't'.repeat(129), roles: [] }],
  ])('answers 500 principal-invalid that clears the flow cookie when the admission returns %s', async (_label, returned) => {
    const { response, context } = await admitting(() => returned as AdmittedCaller).signIn()
    expect([response.status, response.headers['Set-Cookie'], context.reports.map(([code]) => code)]).toEqual([
      500,
      FLOW_CLEARED,
      ['principal-invalid'],
    ])
  })

  it('answers 500 that clears the flow cookie when the session of an admitted caller does not fit a cookie', async () => {
    const roles = Array.from({ length: 60 }, (_, index) => `${index}`.padEnd(64, 'r'))
    const { response, context } = await admitting(() => ({ subject: 'u-1', tenant: 'acme', roles })).signIn()
    expect([response.status, response.headers['Set-Cookie'], context.annotations.at(-1)]).toEqual([
      500,
      FLOW_CLEARED,
      ['failure', 'session-too-large'],
    ])
  })

  it('answers 503 that clears the flow cookie and sets no session when the store of the sessions cannot be reached', async () => {
    const bench = routesBench({ sessions: { store: true } })
    const begun = await bench.begin()
    bench.signedIn.store.fail()
    const { response } = await bench.send(bench.idp.answer(begun))
    expect([response.status, response.cookies, response.headers['Set-Cookie']]).toEqual([503, undefined, FLOW_CLEARED])
  })
})

describe('the callback route, a sign-in the provider does not complete', () => {
  it('passes a failure that clears nothing through as the kernel renders it, without a referrer policy', async () => {
    const { response } = await routesBench().signIn('/admin', { state: 'AAAAAAAAAAAAAAAAAAAAAA' })
    expect(wire(response)).toEqual({ status: 400, headers: RENDERED, cookies: [], body: 'Bad Request' })
  })

  it('passes a failure that clears the flow through with its clearing line as the Set-Cookie header', async () => {
    const { response } = await routesBench().signIn('/admin', { error: 'access_denied', code: null })
    expect(wire(response)).toEqual({ status: 403, headers: { ...RENDERED, 'Set-Cookie': FLOW_CLEARED }, cookies: [], body: 'Forbidden' })
  })

  it('logs the code of the failure and what the provider said, and nothing of the answer', async () => {
    const { context } = await routesBench().signIn('/admin', { error: 'access_denied', code: null })
    expect(context.annotations).toEqual([
      ['route', 'auth.callback'],
      ['provider_error', 'access_denied'],
      ['failure', 'sign-in-denied'],
    ])
  })

  it('answers 502 and sets no session when the id token fails a check', async () => {
    const bench = routesBench({ provider: { claims: { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' } } })
    const { response, context } = await bench.signIn()
    expect([response.status, response.cookies, response.headers['Set-Cookie'], context.annotations.slice(1), bench.admissions]).toEqual([
      502,
      undefined,
      FLOW_CLEARED,
      [
        ['id_token', 'token-claims'],
        ['failure', 'sign-in-token-invalid'],
      ],
      [],
    ])
  })

  it('answers 400 to a callback nobody began', async () => {
    const { response } = await routesBench().send(requestFor('GET', '/auth/callback?code=c&state=s'))
    expect([response.status, response.cookies, response.headers['Set-Cookie']]).toEqual([400, undefined, undefined])
  })
})

describe('the callback route, HEAD', () => {
  it('refuses HEAD with 405 and Allow: GET', async () => {
    const bench = routesBench()
    const answer = bench.idp.answer(await bench.begin())
    const { response } = await bench.send(requestFor('HEAD', answer.url, { cookie: answer.headers.cookie as string }))
    expect(wire(response)).toEqual({ status: 405, headers: { ...RENDERED, Allow: 'GET' }, cookies: [], body: 'Method Not Allowed' })
  })

  it('spends nothing of the flow for a HEAD request, which a GET then completes', async () => {
    const bench = routesBench({ provider: { store: true } })
    const answer = bench.idp.answer(await bench.begin())
    await bench.send(requestFor('HEAD', answer.url, { cookie: answer.headers.cookie as string }))
    expect([bench.idp.tokenCalls().length, (await bench.send(answer)).response.status]).toEqual([0, 303])
  })
})

describe('callbackHandler', () => {
  it('builds a handler that works outside the ready-made routes', async () => {
    const bench = routesBench()
    const handler = callbackHandler({
      provider: bench.idp.provider,
      sessions: bench.signedIn.sessions,
      admit: () => ({ subject: 'u-1', tenant: 'acme', roles: [] }),
    })
    const { response } = await drive([], bench.idp.answer(await bench.idp.begin('/reports')), handler as never)
    expect([response.status, response.headers['Location']]).toEqual([303, '/reports'])
  })
})

/**
 * Stands in for a member that cannot be read.
 *
 * @throws {Error} Always.
 */
function failing(): never {
  throw new Error('not readable')
}
