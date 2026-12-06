import type { AnyStep, Driven } from './__test-utils__/steps'
import type { SameSite } from './index'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { chain, guard } from '../service/pipeline'
import { jsonResponse } from '../service/responses'
import { route, router } from '../service/router'
import { ecPair } from './__test-utils__/keys'
import { memoryStore } from './__test-utils__/memory-store'
import { requestFor } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { jsonAnswer, scriptedFetch } from './__test-utils__/scripted-fetch'
import { drive, wire } from './__test-utils__/steps'
import { discoveryDocument, keySet, signToken, tokenTimes } from './__test-utils__/tokens'
import { createIdentityProvider, createSessions, requireIdentity, requireRole, sessionCookie, sessionRoutes } from './index'

/** A service that signs people in, and a browser that keeps its cookies by hand and follows no redirect. */
interface World {
  /** Sends a request with the cookies the browser holds, and keeps the cookies of the answer. */
  visit(method: string, target: string, headers?: Record<string, string>): Promise<Driven>
  /** Signs in: asks the service for a sign-in, lets the provider answer it, and sends the answer to the callback. */
  signIn(returnTo: string): Promise<Driven>
  /** Sends the provider's answer of the last sign-in to the callback once more, with a copy of the flow cookie it came back with. */
  replay(): Promise<Driven>
  /** The `cookie` header the browser would send now. */
  cookies(): string
  /** Everything every request so far annotated, as one text. */
  logged(): string
}

const ISSUER = 'https://idp.example'
const ORIGIN = 'https://app.example'
const PROVIDER_KEY = ecPair('composition-sign-in')
const CLIENT_SECRET = 'composition-client-secret'

/**
 * Builds a service from the entry's barrel: a relying party over a scripted provider, revocable sessions, the three session routes,
 * a page for anyone signed in and a page for the `admin` role, behind one router.
 *
 * @param groups - The groups the provider says the person is in.
 * @param sameSite - The `SameSite` of the session cookie.
 * @returns The service and its browser.
 */
const world = (groups: readonly string[], sameSite: SameSite = 'lax'): World => {
  const clock = handClock()
  const store = memoryStore(clock)
  const jar = new Map<string, string>()
  const lines: string[] = []
  let nonce = ''
  let answered = { target: '', flow: '' }
  const stand = scriptedFetch([], (call) => {
    if (call.url === `${ISSUER}/.well-known/openid-configuration`) {
      return jsonAnswer(200, discoveryDocument(ISSUER))
    }
    if (call.url === `${ISSUER}/jwks`) {
      return jsonAnswer(200, keySet([{ kid: 'p1', pair: PROVIDER_KEY }]))
    }
    const claims = { iss: ISSUER, sub: 'person-7', aud: 'reports', ...tokenTimes(clock.now()), nonce, groups }
    return jsonAnswer(200, {
      access_token: 'access',
      token_type: 'Bearer',
      id_token: signToken({ alg: 'ES256', kid: 'p1' }, claims, PROVIDER_KEY.privateKey),
    })
  })
  const provider = createIdentityProvider(
    {
      issuer: ISSUER,
      clientId: 'reports',
      clientSecret: { reveal: () => CLIENT_SECRET },
      redirectUri: `${ORIGIN}/auth/callback`,
      keys: ringOf('k1'),
      store,
    },
    { clock, http: stand.http }
  )
  const sessions = createSessions({ keys: ringOf('k1'), store, sameSite }, { clock })
  const auth = sessionRoutes({
    provider,
    sessions,
    origins: [ORIGIN],
    // note: a service keeps of a directory's groups only what fits a role
    admit: (claims) => ({
      subject: claims['sub'] as string,
      tenant: 'acme',
      roles: (claims['groups'] as string[]).filter((group) => /^[!-~]{1,64}$/.test(group)).slice(0, 64),
    }),
  })
  const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
  const admins = chain(callers.step, requireRole('admin'))
  const table = router({
    'auth.sign-in': auth.signIn,
    'auth.callback': auth.callback,
    'auth.sign-out': auth.signOut,
    me: route(
      'GET',
      '/me',
      guard(callers.step, (_request, { principal }) => jsonResponse(200, { subject: principal.subject, roles: principal.roles }))
    ),
    admin: route(
      'GET',
      '/admin',
      guard(admins, (_request, { principal }) => jsonResponse(200, { subject: principal.subject, kind: principal.credential.kind }))
    ),
  }) as AnyStep
  const held = (): string => [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
  const visit = async (method: string, target: string, headers: Record<string, string> = {}): Promise<Driven> => {
    const driven = await drive([table], requestFor(method, target, { ...(jar.size === 0 ? {} : { cookie: held() }), ...headers }))
    const header = driven.response.headers['Set-Cookie']
    for (const line of [...(driven.response.cookies ?? []), ...(header === undefined ? [] : [header])]) {
      const [pair] = line.split(';', 1) as [string]
      const name = pair.slice(0, pair.indexOf('='))
      if (line.includes('; Max-Age=0;')) {
        jar.delete(name)
      } else {
        jar.set(name, pair.slice(name.length + 1))
      }
    }
    lines.push(JSON.stringify(driven.context.annotations))
    return driven
  }
  return {
    visit,
    signIn: async (returnTo: string) => {
      const sent = new URL(
        (await visit('GET', `/auth/sign-in?return_to=${encodeURIComponent(returnTo)}`, { 'sec-fetch-site': 'same-origin' })).response
          .headers['Location'] as string
      )
      // note: the provider learns the nonce from the address the browser was sent to, as a real one does
      nonce = sent.searchParams.get('nonce') as string
      const answer = new URLSearchParams({ code: 'code-of-this-sign-in', state: sent.searchParams.get('state') as string, iss: ISSUER })
      answered = { target: `/auth/callback?${answer.toString()}`, flow: `__Host-sign-in=${jar.get('__Host-sign-in')}` }
      return visit('GET', answered.target)
    },
    replay: () => visit('GET', answered.target, { cookie: `${answered.flow}; ${held()}` }),
    cookies: held,
    logged: () => lines.join('\n'),
  }
}

describe('one whole sign-in in process, on the scripted provider', () => {
  it('refuses the role-gated route before sign-in, with no challenge', async () => {
    const { response } = await world(['admin']).visit('GET', '/admin')
    expect([response.status, response.headers['WWW-Authenticate']]).toEqual([401, undefined])
  })

  it('sends the browser to the provider with a flow cookie, and back to the page it asked for with a session', async () => {
    const browser = world(['admin'])
    const { response } = await browser.signIn('/admin')
    expect([response.status, response.headers['Location'], browser.cookies()]).toEqual([
      303,
      '/admin',
      expect.stringMatching(/^__Host-session=[A-Za-z0-9_-]+$/),
    ])
  })

  it('answers the role-gated route 200 for the signed-in admin, who is the person the provider named, by a session credential', async () => {
    const browser = world(['admin'])
    await browser.signIn('/admin')
    const { response } = await browser.visit('GET', '/admin')
    expect([response.status, JSON.parse(wire(response)['body'] as string)]).toEqual([200, { subject: 'person-7', kind: 'session' }])
  })

  it('refuses the role-gated route to a person outside the group, who is signed in all the same', async () => {
    const browser = world(['staff'])
    await browser.signIn('/admin')
    const statuses = [(await browser.visit('GET', '/admin')).response.status, (await browser.visit('GET', '/me')).response.status]
    expect(statuses).toEqual([403, 200])
  })

  it('keeps of a directory`s groups only what fits a role, so a group with a space is no 500', async () => {
    const browser = world(['Domain Users', 'admin', ...Array.from({ length: 80 }, (_, index) => `group-${index}`)])
    await browser.signIn('/me')
    const { roles } = JSON.parse(wire((await browser.visit('GET', '/me')).response)['body'] as string) as { roles: string[] }
    expect([roles.length, roles.includes('admin'), roles.includes('Domain Users')]).toEqual([64, true, false])
  })

  it('ends on a page and not on a redirect for a Strict session cookie, and the next request carries the session', async () => {
    const browser = world(['admin'], 'strict')
    const { response } = await browser.signIn('/admin')
    expect([
      response.status,
      response.headers['Refresh'],
      response.headers['Location'],
      (await browser.visit('GET', '/admin')).response.status,
    ]).toEqual([200, '0; url=/admin', undefined, 200])
  })

  it('refuses the provider`s answer a second time, a copied flow cookie included, and keeps the session that was issued', async () => {
    const browser = world(['admin'])
    await browser.signIn('/admin')
    const again = await browser.replay()
    expect([again.response.status, again.context.annotations.at(-1), (await browser.visit('GET', '/admin')).response.status]).toEqual([
      400,
      ['failure', 'sign-in-flow-spent'],
      200,
    ])
  })

  it('keeps the session when a sign-out arrives without an Origin header', async () => {
    const browser = world(['admin'])
    await browser.signIn('/admin')
    const refused = await browser.visit('POST', '/auth/sign-out')
    expect([refused.response.status, (await browser.visit('GET', '/admin')).response.status]).toEqual([403, 200])
  })

  it('signs out from the service`s own origin, after which the browser holds no cookie and the route answers 401', async () => {
    const browser = world(['admin'])
    await browser.signIn('/admin')
    const out = await browser.visit('POST', '/auth/sign-out', { origin: ORIGIN })
    expect([
      out.response.status,
      out.response.headers['Location'],
      browser.cookies(),
      (await browser.visit('GET', '/admin')).response.status,
    ]).toEqual([303, '/', '', 401])
  })

  it('refuses a copy of the session cookie after sign-out as revoked', async () => {
    const browser = world(['admin'])
    await browser.signIn('/admin')
    const copy = browser.cookies()
    await browser.visit('POST', '/auth/sign-out', { origin: ORIGIN })
    const { response, context } = await browser.visit('GET', '/admin', { cookie: copy })
    expect([response.status, context.annotations]).toEqual([
      401,
      [
        ['route', 'admin'],
        ['session', 'revoked'],
        ['failure', 'session-revoked'],
      ],
    ])
  })

  it('logs the route, the authenticator and the code of a gated refusal', async () => {
    const browser = world(['staff'])
    await browser.signIn('/admin')
    expect((await browser.visit('GET', '/admin')).context.annotations).toEqual([
      ['route', 'admin'],
      ['auth', 'session'],
      ['failure', 'role-missing'],
    ])
  })

  it('logs nothing of the person, the code, the client secret or a cookie`s value across the whole journey', async () => {
    const browser = world(['admin'])
    await browser.visit('GET', '/admin')
    await browser.signIn('/admin')
    const session = browser.cookies().split('=')[1] as string
    await browser.visit('GET', '/admin')
    await browser.visit('POST', '/auth/sign-out', { origin: ORIGIN })
    const logged = browser.logged()
    expect(['person-7', 'code-of-this-sign-in', CLIENT_SECRET, session, 'acme'].filter((text) => logged.includes(text))).toEqual([])
  })
})
