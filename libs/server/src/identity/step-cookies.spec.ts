import type { ServeHeaderRule } from '../policy/serve-types'
import type { ServiceResponse } from '../service/contract'
import type { AnyStep, Driven, Terminal } from './__test-utils__/steps'
import type { Sessions } from './types'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { headerRules } from '../service/header-rules'
import { httpError } from '../service/http-error'
import { guard } from '../service/pipeline'
import { route, router } from '../service/router'
import { callerOf, scripted } from './__test-utils__/authenticators'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { drive, wire } from './__test-utils__/steps'
import { optionalIdentity, requireIdentity } from './identity-step'
import { sessionCookie } from './session-cookie'
import { createSessions } from './sessions'
import { unstoredHeaders, withPrivateDefault, withStepCookies } from './step-cookies'

/** A service with one route behind a session, under a rule that caches everything for a year. */
interface CachedService {
  /** The sessions the route reads. */
  readonly sessions: Sessions
  /** The `cookie` header of a session that is due for rotation. */
  readonly due: string
  /** Sends one request to the route. */
  readonly ask: (headers?: Record<string, string>, terminal?: Terminal) => Promise<Driven>
}

const ROTATED = '__Host-session=ROTATED; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax'
const CLEARED = '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
const WHO = { issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] }
const WHO_SESSION = { ...WHO, credential: { kind: 'session', id: 'cred-1', scopes: null, via: null } }

// note: A rule that makes every path cacheable for a year in every kind of cache, with one header that is not about caching.
const YEAR: ServeHeaderRule = {
  headers: {
    'Cache-Control': 'public, max-age=31536000, immutable',
    Expires: 'Thu, 02 Dec 2027 00:00:00 GMT',
    'Surrogate-Control': 'max-age=31536000',
    'X-Accel-Expires': '31536000',
    'CDN-Cache-Control': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
  },
}

/**
 * Builds a frozen response, so that a merge which wrote to it would throw.
 *
 * @param headers - The headers of the response.
 * @param cookies - The `cookies` of the response; the member is left out when omitted.
 * @returns A 200 with a small body.
 */
const answer = (headers: Record<string, string> = {}, cookies?: readonly string[]): ServiceResponse =>
  Object.freeze({ status: 200, headers: Object.freeze(headers), ...(cookies === undefined ? {} : { cookies }), body: Buffer.from('page') })

/**
 * Builds an ambient authenticator whose reading identifies a session and carries the rotated cookie.
 *
 * @returns The step that holds it.
 */
const rotating = (): ReturnType<typeof optionalIdentity> =>
  optionalIdentity(
    [scripted('session', { ambient: true, reading: { outcome: 'identified', principal: WHO_SESSION, cookies: [ROTATED] } })],
    {
      challenge: null,
    }
  )

/**
 * Builds the service of the scenario a cache would have stored a session in: a route behind a real session cookie, inside `guard`,
 * with the kernel's header rules outside it and a session whose cookie is due.
 *
 * @returns The service, its sessions and the cookie header of the due session.
 */
const cachedService = async (): Promise<CachedService> => {
  const clock = handClock()
  const sessions = createSessions({ keys: ringOf('k1') }, { clock })
  const issued = await sessions.issue(WHO, recordingContext())
  clock.shift(300000)
  const visitors = optionalIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
  const page: Terminal = () => answer({ 'Content-Type': 'text/html' })
  return {
    sessions,
    due: (issued.cookies[0] as string).split(';', 1)[0] as string,
    ask: (headers = {}, terminal = page) =>
      drive(
        [headerRules([YEAR]), router({ 'tree.read': route('GET', '/tree', guard(visitors.step, terminal)) })],
        requestFor('GET', '/tree', headers)
      ),
  }
}

describe('unstoredHeaders', () => {
  it('replaces a Cache-Control of another spelling with exactly no-store under one spelling', () => {
    expect(unstoredHeaders({ 'content-type': 'text/html', 'cache-control': 'max-age=600' })).toEqual({
      'content-type': 'text/html',
      'Cache-Control': 'no-store',
    })
  })

  it.each([
    ['Expires'],
    ['Surrogate-Control'],
    ['X-Accel-Expires'],
    ['CDN-Cache-Control'],
    ['cdn-cache-control'],
    ['Cloudflare-CDN-Cache-Control'],
  ])('removes a %s header', (name) => {
    expect(unstoredHeaders({ [name]: 'max-age=600', ETag: '"v1"' })).toEqual({ ETag: '"v1"', 'Cache-Control': 'no-store' })
  })

  it('leaves the record it was handed as it was', () => {
    const headers = Object.freeze({ 'Cache-Control': 'max-age=600', Expires: '0' })
    unstoredHeaders(headers)
    expect(headers).toEqual({ 'Cache-Control': 'max-age=600', Expires: '0' })
  })

  it('keeps a header named like the prototype accessor as an entry of its own', () => {
    expect(Object.keys(unstoredHeaders(JSON.parse('{"__proto__":"1"}') as Record<string, string>))).toEqual(['__proto__', 'Cache-Control'])
  })
})

describe('withStepCookies', () => {
  it('returns the response itself when nothing was collected', () => {
    const response = answer({ 'Cache-Control': 'max-age=600' }, ['theme=dark'])
    expect(withStepCookies(response, [])).toBe(response)
  })

  it('returns the response itself when every collected cookie yields', () => {
    const response = answer({ 'Cache-Control': 'max-age=600' }, ['__Host-session=FRESH; Path=/'])
    expect(withStepCookies(response, [ROTATED, CLEARED])).toBe(response)
  })

  it('puts the collected cookies ahead of the cookies of the response, in the order they were read', () => {
    expect(withStepCookies(answer({}, ['theme=dark']), ['old=; Max-Age=0', ROTATED]).cookies).toEqual([
      'old=; Max-Age=0',
      ROTATED,
      'theme=dark',
    ])
  })

  it('gives a response without cookies the collected ones', () => {
    expect(withStepCookies(answer(), [ROTATED]).cookies).toEqual([ROTATED])
  })

  it('drops a collected cookie whose name the response already sets in its cookies and keeps the others', () => {
    expect(withStepCookies(answer({}, ['__Host-session=FRESH; Path=/']), ['old=; Max-Age=0', ROTATED]).cookies).toEqual([
      'old=; Max-Age=0',
      '__Host-session=FRESH; Path=/',
    ])
  })

  it.each([['Set-Cookie'], ['set-cookie'], ['SET-COOKIE']])(
    'drops a collected cookie whose name the response sets in a %s header',
    (name) => {
      const response = answer({ [name]: '__Host-session=FRESH; Path=/' })
      expect(withStepCookies(response, [ROTATED])).toBe(response)
    }
  )

  it('does not take a cookie whose name only starts like the collected one for the same cookie', () => {
    expect(withStepCookies(answer({}, ['__Host-session-hint=1']), [ROTATED]).cookies).toEqual([ROTATED, '__Host-session-hint=1'])
  })

  it('makes a response it added a cookie to say exactly no-store and nothing else about its lifetime', () => {
    const response = answer({
      'cache-control': 'max-age=600',
      Expires: '0',
      'CDN-Cache-Control': 'max-age=60',
      'Content-Type': 'text/html',
    })
    expect(withStepCookies(response, [ROTATED]).headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  })

  it('leaves the status and the body alone', () => {
    const response = answer()
    const merged = withStepCookies(response, [ROTATED])
    expect({ status: merged.status, body: merged.body }).toEqual({ status: 200, body: response.body })
  })
})

describe('withPrivateDefault', () => {
  it('gives a response without a Cache-Control the value private, after its other headers', () => {
    expect(withPrivateDefault(answer({ 'Content-Type': 'text/html', ETag: '"v1"' })).headers).toEqual({
      'Content-Type': 'text/html',
      ETag: '"v1"',
      'Cache-Control': 'private',
    })
  })

  it('gives a response without any header the value private', () => {
    expect(withPrivateDefault(answer()).headers).toEqual({ 'Cache-Control': 'private' })
  })

  it.each([
    ['Cache-Control', 'public, max-age=60'],
    ['cache-control', 'public, max-age=60'],
    ['CACHE-CONTROL', 'max-age=600'],
    ['Cache-Control', 'no-store'],
    ['cache-control', 'no-cache'],
    ['Cache-Control', 'private, max-age=60'],
    ['Cache-Control', ''],
  ])('returns the response itself when it carries %s: %s', (name, value) => {
    const response = answer({ [name]: value, 'Content-Type': 'text/html' })
    expect(withPrivateDefault(response)).toBe(response)
  })

  it('does not take another header that gives a lifetime for a Cache-Control', () => {
    expect(withPrivateDefault(answer({ 'CDN-Cache-Control': 'max-age=60', Expires: '0' })).headers).toEqual({
      'CDN-Cache-Control': 'max-age=60',
      Expires: '0',
      'Cache-Control': 'private',
    })
  })

  it('leaves the response it was handed as it was', () => {
    const response = answer({ 'Content-Type': 'text/html' })
    withPrivateDefault(response)
    expect(response.headers).toEqual({ 'Content-Type': 'text/html' })
  })

  it('leaves the status, the cookies and the body alone', () => {
    const response = answer({}, ['theme=dark'])
    const marked = withPrivateDefault(response)
    expect([marked.status, marked.cookies, marked.body]).toEqual([200, ['theme=dark'], response.body])
  })

  it('keeps the stream body of a response it marks', () => {
    const body = Readable.from(['page'])
    const marked = withPrivateDefault({ status: 200, headers: {}, body })
    body.destroy()
    expect(marked.body).toBe(body)
  })

  it('keeps a header named like the prototype accessor as an entry of its own', () => {
    const headers = JSON.parse('{"__proto__":"x"}') as Record<string, string>
    expect(Object.keys(withPrivateDefault(answer(headers)).headers)).toEqual(['__proto__', 'Cache-Control'])
  })
})

describe('an identity step and a response that says nothing about caching', () => {
  /**
   * Builds a step of either form over one scripted authenticator whose reading identifies a caller with a credential of a kind.
   *
   * @param kind - The kind of the caller's credential; a session is read by an ambient authenticator, as a step requires.
   * @param build - The function that builds the step.
   * @returns The step.
   */
  const identifying = (kind: string, build: typeof requireIdentity | typeof optionalIdentity = requireIdentity): AnyStep =>
    build([scripted(kind, { ambient: kind === 'session', reading: { outcome: 'identified', principal: callerOf(kind) } })], {
      challenge: null,
    }).step as AnyStep

  for (const kind of ['session', 'bearer', 'key', 'token', 'forwarded']) {
    it(`marks the answer to a caller identified by a credential of kind ${kind} as private`, async () => {
      const { response } = await drive([identifying(kind)], requestFor('GET', '/me'), () => answer({ 'Content-Type': 'text/html' }))
      expect(response.headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'private' })
    })
  }

  it('marks the answer to a caller behind the optional form of the step as private', async () => {
    const { response } = await drive([identifying('key', optionalIdentity)], requestFor('GET', '/me'), () => answer())
    expect(response.headers).toEqual({ 'Cache-Control': 'private' })
  })

  it('returns the very response of the handler to nobody behind the optional form of the step', async () => {
    const response = answer({ 'Content-Type': 'text/html' })
    const step = optionalIdentity([scripted('key', { claims: false })], { challenge: null })
    expect((await drive([step.step], requestFor('GET', '/me'), () => response)).response).toBe(response)
  })

  it.each([
    ['Cache-Control', 'public, max-age=60'],
    ['cache-control', 'public, max-age=60'],
    ['CACHE-CONTROL', 'no-store'],
    ['cache-control', 'private, no-store'],
  ])('returns the very response of the handler to a caller when it carries %s: %s', async (name, value) => {
    const response = answer({ [name]: value })
    expect((await drive([identifying('bearer')], requestFor('GET', '/me'), () => response)).response).toBe(response)
  })

  it('marks an answer of any status, such as a 404 the handler returned', async () => {
    const { response } = await drive([identifying('key')], requestFor('GET', '/me'), () => ({ status: 404, headers: {}, body: null }))
    expect([response.status, response.headers]).toEqual([404, { 'Cache-Control': 'private' }])
  })

  it('leaves the lifetime a header rule inside the step gave the answer to a caller', async () => {
    const { response } = await drive([identifying('key'), headerRules([YEAR])], requestFor('GET', '/me'), () => answer())
    expect(response.headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  it('leaves a response it adds a cookie to at exactly no-store', async () => {
    const { response } = await drive([rotating().step], requestFor('GET', '/tree'), () => answer({ 'Content-Type': 'text/html' }))
    expect(response.headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  })

  it('leaves a failure the handler threw to the boundary, which answers no-store', async () => {
    const { response } = await drive([identifying('key')], requestFor('GET', '/me'), () => {
      throw httpError(403, 'forbidden')
    })
    expect(response.headers).toEqual({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  })

  it('leaves the refusal of a request without a credential at no-store', async () => {
    const step = requireIdentity([scripted('key', { claims: false })], { challenge: null })
    expect((await drive([step.step], requestFor('GET', '/me'))).response.headers).toEqual({
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    })
  })
})

describe('an identity step and the cookies of its readings', () => {
  it('sends the cookies of a refused reading on the refusal', async () => {
    const reading = { outcome: 'refused', status: 401, code: 'session-revoked', cookies: [CLEARED] }
    const step = requireIdentity([scripted('session', { ambient: true, reading })], { challenge: null })
    expect(wire((await drive([step.step], requestFor('GET', '/tree'))).response)).toEqual({
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      cookies: [CLEARED],
      body: 'Unauthorized',
    })
  })

  it('sends the cookies of an absent reading on the refusal that follows when nobody is identified', async () => {
    const step = requireIdentity([scripted('session', { ambient: true, reading: { outcome: 'absent', cookies: [CLEARED] } })], {
      challenge: null,
    })
    expect((await drive([step.step], requestFor('GET', '/tree'))).response.cookies).toEqual([CLEARED])
  })

  it('puts the cookie of a reading ahead of the cookies of the handler', async () => {
    const { response } = await drive([rotating().step], requestFor('GET', '/tree'), () => answer({}, ['theme=dark']))
    expect(response.cookies).toEqual([ROTATED, 'theme=dark'])
  })

  it.each([['Set-Cookie'], ['set-cookie']])(
    'yields to a cookie of the same name the handler set in a %s header, and adds nothing',
    async (name) => {
      const response = answer({ [name]: '__Host-session=FRESH; Path=/', 'Cache-Control': 'private' })
      expect((await drive([rotating().step], requestFor('GET', '/tree'), () => response)).response).toBe(response)
    }
  )

  it('returns the very response of the handler when no reading carried a cookie', async () => {
    const response = answer({ 'Cache-Control': 'max-age=600' }, ['theme=dark'])
    const step = optionalIdentity([scripted('session', { ambient: true, reading: { outcome: 'absent' } })], { challenge: null })
    expect((await drive([step.step], requestFor('GET', '/tree'), () => response)).response).toBe(response)
  })

  it('takes every lifetime off a response of the handler it adds a cookie to', async () => {
    const cached = { 'Cache-Control': 'public, max-age=600', Expires: '0', 'Surrogate-Control': 'max-age=60', 'X-Accel-Expires': '60' }
    const { response } = await drive([rotating().step], requestFor('GET', '/tree'), () =>
      answer({ ...cached, 'CDN-Cache-Control': 'max-age=60', ETag: '"v1"' })
    )
    expect(response.headers).toEqual({ ETag: '"v1"', 'Cache-Control': 'no-store' })
  })

  it('takes a lifetime header the handler spelled in lower case off the response too', async () => {
    const { response } = await drive([rotating().step], requestFor('GET', '/tree'), () =>
      answer({ 'cache-control': 'max-age=600', 'cdn-cache-control': 'max-age=60', etag: '"v1"' })
    )
    expect(response.headers).toEqual({ etag: '"v1"', 'Cache-Control': 'no-store' })
  })

  it('keeps the stream body of a response it adds a cookie to', async () => {
    const body = Readable.from(['page'])
    const { response } = await drive([rotating().step], requestFor('GET', '/tree'), () => ({ status: 200, headers: {}, body }))
    body.destroy()
    expect(response.body).toBe(body)
  })
})

describe('an identity step, a real session and a handler that sets the same cookie', () => {
  it('rotates a due session on the response of a handler that sets no cookie', async () => {
    const service = await cachedService()
    const { response } = await service.ask({ cookie: service.due })
    expect((response.cookies ?? []).map((line) => line.split('=', 1)[0])).toEqual(['__Host-session'])
  })

  it('does not undo a fresh sign-in: the session the handler issued is the only cookie sent', async () => {
    const service = await cachedService()
    const fresh = await service.sessions.issue({ ...WHO, subject: 'u-2' }, recordingContext())
    const { response } = await service.ask({ cookie: service.due }, () => answer({}, fresh.cookies))
    expect(response.cookies).toEqual(fresh.cookies)
  })

  it('does not resurrect a session the handler signed out: the clearing line is the only cookie sent', async () => {
    const service = await cachedService()
    const { response } = await service.ask({ cookie: service.due }, () => answer({}, service.sessions.clear()))
    expect(response.cookies).toEqual([CLEARED])
  })
})

describe('an identity step inside the header rules of the kernel', () => {
  it('lets the rule cache the page for a year when the request carries no session', async () => {
    const { response } = await (await cachedService()).ask()
    expect(response.headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  it('keeps the page of a signed-in visitor private under the rule, with none of its lifetimes and its other header on it', async () => {
    const service = await cachedService()
    const fresh = await service.sessions.issue(WHO, recordingContext())
    const { response } = await service.ask({ cookie: (fresh.cookies[0] as string).split(';', 1)[0] as string })
    expect(response.headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'private', 'X-Content-Type-Options': 'nosniff' })
  })

  it('lets the rule cache a page for a signed-in visitor when the handler says it is public', async () => {
    const service = await cachedService()
    const fresh = await service.sessions.issue(WHO, recordingContext())
    const { response } = await service.ask({ cookie: (fresh.cookies[0] as string).split(';', 1)[0] as string }, () =>
      answer({ 'Cache-Control': 'public' })
    )
    expect(response.headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  it('leaves the service unstored when a session was rotated on the page, with none of the lifetimes of the rule and its other header on it', async () => {
    const service = await cachedService()
    const { response } = await service.ask({ cookie: service.due })
    expect(response.headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  })

  it('leaves the service unstored when a stale session was cleared on the page', async () => {
    const service = await cachedService()
    const { response } = await service.ask({ cookie: '__Host-session=AQEC' })
    expect({ headers: response.headers, cookies: response.cookies }).toEqual({
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      cookies: [CLEARED],
    })
  })

  it('leaves a refusal that clears a revoked session unstored under the rule', async () => {
    const reading = { outcome: 'refused', status: 401, code: 'session-revoked', cookies: [CLEARED] }
    const step = requireIdentity([scripted('session', { ambient: true, reading })], { challenge: null })
    const { response } = await drive([headerRules([YEAR]), step.step], requestFor('GET', '/tree'))
    expect(response.headers).toEqual({
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
  })
})
