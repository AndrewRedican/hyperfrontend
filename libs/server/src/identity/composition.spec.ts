import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { Handler } from '../service/contract'
import type { AnyStep, Driven } from './__test-utils__/steps'
import type { Authenticator, Identified, MaybeIdentified, Principal, TokenVerifier } from './index'
import { createHash } from 'node:crypto'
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
import { keySet, signToken, tokenTimes } from './__test-utils__/tokens'
import {
  actor,
  ambientOrigin,
  bearerToken,
  createPrincipalForwarder,
  createSessions,
  createTokenVerifier,
  credentialKey,
  FORWARDED_PRINCIPAL_HEADER,
  forwardedPrincipal,
  identityKey,
  optionalIdentity,
  registryToken,
  requireIdentity,
  requireRole,
  requireScope,
  serviceKey,
  sessionCookie,
} from './index'

/** A release as the artifact host of the specs keeps it. */
interface Release {
  /** The tenant that owns the release. */
  readonly tenant: string
  /** Who may read it. */
  readonly visibility: 'public' | 'private'
}

const PEOPLE = 'https://people.example'
const PEOPLE_KEYS = 'https://people.example/jwks'
const WORKLOADS = 'https://token.actions.githubusercontent.com'
const ORIGIN = 'https://app.example'
const PEOPLE_KEY = ecPair('composition-people')
const WORKLOAD_KEY = ecPair('composition-workloads')
const CI_KEY = createHash('sha256').update('composition, the ci key').digest('base64url')
const READER_KEY = createHash('sha256').update('composition, the reader key').digest('base64url')
const GIT_TOKEN = `hfp_${createHash('sha256').update('composition, a git token').digest('base64url')}`
const RELEASES: Readonly<Record<string, Release>> = {
  open: { tenant: 'acme', visibility: 'public' },
  internal: { tenant: 'acme', visibility: 'private' },
}

/**
 * Builds a verifier of two issuers over a scripted provider: one for people, whose `groups` become roles in the tenant `acme`,
 * and one for CI workloads, which maps one pinned repository to a publisher narrowed to writing releases and knows no other.
 *
 * @param clock - The clock the verifier reads.
 * @returns A verifier that knows the two issuers and nobody else.
 */
const verifierOf = (clock: HandClock): TokenVerifier =>
  createTokenVerifier(
    {
      issuers: [
        {
          issuer: PEOPLE,
          audience: 'reports',
          jwksUri: PEOPLE_KEYS,
          mapClaims: (claims) => ({
            subject: claims['sub'] as string,
            tenant: 'acme',
            roles: (claims['groups'] ?? []) as string[],
            scopes: null,
          }),
        },
        {
          issuer: WORKLOADS,
          audience: 'https://artifacts.example',
          jwksUri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
          algorithms: ['ES256'],
          mapClaims: (claims) =>
            claims['repository_id'] === '4217' && claims['ref'] === 'refs/heads/main'
              ? { subject: 'repo:4217:refs/heads/main', tenant: 'acme', roles: ['publisher'], scopes: ['releases:write'] }
              : null,
        },
      ],
    },
    {
      clock,
      http: scriptedFetch([], (call) =>
        jsonAnswer(200, keySet([call.url === PEOPLE_KEYS ? { kid: 'p1', pair: PEOPLE_KEY } : { kid: 'w1', pair: WORKLOAD_KEY }]))
      ).http,
    }
  )

/**
 * Signs a person's token.
 *
 * @param clock - The clock its times are taken from.
 * @param claims - Claims that replace the sound ones.
 * @returns The `authorization` header that presents it.
 */
const personToken = (clock: HandClock, claims: Record<string, unknown> = {}): string =>
  `Bearer ${signToken({ alg: 'ES256', kid: 'p1' }, { iss: PEOPLE, aud: 'reports', sub: 'u-1', ...tokenTimes(clock.now()), ...claims }, PEOPLE_KEY.privateKey)}`

/**
 * Signs a CI workload's token.
 *
 * @param clock - The clock its times are taken from.
 * @param claims - Claims that replace the sound ones.
 * @returns The `authorization` header that presents it.
 */
const workloadToken = (clock: HandClock, claims: Record<string, unknown> = {}): string =>
  `Bearer ${signToken(
    { alg: 'ES256', kid: 'w1' },
    {
      iss: WORKLOADS,
      aud: 'https://artifacts.example',
      sub: 'repo:acme/site:ref:refs/heads/main',
      repository_id: '4217',
      ref: 'refs/heads/main',
      jti: 'run-1',
      ...tokenTimes(clock.now()),
      ...claims,
    },
    WORKLOAD_KEY.privateKey
  )}`

/**
 * Builds the two service keys of the artifact host: one that publishes and one that only identifies its holder.
 *
 * @returns The authenticator for `X-Api-Key`.
 */
const keysOf = (): Authenticator =>
  serviceKey({
    realm: 'artifacts',
    keys: {
      ci: { secret: { reveal: () => CI_KEY }, tenant: 'acme', roles: ['publisher'], scopes: ['releases:write'] },
      reader: { secret: { reveal: () => READER_KEY }, tenant: 'globex', roles: [], scopes: null },
    },
  })

/**
 * Reads what a request left behind as a spec states it.
 *
 * @param driven - What the request left behind.
 * @returns The status, the failure code logged, and the body as JSON when it is JSON.
 */
const told = (driven: Driven): unknown[] => {
  const { body } = wire(driven.response)
  const failure = driven.context.annotations.find(([name]) => name === 'failure')?.[1] ?? null
  return [driven.response.status, failure, (body as string).startsWith('{') ? JSON.parse(body as string) : body]
}

/**
 * Answers with who the handler saw, in the words of the tier's own three functions.
 *
 * @param principal - The caller the handler was given.
 * @returns A 200 that names the caller.
 */
const sawCaller = (principal: Principal): ReturnType<typeof jsonResponse> =>
  jsonResponse(200, { who: identityKey(principal), by: credentialKey(principal), via: actor(principal).credential.via })

describe('the barrel', () => {
  it('exports the twenty-two functions and the one constant of the entry, and nothing else at run time', async () => {
    expect(Object.keys(await import('./index')).sort()).toEqual([
      'FORWARDED_PRINCIPAL_HEADER',
      'actor',
      'ambientOrigin',
      'asIssuer',
      'asKeyRing',
      'bearerToken',
      'claimText',
      'createIdentityProvider',
      'createPrincipalForwarder',
      'createSessions',
      'createTokenVerifier',
      'credentialKey',
      'forwardedPrincipal',
      'identityKey',
      'optionalIdentity',
      'pinnedClaimMapper',
      'registryToken',
      'requireIdentity',
      'requireRole',
      'requireScope',
      'serviceKey',
      'sessionCookie',
      'sessionRoutes',
    ])
  })
})

describe('three authenticators and an origin check in front of one handler', () => {
  /**
   * Sends a request to a handler behind a session, a token and a key, with sessions held to one origin.
   *
   * @param method - The request method.
   * @param credentials - Which credentials the request carries.
   * @param origin - The `Origin` header, when the request has one.
   * @returns What the request left behind.
   */
  const sent = async (method: string, credentials: readonly ('session' | 'bearer' | 'key')[], origin?: string): Promise<Driven> => {
    const clock = handClock()
    const sessions = createSessions({ keys: ringOf('k1') }, { clock })
    const issued = await sessions.issue({ issuer: PEOPLE, subject: 'u-1', tenant: 'acme', roles: [] }, requestContext())
    const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' }), bearerToken(verifierOf(clock)), keysOf()], {
      challenge: 'Bearer',
    })
    const sameOrigin = chain(callers.step, ambientOrigin([ORIGIN]))
    const rename: Handler<Identified> = (_request, { principal }) => sawCaller(principal)
    const headers = {
      ...(credentials.includes('session') ? { cookie: (issued.cookies[0] as string).split(';', 1)[0] as string } : {}),
      ...(credentials.includes('bearer') ? { authorization: personToken(clock) } : {}),
      ...(credentials.includes('key') ? { 'x-api-key': CI_KEY } : {}),
      ...(origin === undefined ? {} : { origin }),
    }
    return drive([], requestFor(method, '/settings/name', headers), guard(sameOrigin, rename) as never)
  }

  it('lets a signed token through on POST without an Origin header, as a bearer credential', async () => {
    expect(told(await sent('POST', ['bearer']))).toEqual([200, null, expect.objectContaining({ who: `${PEOPLE} u-1`, via: null })])
  })

  it('lets a service key through on POST without an Origin header, as the key it is', async () => {
    expect(told(await sent('POST', ['key']))).toEqual([
      200,
      null,
      { who: 'urn:service-keys:artifacts ci', by: 'key urn:service-keys:artifacts ci', via: null },
    ])
  })

  it('lets a session through on POST from the listed origin', async () => {
    expect(told(await sent('POST', ['session'], ORIGIN))).toEqual([200, null, expect.objectContaining({ who: `${PEOPLE} u-1` })])
  })

  it.each([
    ['without an Origin header', undefined],
    ['from another origin', 'https://evil.example'],
    ['with the opaque origin', 'null'],
  ])('refuses a session on POST %s', async (_label, origin) => {
    expect(told(await sent('POST', ['session'], origin))).toEqual([403, 'origin-not-allowed', 'Forbidden'])
  })

  it('lets a session through on GET without an Origin header', async () => {
    expect((await sent('GET', ['session'])).response.status).toBe(200)
  })

  it.each([
    ['session', 'GET'],
    ['bearer', 'POST'],
    ['key', 'POST'],
  ] as const)('marks the answer to a %s as private, since the handler says nothing about caching', async (credential, method) => {
    expect((await sent(method, [credential])).response.headers['Cache-Control']).toBe('private')
  })

  it('prefers the explicit credential to the cookie beside it, so the origin check does not apply', async () => {
    expect(told(await sent('POST', ['session', 'key']))).toEqual([
      200,
      null,
      expect.objectContaining({ who: 'urn:service-keys:artifacts ci' }),
    ])
  })

  it('refuses a request with a token and a key, whichever is listed first', async () => {
    expect(told(await sent('POST', ['bearer', 'key']))).toEqual([401, 'credential-ambiguous', 'Unauthorized'])
  })

  it('answers nobody 401 with the challenge of the step', async () => {
    const driven = await sent('POST', [])
    expect([...told(driven), driven.response.headers['WWW-Authenticate']]).toEqual([401, 'unauthenticated', 'Unauthorized', 'Bearer'])
  })
})

describe("the artifact host's publisher and readers", () => {
  /**
   * Sends a request to the artifact host of the specs: one route that publishes and one that reads.
   *
   * @param method - The request method.
   * @param target - The request target.
   * @param headers - A function of the clock that gives the request headers.
   * @returns What the request left behind.
   */
  const sent = (method: string, target: string, headers: (clock: HandClock) => Record<string, string> = () => ({})): Promise<Driven> => {
    const clock = handClock()
    const verifier = verifierOf(clock)
    const publishers = requireIdentity([bearerToken(verifier), keysOf()], { challenge: 'Bearer' })
    const publisher = chain(publishers.step, requireRole('publisher'), requireScope('releases:write'))
    const readers = optionalIdentity([bearerToken(verifier), keysOf()], { challenge: null })
    const put: Handler<Identified> = (_request, { principal }) => sawCaller(principal)
    const read: Handler<MaybeIdentified> = (request, { principal }) => {
      const release = RELEASES[request.params['name'] as string] ?? null
      if (release !== null && release.visibility === 'public') return jsonResponse(200, { name: request.params['name'] })
      if (principal === null) return readers.refuse(principal, { hide: true })
      if (release === null || principal.tenant !== release.tenant) return readers.refuse(principal, { hide: true })
      return jsonResponse(200, { name: request.params['name'], reader: identityKey(principal) })
    }
    const table = router({
      'releases.put': route('PUT', '/releases', guard(publisher, put)),
      'releases.read': route('GET', '/releases/:name', guard(readers.step, read)),
    })
    return drive([table as AnyStep], requestFor(method, target, headers(clock)))
  }

  it('lets the pinned CI workload publish, as a bearer credential of the workload issuer narrowed to writing releases', async () => {
    expect(told(await sent('PUT', '/releases', (clock) => ({ authorization: workloadToken(clock) })))).toEqual([
      200,
      null,
      { who: `${WORKLOADS} repo:4217:refs/heads/main`, by: `bearer ${WORKLOADS} run-1`, via: null },
    ])
  })

  it('lets the publishing key publish', async () => {
    expect((await sent('PUT', '/releases', () => ({ 'x-api-key': CI_KEY }))).response.status).toBe(200)
  })

  it('refuses a workload of another repository, which the mapping does not know', async () => {
    expect(told(await sent('PUT', '/releases', (clock) => ({ authorization: workloadToken(clock, { repository_id: '9999' }) })))).toEqual([
      401,
      'token-unmapped',
      'Unauthorized',
    ])
  })

  it('refuses a key without the publisher role', async () => {
    expect(told(await sent('PUT', '/releases', () => ({ 'x-api-key': READER_KEY })))).toEqual([403, 'role-missing', 'Forbidden'])
  })

  it('refuses a person with the publisher role whose token is of the wrong audience', async () => {
    const headers = (clock: HandClock): Record<string, string> => ({
      authorization: personToken(clock, { aud: 'billing', groups: ['publisher'] }),
    })
    expect(told(await sent('PUT', '/releases', headers))).toEqual([401, 'token-audience', 'Unauthorized'])
  })

  it('lets a person with the publisher role publish, since a mapping that narrows nothing passes the scope check', async () => {
    const headers = (clock: HandClock): Record<string, string> => ({ authorization: personToken(clock, { groups: ['publisher'] }) })
    expect((await sent('PUT', '/releases', headers)).response.status).toBe(200)
  })

  it('serves a public release to nobody', async () => {
    expect(told(await sent('GET', '/releases/open'))).toEqual([200, null, { name: 'open' }])
  })

  it('serves a private release to a caller of its tenant', async () => {
    expect(told(await sent('GET', '/releases/internal', (clock) => ({ authorization: personToken(clock) })))).toEqual([
      200,
      null,
      { name: 'internal', reader: `${PEOPLE} u-1` },
    ])
  })

  it.each([
    ['a private release from nobody', '/releases/internal', undefined],
    ['a private release from a caller of another tenant', '/releases/internal', READER_KEY],
    ['a missing release from nobody', '/releases/absent', undefined],
    ['a missing release from a caller', '/releases/absent', READER_KEY],
  ])('hides %s behind the same 404', async (_label, target, key) => {
    const driven = await sent('GET', target, () => (key === undefined ? {} : { 'x-api-key': key }))
    expect([...told(driven), driven.response.headers]).toEqual([
      404,
      'hidden',
      'Not Found',
      { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    ])
  })

  it('refuses a wrong key on a public release, and never falls through to nobody', async () => {
    expect(told(await sent('GET', '/releases/open', () => ({ 'x-api-key': 'k'.repeat(43) })))).toEqual([401, 'key-unknown', 'Unauthorized'])
  })
})

describe("the run-state service's workload verifier", () => {
  /**
   * Sends a workload's token to a route that records a run.
   *
   * @param claims - Claims that replace the sound ones.
   * @returns What the request left behind.
   */
  const sent = (claims: Record<string, unknown> = {}): Promise<Driven> => {
    const clock = handClock()
    const workloads = requireIdentity([bearerToken(verifierOf(clock))], { challenge: 'Bearer' })
    const record: Handler<Identified> = (_request, { principal }) =>
      jsonResponse(200, { subject: principal.subject, credential: principal.credential })
    return drive([], requestFor('POST', '/runs', { authorization: workloadToken(clock, claims) }), guard(workloads.step, record) as never)
  }

  it('identifies the pinned workload by its repository id and ref, with the token id as its credential', async () => {
    expect(told(await sent())).toEqual([
      200,
      null,
      { subject: 'repo:4217:refs/heads/main', credential: { kind: 'bearer', id: 'run-1', scopes: ['releases:write'], via: null } },
    ])
  })

  it.each([
    ['of a repository renamed to the pinned name but with another id', { repository_id: '5000' }, 'token-unmapped'],
    ['of another ref', { ref: 'refs/pull/7/merge' }, 'token-unmapped'],
    ['made for another audience', { aud: 'https://other.example' }, 'token-audience'],
    ['that claims the issuer of people, whose keys did not sign it', { iss: PEOPLE }, 'token-key-unknown'],
    ['that has expired', { exp: 1700000000 - 61 }, 'token-expired'],
  ])('refuses a workload token %s', async (_label, claims, code) => {
    expect(told(await sent(claims))).toEqual([401, code, 'Unauthorized'])
  })
})

describe("Forge's pushers, visitors and settings", () => {
  /**
   * Sends a request to the Forge of the specs: Git over a registry token, a tree page for visitors and two settings routes for a session.
   *
   * @param method - The request method.
   * @param target - The request target.
   * @param headers - The request headers; `session` stands for the cookie of a signed-in owner or member.
   * @returns What the request left behind.
   */
  const sent = async (method: string, target: string, headers: Record<string, string> = {}): Promise<Driven> => {
    const clock = handClock()
    const sessions = createSessions({ keys: ringOf('k1') }, { clock })
    const { session: as, ...rest } = headers
    const issued = await sessions.issue(
      { issuer: PEOPLE, subject: 'u-1', tenant: 'forge', roles: as === 'owner' ? ['owner'] : [] },
      requestContext()
    )
    const tokens = registryToken(
      {
        find: (digest) =>
          digest === createHash('sha256').update(GIT_TOKEN).digest('hex')
            ? { id: 'tok-1', issuer: PEOPLE, subject: 'u-1', scopes: ['read'], expiresAt: null }
            : null,
        resolve: () => ({ tenant: 'forge', roles: [] }),
      },
      { scheme: 'Basic', prefix: 'hfp_' },
      { clock }
    )
    const pushers = optionalIdentity([tokens], { challenge: 'Basic realm="forge"' })
    const visitors = optionalIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
    const signedIn = requireIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
    const settings = chain(signedIn.step, ambientOrigin([ORIGIN]))
    const ownerSettings = chain(settings, requireRole('owner'))
    const transport: Handler<MaybeIdentified> = (request, { principal }) => {
      if (principal === null) return pushers.refuse(principal, { hide: true })
      if (request.method === 'POST' && !(principal.credential.scopes ?? ['write']).includes('write')) {
        return pushers.refuse(principal, { hide: false })
      }
      return sawCaller(principal)
    }
    const tree: Handler<MaybeIdentified> = (_request, { principal }) => {
      if (principal === null) return visitors.refuse(principal, { hide: true })
      return sawCaller(principal)
    }
    const table = router({
      'git.fetch': route('GET', '/acme/site.git/info/refs', guard(pushers.step, transport)),
      'git.push': route('POST', '/acme/site.git/git-receive-pack', guard(pushers.step, transport)),
      'tree.read': route('GET', '/acme/site/tree', guard(visitors.step, tree)),
      'tokens.create': route(
        'POST',
        '/settings/tokens',
        guard(settings, (_request, { principal }) => sawCaller(principal))
      ),
      'settings.update': route(
        'POST',
        '/settings',
        guard(ownerSettings, (_request, { principal }) => sawCaller(principal))
      ),
    })
    const cookie = as === undefined ? {} : { cookie: (issued.cookies[0] as string).split(';', 1)[0] as string }
    return drive([table as AnyStep], requestFor(method, target, { ...cookie, ...rest }))
  }
  const git = { authorization: `Basic ${Buffer.from(`x:${GIT_TOKEN}`).toString('base64')}` }

  it('marks what git fetched with a registry token as private', async () => {
    expect((await sent('GET', '/acme/site.git/info/refs', git)).response.headers['Cache-Control']).toBe('private')
  })

  it('lets git fetch with a registry token, as the person who made it', async () => {
    expect(told(await sent('GET', '/acme/site.git/info/refs', git))).toEqual([
      200,
      null,
      { who: `${PEOPLE} u-1`, by: `token ${PEOPLE} tok-1`, via: null },
    ])
  })

  it('refuses a push with a token narrowed to reading', async () => {
    expect(told(await sent('POST', '/acme/site.git/git-receive-pack', git))).toEqual([403, 'forbidden', 'Forbidden'])
  })

  it('asks git for its token when nobody fetches a hidden repository', async () => {
    const driven = await sent('GET', '/acme/site.git/info/refs')
    expect([...told(driven), driven.response.headers['WWW-Authenticate']]).toEqual([
      401,
      'unauthenticated',
      'Unauthorized',
      'Basic realm="forge"',
    ])
  })

  it('refuses a Basic credential a browser attached by itself, which arrives with an Origin header', async () => {
    expect(told(await sent('POST', '/acme/site.git/git-receive-pack', { ...git, origin: 'https://evil.example' }))).toEqual([
      403,
      'browser-credential',
      'Forbidden',
    ])
  })

  it('hides a private tree from a visitor who is not signed in, with no challenge', async () => {
    const driven = await sent('GET', '/acme/site/tree')
    expect([...told(driven), driven.response.headers['WWW-Authenticate']]).toEqual([404, 'hidden', 'Not Found', undefined])
  })

  it('shows the tree to a signed-in visitor', async () => {
    expect(told(await sent('GET', '/acme/site/tree', { session: 'member' }))).toEqual([
      200,
      null,
      expect.objectContaining({ who: `${PEOPLE} u-1` }),
    ])
  })

  it('lets a signed-in member create a token from the service`s own origin', async () => {
    expect((await sent('POST', '/settings/tokens', { session: 'member', origin: ORIGIN })).response.status).toBe(200)
  })

  it('refuses a token made by a form another site posted with the member`s session', async () => {
    expect(told(await sent('POST', '/settings/tokens', { session: 'member', origin: 'https://evil.example' }))).toEqual([
      403,
      'origin-not-allowed',
      'Forbidden',
    ])
  })

  it('does not take a registry token on a route that reads only a session', async () => {
    expect(told(await sent('POST', '/settings/tokens', { ...git, origin: ORIGIN }))).toEqual([401, 'credential-unclaimed', 'Unauthorized'])
  })

  it('lets the owner update the settings', async () => {
    expect((await sent('POST', '/settings', { session: 'owner', origin: ORIGIN })).response.status).toBe(200)
  })

  it('refuses a member who is not the owner', async () => {
    expect(told(await sent('POST', '/settings', { session: 'member', origin: ORIGIN }))).toEqual([403, 'role-missing', 'Forbidden'])
  })

  it('checks the origin of the owner before the role', async () => {
    expect(told(await sent('POST', '/settings', { session: 'owner' }))).toEqual([403, 'origin-not-allowed', 'Forbidden'])
  })

  it('answers a settings request without a session 401 with no challenge', async () => {
    const driven = await sent('POST', '/settings', { origin: ORIGIN })
    expect([...told(driven), driven.response.headers['WWW-Authenticate']]).toEqual([401, 'unauthenticated', 'Unauthorized', undefined])
  })
})

describe('an optional step in front of a router', () => {
  /**
   * Sends a request to a router behind one optional identity step.
   *
   * @param target - The request target.
   * @param key - The service key the request carries, when it carries one.
   * @returns What the request left behind.
   */
  const sent = (target: string, key?: string): Promise<Driven> => {
    const everyone = optionalIdentity([keysOf()], { challenge: null })
    const open: Handler<MaybeIdentified> = (_request, { principal }) =>
      jsonResponse(200, { caller: principal === null ? null : principal.subject })
    const closed: Handler<MaybeIdentified> = (_request, { principal }) => {
      if (principal === null) return everyone.refuse(principal, { hide: false })
      if (!principal.roles.includes('publisher')) return everyone.refuse(principal, { hide: false })
      return jsonResponse(200, { caller: principal.subject })
    }
    const miswired = chain(everyone.step, requireRole('publisher'))
    const pipeline =
      target === '/miswired'
        ? miswired
        : chain(everyone.step, router<MaybeIdentified>({ open: route('GET', '/open', open), closed: route('GET', '/closed', closed) }))
    return drive([pipeline as AnyStep], requestFor('GET', target, key === undefined ? {} : { 'x-api-key': key }))
  }

  it('runs a public route for nobody', async () => {
    expect(told(await sent('/open'))).toEqual([200, null, { caller: null }])
  })

  it('runs a public route for a caller', async () => {
    expect(told(await sent('/open', CI_KEY))).toEqual([200, null, { caller: 'ci' }])
  })

  it('says nothing about caching on the answer of a public route to nobody', async () => {
    expect((await sent('/open')).response.headers).toEqual({ 'Content-Type': 'application/json; charset=utf-8' })
  })

  it('marks the answer of a public route to a caller as private', async () => {
    expect((await sent('/open', CI_KEY)).response.headers['Cache-Control']).toBe('private')
  })

  it('refuses nobody on a route that needs a caller and says so in return position', async () => {
    expect(told(await sent('/closed'))).toEqual([401, 'unauthenticated', 'Unauthorized'])
  })

  it('refuses a caller without the role on that route', async () => {
    expect(told(await sent('/closed', READER_KEY))).toEqual([403, 'forbidden', 'Forbidden'])
  })

  it('lets a caller with the role through on that route', async () => {
    expect(told(await sent('/closed', CI_KEY))).toEqual([200, null, { caller: 'ci' }])
  })

  it('answers 500 to a request without a credential when a role check is wired behind the optional step', async () => {
    expect(told(await sent('/miswired'))).toEqual([500, 'identity-step-missing', 'Internal Server Error'])
  })

  it('passes a caller with the role through that wiring, which is why it is found only when a stranger arrives', async () => {
    expect((await sent('/miswired', CI_KEY)).response.status).toBe(200)
  })
})

describe('a gateway that signs and a private service that reads', () => {
  /**
   * Sends a person's request to a gateway, which forwards the caller to a private service, and gives back what the private service answered.
   *
   * @param method - The method of the forwarded request.
   * @param target - The target the gateway signs for.
   * @param arrives - The target the forwarded request arrives at.
   * @returns What the private service's request left behind.
   */
  const forwarded = async (method = 'GET', target = '/reports?year=2026', arrives = target): Promise<Driven> => {
    const clock = handClock()
    const store = memoryStore(clock)
    const ring = ringOf('g1')
    const forwarder = createPrincipalForwarder({ keys: ring, audience: 'reports' }, { clock })
    const edge = requireIdentity([bearerToken(verifierOf(clock))], { challenge: 'Bearer' })
    const signs: Handler<Identified> = async (_request, { principal }) =>
      jsonResponse(200, { header: await forwarder.sign(principal, { method, target }) })
    const atEdge = await drive(
      [],
      requestFor(method, target, { authorization: personToken(clock, { jti: 'tok-9' }) }),
      guard(edge.step, signs) as never
    )
    const inside = requireIdentity([forwardedPrincipal({ keys: ring, audience: 'reports', store }, { clock })], { challenge: null })
    const reads: Handler<Identified> = (_request, { principal }) => sawCaller(principal)
    const headers = {
      [FORWARDED_PRINCIPAL_HEADER.toLowerCase()]: (JSON.parse(wire(atEdge.response)['body'] as string) as { header: string }).header,
    }
    return drive([], requestFor(method, arrives, headers), guard(inside.step, reads) as never)
  }

  it('hands the private service the caller the gateway verified, with the same credential and the gateway`s key id', async () => {
    expect(told(await forwarded())).toEqual([200, null, { who: `${PEOPLE} u-1`, by: `bearer ${PEOPLE} tok-9`, via: 'g1' }])
  })

  it('logs the forwarded caller under the authenticator`s name', async () => {
    expect((await forwarded()).context.annotations).toEqual([['auth', 'forwarded']])
  })

  it('marks the answer of the private service to the forwarded caller as private', async () => {
    expect((await forwarded()).response.headers['Cache-Control']).toBe('private')
  })

  it.each([
    ['another path', 'GET', '/reports?year=2026', '/admin?year=2026'],
    ['another query', 'GET', '/reports?year=2026', '/reports?year=2025'],
  ])('refuses a value signed for %s', async (_label, method, target, arrives) => {
    expect(told(await forwarded(method, target, arrives))).toEqual([401, 'forwarded-target', 'Unauthorized'])
  })
})

/**
 * Builds the three members a method of the tier needs of a context, for a call outside a request.
 *
 * @returns A context that annotates and reports nowhere.
 */
function requestContext(): { signal: AbortSignal; annotate: () => void; report: () => void } {
  return { signal: new AbortController().signal, annotate: () => undefined, report: () => undefined }
}
