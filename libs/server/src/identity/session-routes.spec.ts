import type { RoutesBench, RoutesBenchOptions } from './__test-utils__/routes-bench'
import type { Driven } from './__test-utils__/steps'
import type { SessionRoutesOptions } from './session-routes'
import type { Sessions } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { httpError } from '../service/http-error'
import { providerBench } from './__test-utils__/provider-bench'
import { recordingContext, requestFor } from './__test-utils__/requests'
import { begunFrom, ORIGIN, routesBench, SESSION_CLEARED } from './__test-utils__/routes-bench'
import { cookiePair, sessionBench, WHO } from './__test-utils__/sessions'
import { wire } from './__test-utils__/steps'
import { sessionRoutes } from './session-routes'

const NO_PATH_RULE = 'must be a path on this origin: 1 to 1024 visible ASCII characters that start with one "/" and hold no backslash.'
const NO_ORIGIN = '"origins[0]" must be a serialised origin such as "https://site.example".'
const SESSIONS_LINES = [
  '"sessions.cookieName" must be a cookie name.',
  '"sessions.sameSite" must be "lax" or "strict".',
  '"sessions.revocable" must be a boolean.',
  '"sessions.read" must be a function.',
  '"sessions.issue" must be a function.',
  '"sessions.rotate" must be a function.',
  '"sessions.clear" must be a function.',
  '"sessions.revoke" must be a function.',
]
const PROVIDER_LINES = [
  '"provider.issuer" must be 1 to 255 visible ASCII characters.',
  '"provider.begin" must be a function.',
  '"provider.complete" must be a function.',
]
const REFUSED_ORIGIN = {
  status: 403,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  cookies: [],
  body: 'Forbidden',
}
const SIGNED_OUT = {
  status: 303,
  headers: { Location: '/', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
  cookies: [SESSION_CLEARED],
  body: '',
}

/**
 * Builds the options of sound routes.
 *
 * @param overrides - Members that replace the sound ones; a member overridden with `undefined` reads as left out.
 * @returns The options.
 */
const sound = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  provider: providerBench().provider,
  sessions: sessionBench().sessions,
  origins: [ORIGIN],
  admit: () => null,
  ...overrides,
})

/**
 * Builds the routes from options no compiler has seen and gives back the lines of the error it threw.
 *
 * @param options - The options as a caller without types would write them.
 * @returns The problem lines, without their indent, or `null` when the routes were built.
 */
const problems = (options: unknown): string[] | null => {
  try {
    sessionRoutes(options as SessionRoutesOptions)
    return null
  } catch (error) {
    return (error as Error).message
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.slice(4))
  }
}

/**
 * Posts to the sign-out route.
 *
 * @param bench - The routes to post to.
 * @param headers - The request headers.
 * @returns What the request left behind.
 */
const signOut = (bench: RoutesBench, headers: Record<string, string>): Promise<Driven> =>
  bench.send(requestFor('POST', '/auth/sign-out', headers))

/**
 * Builds a bench and signs a caller in directly through its sessions.
 *
 * @param options - How the bench differs from the sound one.
 * @returns The bench, the session's id and the `cookie` header that carries it.
 */
const withSession = async (options: RoutesBenchOptions = {}): Promise<{ bench: RoutesBench; id: string; cookie: string }> => {
  const bench = routesBench(options)
  const { session, cookie } = await bench.signedIn.signIn()
  return { bench, id: session.id, cookie }
}

/**
 * Begins a sign-in that asks to return to `/reports?page=2`, completes it, and reads where the callback sends the browser.
 *
 * @param sameSite - The `SameSite` of the session cookie.
 * @param headers - The headers of the request to the sign-in route.
 * @returns The `Location` of a redirect, or the `Refresh` of the page a Strict session cookie ends on.
 */
const landing = async (sameSite: 'lax' | 'strict', headers: Record<string, string>): Promise<string | undefined> => {
  const bench = routesBench({ sessions: { sameSite } })
  const begun = await bench.send(requestFor('GET', '/auth/sign-in?return_to=/reports%3Fpage%3D2', headers))
  const { response } = await bench.send(bench.idp.answer(begunFrom(begun.response)))
  return response.headers['Refresh'] ?? response.headers['Location']
}

describe('sessionRoutes, its options', () => {
  it('builds three frozen routes at the default paths', () => {
    const { auth } = routesBench()
    expect([
      Object.isFrozen(auth),
      ...[auth.signIn, auth.callback, auth.signOut].map(({ method, pattern }) => `${method} ${pattern}`),
    ]).toEqual([true, 'GET /auth/sign-in', 'GET /auth/callback', 'POST /auth/sign-out'])
  })

  it('puts the routes at the paths it was told, each default standing where none was given', () => {
    const { signIn, callback, signOut } = sessionRoutes(
      sound({ paths: { signIn: '/login', signOut: '/logout' } }) as unknown as SessionRoutesOptions
    )
    expect([signIn.pattern, callback.pattern, signOut.pattern]).toEqual(['/login', '/auth/callback', '/logout'])
  })

  it('throws a TypeError whose first line names the function', () => {
    let thrown: unknown
    try {
      sessionRoutes(undefined as unknown as SessionRoutesOptions)
    } catch (error) {
      thrown = error
    }
    expect({ type: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      type: true,
      message: 'Invalid sessionRoutes options:\n  - "options" must be an object.',
    })
  })

  it.each([
    ['left out', undefined],
    ['that is no object', 'https://idp.example'],
    ['that is null', null],
  ])('names what a provider %s lacks', (_label, provider) => {
    expect(problems(sound({ provider }))).toEqual(PROVIDER_LINES)
  })

  it.each([
    ['an empty issuer', { issuer: '' }, [PROVIDER_LINES[0]]],
    ['an issuer with a space', { issuer: 'my provider' }, [PROVIDER_LINES[0]]],
    ['an issuer of 256 characters', { issuer: 'i'.repeat(256) }, [PROVIDER_LINES[0]]],
    ['no begin', { begin: undefined }, [PROVIDER_LINES[1]]],
    ['a complete that is no function', { complete: true }, [PROVIDER_LINES[2]]],
  ])('refuses a provider with %s', (_label, members, lines) => {
    expect(problems(sound({ provider: { ...providerBench().provider, ...members } }))).toEqual(lines)
  })

  it('accepts a provider of another making whose issuer is no URL', () => {
    expect(problems(sound({ provider: { issuer: 'urn:example:idp', begin: async () => null, complete: async () => null } }))).toBeNull()
  })

  it.each([
    ['left out', undefined],
    ['that are no object', 7],
  ])('names what sessions %s lack', (_label, sessions) => {
    expect(problems(sound({ sessions }))).toEqual(SESSIONS_LINES)
  })

  it.each([
    ['an empty cookie name', { cookieName: '' }, 0],
    ['a sameSite of none', { sameSite: 'none' }, 1],
    ['a revocable that is no boolean', { revocable: 'yes' }, 2],
    ['no read', { read: undefined }, 3],
    ['no issue', { issue: undefined }, 4],
    ['no rotate', { rotate: undefined }, 5],
    ['no clear', { clear: undefined }, 6],
    ['no revoke', { revoke: undefined }, 7],
  ])('refuses sessions with %s', (_label, members, line) => {
    expect(problems(sound({ sessions: { ...sessionBench().sessions, ...members } }))).toEqual([SESSIONS_LINES[line]])
  })

  it.each([
    ['left out', undefined, ['"origins" must be an array of 1 to 32 serialised origins.']],
    ['that are empty', [], ['"origins" must be an array of 1 to 32 serialised origins.']],
    ['with a trailing slash', ['https://app.example/'], [NO_ORIGIN]],
    ['that hold the opaque origin', ['null'], [NO_ORIGIN]],
    ['that hold a wildcard', ['*'], [NO_ORIGIN]],
  ])('refuses origins %s', (_label, origins, lines) => {
    expect(problems(sound({ origins }))).toEqual(lines)
  })

  it.each([
    ['left out', undefined],
    ['that is an object', { subject: 'u-1' }],
  ])('refuses an admission %s', (_label, admit) => {
    expect(problems(sound({ admit }))).toEqual(['"admit" must be a function.'])
  })

  it.each([
    ['that are a text', '/auth'],
    ['that are null', null],
    ['that are a number', 7],
  ])('refuses paths %s', (_label, paths) => {
    expect(problems(sound({ paths }))).toEqual(['"paths" must be an object.'])
  })

  it('refuses an option it does not know, such as the place after sign-out under a mistyped name', () => {
    expect(problems(sound({ afterSignout: '/bye' }))).toEqual(['"afterSignout" is not an option.'])
  })

  it('refuses a path under a mistyped name', () => {
    expect(problems(sound({ paths: { signin: '/login' } }))).toEqual(['"paths.signin" is not an option.'])
  })

  it('lists a path that is no option after the problems of the three paths', () => {
    expect(problems(sound({ paths: { signIn: 'login', signin: '/login' } }))).toEqual([
      '"paths.signIn" must be a static path such as "/auth/sign-in".',
      '"paths.signin" is not an option.',
    ])
  })

  it.each([
    ['signIn', '/auth/:provider/sign-in', '/auth/sign-in'],
    ['signIn', 'auth/sign-in', '/auth/sign-in'],
    ['callback', '/auth/callback/', '/auth/callback'],
    ['callback', '/auth/*rest', '/auth/callback'],
    ['signOut', 7, '/auth/sign-out'],
    ['signOut', '', '/auth/sign-out'],
  ])('refuses a %s path of %j', (name, path, example) => {
    expect(problems(sound({ paths: { [name]: path } }))).toEqual([`"paths.${name}" must be a static path such as "${example}".`])
  })

  it('names every path that is no static pattern, and not that two are the same', () => {
    expect(problems(sound({ paths: { signIn: '/:a', callback: '/:a', signOut: '/out' } }))).toEqual([
      '"paths.signIn" must be a static path such as "/auth/sign-in".',
      '"paths.callback" must be a static path such as "/auth/callback".',
    ])
  })

  it.each([
    ['the sign-in and the callback', { signIn: '/auth', callback: '/auth' }],
    ['the sign-in and the sign-out, though their methods differ', { signIn: '/session', signOut: '/session' }],
    ['a path and the default of another', { signOut: '/auth/sign-in' }],
  ])('refuses the same path for %s', (_label, paths) => {
    expect(problems(sound({ paths }))).toEqual(['"paths" must name three different paths.'])
  })

  it.each([
    ['a protocol-relative address', '//evil.example'],
    ['a scheme', 'https://evil.example/'],
    ['a backslash', '/\\evil.example'],
    ['an empty text', ''],
    ['null', null],
  ])('refuses %s as the place after sign-out', (_label, afterSignOut) => {
    expect(problems(sound({ afterSignOut }))).toEqual([`"afterSignOut" ${NO_PATH_RULE}`])
  })

  it('lists every problem in the order the options are documented', () => {
    expect(problems({ paths: { signIn: '' }, afterSignOut: 'out' })).toEqual([
      ...PROVIDER_LINES,
      ...SESSIONS_LINES,
      '"origins" must be an array of 1 to 32 serialised origins.',
      '"admit" must be a function.',
      '"paths.signIn" must be a static path such as "/auth/sign-in".',
      `"afterSignOut" ${NO_PATH_RULE}`,
    ])
  })
})

describe('the sign-in route', () => {
  it('answers 302 to the provider with the flow cookie, and says that nothing may store it or pass a referrer on', async () => {
    const { response } = await routesBench().send(requestFor('GET', '/auth/sign-in'))
    expect(wire(response)).toEqual({
      status: 302,
      headers: {
        Location: expect.stringMatching(/^https:\/\/idp\.example\/authorize\?response_type=code&client_id=reports&/),
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      },
      cookies: [expect.stringMatching(/^__Host-sign-in=[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/)],
      body: '',
    })
  })

  it('has no body', async () => {
    expect((await routesBench().send(requestFor('GET', '/auth/sign-in'))).response.body).toBeNull()
  })

  it('seals the path of return_to, which the callback then sends the browser to', async () => {
    const { response } = await routesBench().signIn('/reports?page=2')
    expect(response.headers['Location']).toBe('/reports?page=2')
  })

  it('reads the first return_to when the query holds two', async () => {
    const bench = routesBench()
    const begun = await bench.send(requestFor('GET', '/auth/sign-in?return_to=/first&return_to=/second'))
    const { response } = await bench.send(bench.idp.answer(begunFrom(begun.response)))
    expect(response.headers['Location']).toBe('/first')
  })

  it.each([
    ['no return_to', '/auth/sign-in'],
    ['a protocol-relative return_to', '/auth/sign-in?return_to=//evil.example'],
    ['a return_to with a scheme', '/auth/sign-in?return_to=https://evil.example/'],
    ['a return_to with a backslash', '/auth/sign-in?return_to=/%5Cevil.example'],
    ['a return_to with a line break', '/auth/sign-in?return_to=/a%0Ab'],
    ['an empty return_to', '/auth/sign-in?return_to='],
  ])('sends the browser to the root after a sign-in begun with %s', async (_label, target) => {
    const bench = routesBench()
    const begun = await bench.send(requestFor('GET', target))
    const { response } = await bench.send(bench.idp.answer(begunFrom(begun.response)))
    expect(response.headers['Location']).toBe('/')
  })

  it.each([
    ['a link on a page of this origin', { 'sec-fetch-site': 'same-origin' }],
    ['an address the person typed', { 'sec-fetch-site': 'none' }],
  ])('keeps return_to under a Strict session cookie for %s', async (_label, headers) => {
    expect(await landing('strict', headers)).toBe('0; url=/reports?page=2')
  })

  it.each([
    ['a link on another site', { 'sec-fetch-site': 'cross-site' }],
    ['a link on a sibling subdomain', { 'sec-fetch-site': 'same-site' }],
    ['a request without fetch metadata', {}],
    ['a header sent twice, as Node.js joins it', { 'sec-fetch-site': 'same-origin, same-origin' }],
    ['a header in another case', { 'sec-fetch-site': 'Same-Origin' }],
    ['an empty header', { 'sec-fetch-site': '' }],
  ])('sends the browser to the root under a Strict session cookie for %s', async (_label, headers) => {
    expect(await landing('strict', headers)).toBe('0; url=/')
  })

  it.each([
    ['a link on another site', { 'sec-fetch-site': 'cross-site' }],
    ['a request without fetch metadata', {}],
  ])('keeps return_to under a Lax session cookie for %s', async (_label, headers) => {
    expect(await landing('lax', headers)).toBe('/reports?page=2')
  })

  it('refuses HEAD with 405 and Allow: GET, and sets no cookie', async () => {
    const { response } = await routesBench().send(requestFor('HEAD', '/auth/sign-in'))
    expect(wire(response)).toEqual({
      status: 405,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Allow: 'GET' },
      cookies: [],
      body: 'Method Not Allowed',
    })
  })

  it('begins no flow for a HEAD request', async () => {
    const bench = routesBench()
    await bench.send(requestFor('HEAD', '/auth/sign-in'))
    expect(bench.idp.fetch.calls).toEqual([])
  })

  it('answers 503 when the provider is down, as the kernel renders it', async () => {
    const bench = routesBench()
    bench.idp.fetch.queue(new Error('down'))
    const { response, context } = await bench.send(requestFor('GET', '/auth/sign-in'))
    expect([response.status, response.cookies, context.annotations]).toEqual([
      503,
      undefined,
      [
        ['route', 'auth.sign-in'],
        ['failure', 'identity-unavailable'],
      ],
    ])
  })

  it('hands the provider the context of the request', async () => {
    const seen: unknown[] = []
    const provider = {
      issuer: 'https://idp.example',
      complete: async () => null,
      begin: async (...given: unknown[]) => (seen.push(...given), { url: '/x', cookies: [] }),
    }
    const bench = routesBench({ routes: { provider: provider as never } })
    const { context } = await bench.send(requestFor('GET', '/auth/sign-in?return_to=/a'))
    expect(seen).toEqual([{ returnTo: '/a' }, expect.objectContaining({ signal: context.signal })])
  })
})

describe('the sign-out route', () => {
  it.each([
    ['without an Origin header', {}],
    ['from another origin', { origin: 'https://evil.example' }],
    ['from a sibling subdomain', { origin: 'https://other.app.example' }],
    ['from the same host over plain http', { origin: 'http://app.example' }],
    ['with the opaque origin', { origin: 'null' }],
    ['with the origin and a trailing slash', { origin: `${ORIGIN}/` }],
    ['with two Origin headers joined', { origin: `${ORIGIN}, ${ORIGIN}` }],
  ])('refuses a POST %s, signed in or not, and clears nothing', async (_label, headers) => {
    const { bench, cookie } = await withSession()
    const answers = [await signOut(bench, { ...headers, cookie }), await signOut(bench, headers)]
    expect(answers.map(({ response }) => wire(response))).toEqual([REFUSED_ORIGIN, REFUSED_ORIGIN])
  })

  it('logs a refused origin as origin-not-allowed', async () => {
    const { context } = await signOut(routesBench(), { origin: 'https://evil.example' })
    expect(context.annotations).toEqual([
      ['route', 'auth.sign-out'],
      ['failure', 'origin-not-allowed'],
    ])
  })

  it('refuses a cross-site POST that arrives without the cookie, the forced sign-out, before it reads or revokes anything', async () => {
    const { bench } = await withSession({ sessions: { store: true } })
    bench.signedIn.store.fail()
    const { response } = await signOut(bench, { origin: 'https://evil.example' })
    expect([response.status, response.cookies, bench.signedIn.store.writes]).toEqual([403, undefined, []])
  })

  it('checks the origin before a session that is still good is revoked', async () => {
    const { bench, cookie } = await withSession({ sessions: { store: true } })
    await signOut(bench, { cookie })
    expect((await bench.signedIn.sessions.read(requestFor('GET', '/', { cookie }), recordingContext())).state).toBe('valid')
  })

  it('answers 303 to the root and clears the session cookie for a listed origin', async () => {
    const { bench, cookie } = await withSession()
    expect(wire((await signOut(bench, { origin: ORIGIN, cookie })).response)).toEqual(SIGNED_OUT)
  })

  it('has no body', async () => {
    expect((await signOut(routesBench(), { origin: ORIGIN })).response.body).toBeNull()
  })

  it('accepts any of the listed origins', async () => {
    const bench = routesBench({ routes: { origins: [ORIGIN, 'https://admin.app.example'] } })
    expect((await signOut(bench, { origin: 'https://admin.app.example' })).response.status).toBe(303)
  })

  it('sends the browser to the place it was told', async () => {
    const bench = routesBench({ routes: { afterSignOut: '/goodbye?from=sign-out' } })
    expect((await signOut(bench, { origin: ORIGIN })).response.headers['Location']).toBe('/goodbye?from=sign-out')
  })

  it('revokes the session through the store when sessions are revocable', async () => {
    const { bench, id, cookie } = await withSession({ sessions: { store: true } })
    await signOut(bench, { origin: ORIGIN, cookie })
    expect(bench.signedIn.store.writes).toEqual([{ key: `identity:sid:${id}`, value: '1', ttlMs: 2592060000 }])
  })

  it('leaves a copy of the cookie revoked', async () => {
    const { bench, cookie } = await withSession({ sessions: { store: true } })
    await signOut(bench, { origin: ORIGIN, cookie })
    expect((await bench.signedIn.sessions.read(requestFor('GET', '/', { cookie }), recordingContext())).state).toBe('revoked')
  })

  it('revokes nothing when sessions are not revocable, and still clears the cookie', async () => {
    const { bench, cookie } = await withSession()
    const { response } = await signOut(bench, { origin: ORIGIN, cookie })
    expect([wire(response), bench.signedIn.store.writes]).toEqual([SIGNED_OUT, []])
  })

  it.each([
    ['no session', undefined],
    ['a session cookie that cannot be opened', '__Host-session=AQEC'],
    ['another cookie only', 'theme=dark'],
  ])('answers the same 303 to a request with %s, and revokes nothing', async (_label, cookie) => {
    const bench = routesBench({ sessions: { store: true } })
    const { response } = await signOut(bench, { origin: ORIGIN, ...(cookie === undefined ? {} : { cookie }) })
    expect([wire(response), bench.signedIn.store.writes]).toEqual([SIGNED_OUT, []])
  })

  it('answers the same 303 to a session that has expired, and revokes nothing', async () => {
    const { bench, cookie } = await withSession({ sessions: { store: true } })
    bench.clock.shift(3600000)
    const { response } = await signOut(bench, { origin: ORIGIN, cookie })
    expect([wire(response), bench.signedIn.store.writes]).toEqual([SIGNED_OUT, []])
  })

  it('answers 503 and keeps the cookie when the store cannot be reached, so a retry can still name the session', async () => {
    const { bench, cookie } = await withSession({ sessions: { store: true } })
    bench.signedIn.store.fail()
    const { response, context } = await signOut(bench, { origin: ORIGIN, cookie })
    expect([wire(response), context.reports.map(([code]) => code)]).toEqual([
      {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        cookies: [],
        body: 'Service Unavailable',
      },
      ['identity-store-failed'],
    ])
  })

  it('answers 503 and keeps the cookie when the session reads but its revocation cannot be written', async () => {
    const { sessions } = sessionBench()
    const cut: Sessions = { ...sessions, revocable: true, revoke: () => Promise.reject(httpError(503, 'identity-unavailable')) }
    const bench = routesBench({ routes: { sessions: cut } })
    const issued = await sessions.issue(WHO, recordingContext())
    const { response } = await signOut(bench, { origin: ORIGIN, cookie: cookiePair(issued.cookies[0]) })
    expect([response.status, response.cookies]).toEqual([503, undefined])
  })

  it('signs the caller out once the store is back', async () => {
    const { bench, cookie } = await withSession({ sessions: { store: true } })
    bench.signedIn.store.fail()
    await signOut(bench, { origin: ORIGIN, cookie })
    bench.signedIn.store.heal()
    expect(wire((await signOut(bench, { origin: ORIGIN, cookie })).response)).toEqual(SIGNED_OUT)
  })

  it('hands the sessions the request and its context', async () => {
    const { bench, id, cookie } = await withSession()
    const seen: unknown[] = []
    const watched: Sessions = {
      ...bench.signedIn.sessions,
      revocable: true,
      revoke: async (...given) => void seen.push(...given),
    }
    const { context } = await signOut(routesBench({ routes: { sessions: watched } }), { origin: ORIGIN, cookie })
    expect(seen).toEqual([{ id }, expect.objectContaining({ signal: context.signal })])
  })
})
