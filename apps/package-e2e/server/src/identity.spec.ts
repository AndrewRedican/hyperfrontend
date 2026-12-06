/**
 * Identity E2E tests for `@hyperfrontend/server`.
 *
 * The packed tarball is installed into a consumer outside the workspace, and the suite writes a service into it in the
 * shape a generated service has: a definition module and a main that calls the runner. The service runs as a process of
 * its own under plain Node and signs people in at a stand-in OpenID Connect provider on loopback, which the suite runs
 * itself. A client that keeps cookies by hand and follows no redirect takes every hop of a sign-in, so each answer of
 * the service is seen as a browser would be sent it. One case leaves loopback, on Linux: it reaches a real public
 * issuer over TLS through the package's own HTTP client.
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { Answer, HandClient } from './support/hand-client'
import type { Service } from './support/service-process'
import type { StandInFault, StandInProvider } from './support/stand-in-provider'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { get } from 'node:https'
import { join } from 'node:path'
import { after, before, it as nodeIt } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'
import { createHandClient, sendOnce } from './support/hand-client'
import { IDENTITY_SERVICE_FILES, IDENTITY_VARIABLES } from './support/identity-service'
import { ROTATED_KEY_WAIT_MS, discard, lines, startMain, started, stopped } from './support/service-process'
import { startStandInProvider } from './support/stand-in-provider'

/** A sign-in taken as far as the provider's answer. */
interface Hops {
  /** What the service's sign-in route answered. */
  readonly begun: Answer
  /** What the provider's authorization endpoint answered. */
  readonly authorized: Answer
  /** The path and query the provider sent the browser back to. */
  readonly target: string
}

/** A sign-in taken to its end. */
interface SignIn extends Hops {
  /** What the service's callback route answered. */
  readonly callback: Answer
}

/** What the first suite saw, gathered before its service was stopped. */
interface Seen {
  anonymous: Answer
  admin: SignIn
  tokenAsks: number[]
  basic: boolean
  verifier: boolean
  adminPage: Answer
  adminMe: Answer
  replayed: Answer
  outsider: SignIn
  outsiderPage: Answer
  outsiderMe: Answer
  many: SignIn
  manyMe: Answer
  changedState: Answer
  flowKept: boolean
  refused: SignIn
  flowCleared: boolean
  faults: Array<[StandInFault, number | undefined, boolean]>
  forcedOut: Answer
  keptSession: boolean
  signedOut: Answer
  clearedSession: boolean
  afterSignOut: Answer
  workloads: Array<number | undefined>
  workloadMe: Answer
  otherAudience: Answer
  rotated: Answer
  exit: ChildExit
  leaked: string[]
}

// why: the service listens on a port the system picks, which nothing knows when its environment is written, so its public origin is one the suite stands in for, as a proxy in front of it would: each redirect's path is sent to the port the started line names.
const ORIGIN = 'http://127.0.0.1'

/** The client the service is registered as at the stand-in. */
const CLIENT_ID = 'reports-e2e'

// why: the characters after the random part are ones a Basic credential must encode, so a client that sent the secret as it stands would be refused.
const CLIENT_SECRET = `${randomBytes(24).toString('base64url')} /+:%`

/** The ring the service seals its cookies under, made for this run. */
const SESSION_KEYS = `k1:${randomBytes(32).toString('base64url')}`

/** The audience of the workload tokens the service accepts. */
const CI_AUDIENCE = 'reports-ci'

/** Who signs in, by what the suite expects of each. */
const PEOPLE = {
  admin: 'person-admin-marker',
  outsider: 'person-outsider-marker',
  many: 'person-many-marker',
  workload: 'workload-ci-marker',
}

/** Eighty group names a role can hold, behind one it cannot: more than a caller may have roles. */
const MANY_GROUPS = ['Domain Users', ...Array.from({ length: 80 }, (_, index) => `group-${index + 1}`)]

/** Everything one answer of the token endpoint can get wrong. */
const FAULTS: readonly StandInFault[] = ['nonce', 'audience', 'issuer', 'expired', 'signature', 'token-status']

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

/**
 * Starts the service against a stand-in, on a port the system picks.
 *
 * @param issuer - The issuer of the stand-in.
 * @param variables - Further variables set for the service.
 * @returns The process and readers of what it writes.
 */
function startService(issuer: string, variables: NodeJS.ProcessEnv = {}): Service {
  const environment = {
    PORT: '0',
    ORIGIN,
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: CLIENT_ID,
    OIDC_CLIENT_SECRET: CLIENT_SECRET,
    SESSION_KEYS,
    CI_AUDIENCE,
    ...variables,
  }
  return startMain(join(consumer.path, 'identity', 'main.mjs'), consumer.path, environment, IDENTITY_VARIABLES)
}

/**
 * Ends what a suite left running: its service, and the stand-in it signed in at.
 *
 * @param service - The process, when the suite got as far as starting one.
 * @param provider - The stand-in, when the suite got as far as starting one.
 */
async function leave(service: Service | undefined, provider: StandInProvider | undefined): Promise<void> {
  await discard(service)
  await provider?.close()
}

/**
 * Takes a sign-in as far as the provider's answer: the service's redirect, then the provider's.
 *
 * @param client - The client that signs in.
 * @param site - What the first request says in `Sec-Fetch-Site`; what a browser says of a link on the service's own page when omitted.
 * @returns Both answers, and where the provider sends the browser back to.
 */
async function toProvider(client: HandClient, site = 'same-origin'): Promise<Hops> {
  const begun = await client.visit('GET', '/auth/sign-in?return_to=/admin', { 'Sec-Fetch-Site': site })
  const authorized = await sendOnce(begun.headers.location ?? '')
  const back = new URL(authorized.headers.location ?? '')
  return { begun, authorized, target: `${back.pathname}${back.search}` }
}

/**
 * Takes a sign-in to its end.
 *
 * @param client - The client that signs in.
 * @param site - What the first request says in `Sec-Fetch-Site`; what a browser says of a link on the service's own page when omitted.
 * @returns The three hops and what the callback route answered.
 */
async function signIn(client: HandClient, site?: string): Promise<SignIn> {
  const hops = await toProvider(client, site)
  return { ...hops, callback: await client.visit('GET', hops.target) }
}

/**
 * Reduces the `Set-Cookie` lines of an answer to their shape.
 *
 * @param answer - What a request came back with.
 * @returns Each line with its sealed value replaced by a mark, so that an assertion prints no cookie.
 */
function cookieShapes(answer: Answer | undefined): string[] {
  return (answer?.headers['set-cookie'] ?? []).map((line) => line.replace(/^([a-z-]+)=[A-Za-z0-9_-]+;/, '$1=<sealed>;'))
}

/**
 * Reads the JSON body of an answer.
 *
 * @param answer - What a request came back with.
 * @returns The status and the parsed body, or `null` for a body that is no JSON.
 */
function jsonOf(answer: Answer | undefined): { status: number | undefined; body: unknown } {
  try {
    return { status: answer?.status, body: JSON.parse(answer?.body ?? 'null') }
  } catch {
    return { status: answer?.status, body: null }
  }
}

/**
 * Makes a well-formed RS256 token for an issuer, signed with a key nobody publishes.
 *
 * @param issuer - The issuer the token names.
 * @returns The compact token.
 */
function strayToken(issuer: string): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const segment = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const input = `${segment({ alg: 'RS256', kid: 'identity-e2e-unpublished', typ: 'JWT' })}.${segment({ iss: issuer, sub: 'nobody', aud: 'not-a-client', iat: now, exp: now + 300 })}`
  return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`
}

/**
 * Asks a real issuer for its discovery document with the platform's own client, to tell an absent network from a fault of the package.
 *
 * @param address - The address of the document.
 * @returns `true` when it answered 200 within five seconds.
 */
function reachable(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const asked = get(address, { agent: false }, (response) => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    asked.setTimeout(5000, () => asked.destroy(new Error('timeout')))
    asked.on('error', () => resolve(false))
  })
}

before(() => consumer.writeTree(IDENTITY_SERVICE_FILES))

describe('@hyperfrontend/server identity', () => {
  describe('signing in at a stand-in provider', () => {
    let provider: StandInProvider | undefined
    let service: Service | undefined
    const seen = {} as Seen

    before(async () => {
      const standIn = await startStandInProvider({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        redirectUri: `${ORIGIN}/auth/callback`,
      })
      provider = standIn
      const running = startService(standIn.issuer)
      service = running
      const address = await started(running)
      const clients: HandClient[] = []
      const visitor = (): HandClient => clients[clients.push(createHandClient(address)) - 1]
      const tokenAsks = (): number => standIn.requests().filter((asked) => asked.path === '/token').length
      const bearer = (token: string): Promise<Answer> => sendOnce(`${address}/me`, 'GET', { authorization: `Bearer ${token}` })

      seen.anonymous = await visitor().visit('GET', '/admin')

      standIn.signInAs(PEOPLE.admin, ['admin', 'staff'])
      const admin = visitor()
      seen.admin = await signIn(admin)
      seen.tokenAsks = [tokenAsks()]
      const exchange = standIn.requests().find((asked) => asked.path === '/token')
      const encoded = (text: string): string => new URLSearchParams({ v: text }).toString().slice(2)
      seen.basic = exchange?.authorization === `Basic ${Buffer.from(`${encoded(CLIENT_ID)}:${encoded(CLIENT_SECRET)}`).toString('base64')}`
      const challenge = new URL(seen.admin.begun.headers.location ?? '').searchParams.get('code_challenge')
      seen.verifier =
        createHash('sha256')
          .update(exchange?.form.code_verifier ?? '')
          .digest('base64url') === challenge
      seen.adminPage = await admin.visit('GET', '/admin')
      seen.adminMe = await admin.visit('GET', '/me')
      seen.replayed = await admin.visit('GET', seen.admin.target)

      standIn.signInAs(PEOPLE.outsider, ['staff'])
      standIn.signWith('RS256')
      const outsider = visitor()
      seen.outsider = await signIn(outsider)
      seen.tokenAsks.push(tokenAsks())
      seen.outsiderPage = await outsider.visit('GET', '/admin')
      seen.outsiderMe = await outsider.visit('GET', '/me')

      standIn.signInAs(PEOPLE.many, MANY_GROUPS)
      const many = visitor()
      seen.many = await signIn(many)
      seen.tokenAsks.push(tokenAsks())
      seen.manyMe = await many.visit('GET', '/me')

      const tampering = visitor()
      const changed = new URL((await toProvider(tampering)).target, address)
      changed.searchParams.set('state', 'A'.repeat(22))
      seen.changedState = await tampering.visit('GET', `${changed.pathname}${changed.search}`)
      seen.flowKept = tampering.cookie('sign-in') !== undefined

      standIn.signInAs(null)
      const turnedAway = visitor()
      seen.refused = await signIn(turnedAway)
      seen.flowCleared = turnedAway.cookie('sign-in') === undefined

      standIn.signInAs(PEOPLE.admin, ['admin'])
      seen.faults = []
      for (const kind of FAULTS) {
        standIn.fault(kind)
        const unlucky = visitor()
        seen.faults.push([kind, (await signIn(unlucky)).callback.status, unlucky.cookie('session') !== undefined])
      }

      seen.forcedOut = await admin.visit('POST', '/auth/sign-out')
      seen.keptSession = admin.cookie('session') !== undefined
      seen.signedOut = await admin.visit('POST', '/auth/sign-out', { origin: ORIGIN })
      seen.clearedSession = admin.cookie('session') === undefined
      seen.afterSignOut = await admin.visit('GET', '/admin')

      const minted: string[] = []
      const mint = (audience: string): string =>
        minted[minted.push(standIn.mint({ sub: PEOPLE.workload, aud: audience, groups: ['deployer'] })) - 1]
      seen.workloadMe = await bearer(mint(CI_AUDIENCE))
      standIn.signWith('ES256')
      seen.workloads = [seen.workloadMe.status, (await bearer(mint(CI_AUDIENCE))).status]
      seen.otherAudience = await bearer(mint(`${CI_AUDIENCE}-another`))
      standIn.rotateKeys()
      const underNewKey = mint(CI_AUDIENCE)
      // why: the key set is asked for again no sooner than the cooldown the service was started with, so the token is offered until that has passed. The wait is shorter than the default cooldown, so a service that ignored the option would not answer in time.
      seen.rotated = await waitUntil(async () => await bearer(underNewKey).then((answer) => (answer.status === 200 ? answer : undefined)), {
        timeout: ROTATED_KEY_WAIT_MS,
        interval: 100,
      })

      seen.exit = await stopped(running)
      const asked = standIn.requests()
      const secrets: Array<[string, string | undefined]> = [
        ...Object.values(PEOPLE).map((subject): [string, string] => ['a subject', subject]),
        ['the client secret', CLIENT_SECRET],
        ['a ring secret', SESSION_KEYS.slice(SESSION_KEYS.indexOf(':') + 1)],
        ...clients.flatMap((client) => client.everHeld()).map((value): [string, string] => ['a cookie value', value]),
        ...minted.map((token): [string, string] => ['a workload token', token]),
        ...asked.map((request): [string, string | undefined] => ['a code', request.form.code]),
        ...asked.map((request): [string, string | undefined] => ['a verifier', request.form.code_verifier]),
        ...asked.map((request): [string, string | undefined] => ['a state', request.query.state]),
      ]
      const written = `${running.stdout()}${running.stderr()}`
      seen.leaked = secrets.filter(([, value]) => value !== undefined && written.includes(value)).map(([label]) => label)
    })

    after(() => leave(service, provider))

    it('answers 401 to a request for the gated route that carries nothing', () => {
      expect(seen.anonymous?.status).toBe(401)
    })

    it('redirects a sign-in to the provider with a challenge, a state, a nonce and an HttpOnly flow cookie', () => {
      const to = new URL(seen.admin?.begun.headers.location ?? 'http://missing.invalid/')
      const query = Object.fromEntries(to.searchParams)
      expect({
        status: seen.admin?.begun.status,
        endpoint: `${to.origin}${to.pathname}`,
        method: query.code_challenge_method,
        lengths: [query.state?.length, query.nonce?.length, query.code_challenge?.length],
        cookies: cookieShapes(seen.admin?.begun),
      }).toEqual({
        status: 302,
        endpoint: `${provider?.issuer}/authorize`,
        method: 'S256',
        lengths: [22, 22, 43],
        cookies: ['sign-in=<sealed>; Path=/; Max-Age=600; HttpOnly; SameSite=Lax'],
      })
    })

    it('is sent back from the provider to the callback with a code, the state and the issuer', () => {
      const sent = new URL(seen.admin?.begun.headers.location ?? 'http://missing.invalid/').searchParams
      const back = new URL(seen.admin?.authorized.headers.location ?? 'http://missing.invalid/')
      expect({
        status: seen.admin?.authorized.status,
        callback: `${back.origin}${back.pathname}`,
        code: back.searchParams.has('code'),
        state: back.searchParams.get('state') === sent.get('state'),
        iss: back.searchParams.get('iss'),
      }).toEqual({ status: 302, callback: `${ORIGIN}/auth/callback`, code: true, state: true, iss: provider?.issuer })
    })

    it('answers the callback with 303 to the page asked for, clears the flow cookie and sets the session cookie', () => {
      expect({
        status: seen.admin?.callback.status,
        location: seen.admin?.callback.headers.location,
        cacheControl: seen.admin?.callback.headers['cache-control'],
        cookies: cookieShapes(seen.admin?.callback),
      }).toEqual({
        status: 303,
        location: '/admin',
        cacheControl: 'no-store',
        cookies: ['sign-in=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax', 'session=<sealed>; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax'],
      })
    })

    it('answers 200 on the gated route to a session that holds the role', () => {
      expect(seen.adminPage?.status).toBe(200)
    })

    it('answers the signed-in person with their subject and roles', () => {
      expect(jsonOf(seen.adminMe)).toEqual({ status: 200, body: { subject: PEOPLE.admin, roles: ['admin', 'staff'] } })
    })

    it('answers 403 on the gated route to a person outside the group', () => {
      expect(seen.outsiderPage?.status).toBe(403)
    })

    it('answers 200 on the open route to a person outside the group', () => {
      expect(jsonOf(seen.outsiderMe)).toEqual({ status: 200, body: { subject: PEOPLE.outsider, roles: ['staff'] } })
    })

    it('signs in a person whose groups hold a name no role can have and more entries than a caller may have roles', () => {
      expect(seen.many?.callback.status).toBe(303)
    })

    it('keeps the first 64 groups that are role names in the session of that person', () => {
      expect(jsonOf(seen.manyMe)).toEqual({ status: 200, body: { subject: PEOPLE.many, roles: MANY_GROUPS.slice(1, 65) } })
    })

    it('asks the provider for the token once per sign-in', () => {
      expect(seen.tokenAsks).toEqual([1, 2, 3])
    })

    it('presents the client as a Basic credential with both halves form-encoded', () => {
      expect(seen.basic).toBe(true)
    })

    it('presents a verifier whose SHA-256 is the challenge the sign-in was begun with', () => {
      expect(seen.verifier).toBe(true)
    })

    it('answers 400 to the callback asked again with the same query after it completed', () => {
      expect(seen.replayed?.status).toBe(400)
    })

    it('answers 400 to a callback whose state was changed, and leaves the flow cookie alone', () => {
      expect({ status: seen.changedState?.status, cookies: cookieShapes(seen.changedState), kept: seen.flowKept }).toEqual({
        status: 400,
        cookies: [],
        kept: true,
      })
    })

    it('sends a sign-in the provider refused back to the callback with an error', () => {
      const back = new URL(seen.refused?.authorized.headers.location ?? 'http://missing.invalid/').searchParams
      expect({ error: back.get('error'), code: back.has('code') }).toEqual({ error: 'access_denied', code: false })
    })

    it('answers 403 to a sign-in the provider refused, and clears the flow cookie', () => {
      expect({ status: seen.refused?.callback.status, cookies: cookieShapes(seen.refused?.callback), cleared: seen.flowCleared }).toEqual({
        status: 403,
        cookies: ['sign-in=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'],
        cleared: true,
      })
    })

    it('answers 502 and sets no session cookie for an id token with a wrong nonce', () => {
      expect(seen.faults?.find(([kind]) => kind === 'nonce')).toEqual(['nonce', 502, false])
    })

    it('answers 502 and sets no session cookie for every other fault of the answer of the provider', () => {
      expect(seen.faults?.filter(([kind]) => kind !== 'nonce')).toEqual([
        ['audience', 502, false],
        ['issuer', 502, false],
        ['expired', 502, false],
        ['signature', 502, false],
        ['token-status', 502, false],
      ])
    })

    it('answers 403 to a sign-out without an origin, and keeps the session cookie', () => {
      expect({ status: seen.forcedOut?.status, cookies: cookieShapes(seen.forcedOut), kept: seen.keptSession }).toEqual({
        status: 403,
        cookies: [],
        kept: true,
      })
    })

    it('answers 303 to a sign-out from the origin of the service, and clears the session cookie', () => {
      expect({
        status: seen.signedOut?.status,
        location: seen.signedOut?.headers.location,
        cookies: cookieShapes(seen.signedOut),
        cleared: seen.clearedSession,
      }).toEqual({ status: 303, location: '/', cookies: ['session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'], cleared: true })
    })

    it('answers 401 on the gated route again after the sign-out', () => {
      expect(seen.afterSignOut?.status).toBe(401)
    })

    it('answers 200 to a workload token of the provider under either algorithm', () => {
      expect(seen.workloads).toEqual([200, 200])
    })

    it('answers a workload token with the subject and roles its claims map to', () => {
      expect(jsonOf(seen.workloadMe)).toEqual({ status: 200, body: { subject: PEOPLE.workload, roles: ['deployer'] } })
    })

    it('answers 401 with a challenge to a workload token for another audience', () => {
      expect({ status: seen.otherAudience?.status, challenge: seen.otherAudience?.headers['www-authenticate'] }).toEqual({
        status: 401,
        challenge: 'Bearer',
      })
    })

    it('answers 200 to a token under a rotated key once the cooldown has passed', () => {
      expect(seen.rotated?.status).toBe(200)
    })

    it('reports the gated refusal by route name with its failure code', () => {
      const refusals = lines(service?.stdout() ?? '').filter((line) => line.includes(' route=admin status=403 '))
      expect(refusals).toEqual([expect.stringMatching(/^request method=GET route=admin status=403 .* auth=session failure=role-missing$/)])
    })

    it('reports an identified request with the name of its authenticator', () => {
      const identified = lines(service?.stdout() ?? '').filter((line) => line.includes(' route=admin status=200 '))
      expect(identified).toEqual([expect.stringMatching(/^request method=GET route=admin status=200 .* auth=session$/)])
    })

    it('reports which check each faulty answer of the provider failed', () => {
      const failures = lines(service?.stdout() ?? '')
        .filter((line) => line.includes(' route=auth.callback status=502 '))
        .map((line) => line.split(' ').slice(6).join(' '))
      expect(failures).toEqual([
        'id_token=token-claims failure=sign-in-token-invalid',
        'id_token=token-audience failure=sign-in-token-invalid',
        'id_token=token-issuer-unknown failure=sign-in-token-invalid',
        'id_token=token-expired failure=sign-in-token-invalid',
        'id_token=token-signature failure=sign-in-token-invalid',
        'provider_error=server_error failure=sign-in-exchange-failed',
      ])
    })

    it('writes no subject, secret, token, code or cookie value on either stream', () => {
      expect(seen.leaked).toEqual([])
    })

    it('writes nothing on standard error', () => {
      expect(service?.stderr()).toBe('')
    })

    it('stops with exit code 0 when its channel closes', () => {
      expect(seen.exit).toEqual({ code: 0, signal: null })
    })
  })

  describe('with a Strict session cookie', () => {
    let provider: StandInProvider | undefined
    let service: Service | undefined
    let signedIn: SignIn | undefined
    let page: Answer | undefined
    let linked: SignIn | undefined

    before(async () => {
      const standIn = await startStandInProvider({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        redirectUri: `${ORIGIN}/auth/callback`,
      })
      provider = standIn
      const running = startService(standIn.issuer, { SESSION_SAME_SITE: 'strict' })
      service = running
      const origin = await started(running)
      const client = createHandClient(origin)
      standIn.signInAs(PEOPLE.admin, ['admin'])
      signedIn = await signIn(client)
      page = await client.visit('GET', '/admin')
      linked = await signIn(createHandClient(origin), 'cross-site')
      await stopped(running)
    })

    after(() => leave(service, provider))

    it('answers the callback with a page that asks the browser to move on, and with both cookies', () => {
      expect({
        status: signedIn?.callback.status,
        refresh: signedIn?.callback.headers.refresh,
        location: signedIn?.callback.headers.location,
        body: signedIn?.callback.body,
        cookies: cookieShapes(signedIn?.callback),
      }).toEqual({
        status: 200,
        refresh: '0; url=/admin',
        location: undefined,
        body: '',
        cookies: [
          'sign-in=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
          'session=<sealed>; Path=/; Max-Age=3600; HttpOnly; SameSite=Strict',
        ],
      })
    })

    it('answers 200 on the gated route to the session the page set', () => {
      expect(page?.status).toBe(200)
    })

    it('ends a sign-in begun from a link on another site on the root, whatever path the link asked for', () => {
      expect({ status: linked?.callback.status, refresh: linked?.callback.headers.refresh }).toEqual({ status: 200, refresh: '0; url=/' })
    })
  })

  describe('against a real issuer', () => {
    const ISSUER = 'https://accounts.google.com'

    nodeIt(
      'begins a sign-in from the discovery document and refuses a stray token against the key set, both fetched over TLS',
      { skip: process.platform === 'linux' ? false : 'real issuer: Linux only' },
      async (test) => {
        if (!(await reachable(`${ISSUER}/.well-known/openid-configuration`))) {
          test.skip('real issuer: accounts.google.com is not reachable from here')
          return
        }
        const result = consumer.run(
          async (given: { issuer: string; token: string }) => {
            const { randomBytes } = await import('node:crypto')
            const { asKeyRing, createIdentityProvider, createTokenVerifier } = await import('@hyperfrontend/server/identity')
            const context = { signal: new AbortController().signal, annotate: () => undefined, report: () => undefined }
            const keys = asKeyRing().read(`k1:${randomBytes(32).toString('base64url')}`)
            if (keys === undefined) throw new Error('the reader refused a ring of one key')
            const provider = createIdentityProvider({
              issuer: given.issuer,
              clientId: 'not-a-client',
              redirectUri: 'http://127.0.0.1/auth/callback',
              keys,
            })
            const verifier = createTokenVerifier({
              issuers: [
                {
                  issuer: given.issuer,
                  audience: 'not-a-client',
                  jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
                  mapClaims: () => null,
                },
              ],
            })
            const begun = new URL((await provider.begin({}, context)).url)
            return { begun: `${begun.origin}/`, verdict: await verifier.verify(given.token, context) }
          },
          { args: { issuer: ISSUER, token: strayToken(ISSUER) } }
        )
        expect(result).toEqual({ begun: `${ISSUER}/`, verdict: { ok: false, code: 'token-key-unknown' } })
      }
    )
  })
})
