import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { ScriptedFetch, ScriptStep } from './__test-utils__/scripted-fetch'
import type { Discovery } from './discovery'
import type { RemoteDocumentOptions } from './types'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ecPair } from './__test-utils__/keys'
import { ENTRA_COMMON_DISCOVERY, ENTRA_TENANT_DISCOVERY } from './__test-utils__/recorded/entra'
import { GITHUB_ACTIONS_DISCOVERY } from './__test-utils__/recorded/github-actions'
import { GITLAB_DISCOVERY } from './__test-utils__/recorded/gitlab'
import { GOOGLE_DISCOVERY } from './__test-utils__/recorded/google'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch, textAnswer } from './__test-utils__/scripted-fetch'
import { discoveryDocument, keySet } from './__test-utils__/tokens'
import { acceptMetadata, createDiscovery, discoveryUrl } from './discovery'
import { resolveDocumentOptions } from './remote-document'

/** A discovery under test with everything a spec drives it by. */
interface Bench {
  /** The discovery of the provider at {@link ISSUER}. */
  readonly discovery: Discovery
  /** The clock the caches count on. */
  readonly clock: HandClock
  /** The scripted provider. */
  readonly provider: ScriptedFetch
}

const ISSUER = 'https://idp.example'
const LOOPBACK = 'http://127.0.0.1:9000'
const DOCUMENT_URL = 'https://idp.example/.well-known/openid-configuration'
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const ENDPOINTS = ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const
const ENTRA_TENANT = 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0'

/**
 * Builds the least document a provider at {@link ISSUER} may publish.
 *
 * @param overrides - Members that replace or join the required ones; a member overridden with `undefined` reads as left out.
 * @returns The body.
 */
const least = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  issuer: ISSUER,
  authorization_endpoint: 'https://idp.example/authorize',
  token_endpoint: 'https://idp.example/token',
  jwks_uri: 'https://idp.example/jwks',
  ...overrides,
})

/**
 * Judges a document against the provider at {@link ISSUER} and both algorithms.
 *
 * @param overrides - Members that replace or join the required ones.
 * @returns The metadata, or `null`.
 */
const judged = (overrides: Record<string, unknown> = {}): unknown => acceptMetadata(least(overrides), ISSUER, ['RS256', 'ES256'])

/**
 * Builds a discovery over a scripted provider on a hand clock.
 *
 * @param steps - The provider's script.
 * @param options - Numbers that replace the defaults of the caches.
 * @param issuer - The configured issuer.
 * @returns The discovery, the clock and the provider.
 */
const bench = (steps: readonly ScriptStep[], options?: RemoteDocumentOptions, issuer = ISSUER): Bench => {
  const clock = handClock()
  const provider = scriptedFetch(steps)
  const discovery = createDiscovery({
    issuer,
    algorithms: ['RS256', 'ES256'],
    options: resolveDocumentOptions(options),
    http: provider.http,
    clock,
  })
  return { discovery, clock, provider }
}

/**
 * Settles a read into what a spec asserts on.
 *
 * @param pending - The read.
 * @returns What it resolved with, or the status and code it rejected with.
 */
const outcome = (pending: Promise<unknown>): Promise<unknown> =>
  pending.then(
    (value) => value,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('discoveryUrl', () => {
  it.each([
    ['without a trailing slash', 'https://accounts.google.com', 'https://accounts.google.com/.well-known/openid-configuration'],
    ['with a trailing slash', 'https://tenant.example/', 'https://tenant.example/.well-known/openid-configuration'],
    ['with a path', 'https://login.example/tenant-a/v2.0', 'https://login.example/tenant-a/v2.0/.well-known/openid-configuration'],
    ['with a path and a slash', 'https://login.example/tenant-a/', 'https://login.example/tenant-a/.well-known/openid-configuration'],
  ])('names the document of an issuer %s', (_label, issuer, expected) => {
    expect(discoveryUrl(issuer)).toBe(expected)
  })
})

describe('acceptMetadata', () => {
  it('accepts a document with only the required members', () => {
    expect(judged()).toEqual({
      authorizationEndpoint: 'https://idp.example/authorize',
      tokenEndpoint: 'https://idp.example/token',
      jwksUri: 'https://idp.example/jwks',
      secretInBody: false,
      sendsIssuer: false,
    })
  })

  it('freezes the metadata', () => {
    expect(Object.isFrozen(judged())).toBe(true)
  })

  it('ignores members it does not read', () => {
    expect(judged({ userinfo_endpoint: 'http://elsewhere.example/me', claims_supported: 7 })).not.toBeNull()
  })

  it.each([
    ['another issuer', 'https://other.example'],
    ['the issuer with a trailing slash', 'https://idp.example/'],
    ['the issuer in another case', 'https://IDP.example'],
    ['a placeholder issuer', 'https://idp.example/{tenantid}'],
    ['no issuer', undefined],
    ['an issuer that is no text', 7],
  ])('refuses a document that names %s', (_label, issuer) => {
    expect(judged({ issuer })).toBeNull()
  })

  describe.each(ENDPOINTS)('the member %s', (member) => {
    it.each([
      ['left out', undefined],
      ['that is no text', 7],
      ['that does not parse', 'not a url'],
      ['of plain http on a public host', 'http://idp.example/endpoint'],
      ['of another scheme', 'ftp://idp.example/endpoint'],
      ['with credentials', 'https://user:pass@idp.example/endpoint'],
      ['with a fragment', 'https://idp.example/endpoint#part'],
    ])('is refused when %s', (_label, value) => {
      expect(judged({ [member]: value })).toBeNull()
    })

    it('is refused on a loopback host over plain http when the issuer is public (a document must not point the client at its own machine)', () => {
      expect(judged({ [member]: 'http://127.0.0.1:9100/metrics' })).toBeNull()
    })

    it('is refused on localhost over plain http when the issuer is public', () => {
      expect(judged({ [member]: 'http://localhost:2375/containers/create' })).toBeNull()
    })

    it('is accepted on a loopback host over plain http when the issuer is itself plain http on a loopback host', () => {
      expect(
        acceptMetadata({ ...discoveryDocument(LOOPBACK), [member]: 'http://localhost:9001/endpoint' }, LOOPBACK, ['RS256'])
      ).not.toBeNull()
    })

    it('is refused over plain http on a public host even when the issuer is on a loopback host', () => {
      expect(acceptMetadata({ ...discoveryDocument(LOOPBACK), [member]: 'http://idp.example/endpoint' }, LOOPBACK, ['RS256'])).toBeNull()
    })

    it('is accepted over https when the issuer is on a loopback host', () => {
      expect(
        acceptMetadata({ ...discoveryDocument(LOOPBACK), [member]: 'https://idp.example/endpoint' }, LOOPBACK, ['RS256'])
      ).not.toBeNull()
    })
  })

  it('accepts a loopback issuer whose document names loopback endpoints over plain http', () => {
    expect(acceptMetadata(discoveryDocument(LOOPBACK), LOOPBACK, ['RS256', 'ES256'])).toEqual({
      authorizationEndpoint: 'http://127.0.0.1:9000/authorize',
      tokenEndpoint: 'http://127.0.0.1:9000/token',
      jwksUri: 'http://127.0.0.1:9000/jwks',
      secretInBody: false,
      sendsIssuer: true,
    })
  })

  it('keeps an endpoint in the spelling of the URL parser, a query included', () => {
    expect(judged({ authorization_endpoint: ' https://IDP.example/authorize?tenant=a ' })).toEqual(
      expect.objectContaining({ authorizationEndpoint: 'https://idp.example/authorize?tenant=a' })
    )
  })

  it.each([
    ['response types without code', { response_types_supported: ['id_token', 'token'] }],
    ['response types that are no list', { response_types_supported: 'code' }],
    ['challenge methods without S256', { code_challenge_methods_supported: ['plain'] }],
    ['challenge methods that are no list', { code_challenge_methods_supported: 'S256' }],
    ['signing algorithms none of which is accepted', { id_token_signing_alg_values_supported: ['HS256', 'PS256'] }],
    ['signing algorithms that are no list', { id_token_signing_alg_values_supported: 'RS256' }],
    ['client authentication methods that are no list', { token_endpoint_auth_methods_supported: 'client_secret_basic' }],
    ['a client authentication method that is no text', { token_endpoint_auth_methods_supported: ['client_secret_basic', 7] }],
    ['an issuer parameter flag that is no boolean', { authorization_response_iss_parameter_supported: 'true' }],
  ])('refuses a document with %s', (_label, members) => {
    expect(judged(members)).toBeNull()
  })

  it('refuses a document whose signing algorithms hold only the one the relying party does not accept', () => {
    expect(acceptMetadata(least({ id_token_signing_alg_values_supported: ['RS256'] }), ISSUER, ['ES256'])).toBeNull()
  })

  it('accepts a document whose optional members allow the code flow with S256 under an accepted algorithm', () => {
    expect(
      judged({
        response_types_supported: ['code', 'id_token'],
        code_challenge_methods_supported: ['plain', 'S256'],
        id_token_signing_alg_values_supported: ['PS256', 'ES256'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        authorization_response_iss_parameter_supported: false,
      })
    ).toEqual(expect.objectContaining({ secretInBody: false, sendsIssuer: false }))
  })

  it.each([
    ['only client_secret_post', ['client_secret_post'], true],
    ['client_secret_post beside private_key_jwt', ['private_key_jwt', 'client_secret_post'], true],
    ['both secret methods', ['client_secret_post', 'client_secret_basic'], false],
    ['only client_secret_basic', ['client_secret_basic'], false],
    ['neither secret method', ['private_key_jwt'], false],
    ['no method at all', [], false],
  ])('reads a provider that lists %s', (_label, methods, secretInBody) => {
    expect(judged({ token_endpoint_auth_methods_supported: methods })).toEqual(expect.objectContaining({ secretInBody }))
  })

  it('reads a provider that says it sends the issuer with its answer', () => {
    expect(judged({ authorization_response_iss_parameter_supported: true })).toEqual(expect.objectContaining({ sendsIssuer: true }))
  })
})

describe('acceptMetadata, on the recorded documents of real providers', () => {
  it("accepts Google's document as it is", () => {
    expect(acceptMetadata(JSON.parse(GOOGLE_DISCOVERY), 'https://accounts.google.com', ['RS256', 'ES256'])).toEqual({
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
      secretInBody: false,
      sendsIssuer: true,
    })
  })

  it('accepts the document of one Entra tenant as it is, which lists no challenge method and no issuer parameter', () => {
    expect(acceptMetadata(JSON.parse(ENTRA_TENANT_DISCOVERY), ENTRA_TENANT, ['RS256', 'ES256'])).toEqual(
      expect.objectContaining({ jwksUri: `${ENTRA_TENANT.slice(0, -5)}/discovery/v2.0/keys`, secretInBody: false, sendsIssuer: false })
    )
  })

  it("accepts GitLab's document as it is", () => {
    expect(acceptMetadata(JSON.parse(GITLAB_DISCOVERY), 'https://gitlab.com', ['RS256', 'ES256'])).toEqual(
      expect.objectContaining({
        authorizationEndpoint: 'https://gitlab.com/oauth/authorize',
        jwksUri: 'https://gitlab.com/oauth/discovery/keys',
      })
    )
  })

  it("refuses the document of Entra's shared endpoint, whose issuer is a placeholder and not the configured one", () => {
    expect(
      acceptMetadata(JSON.parse(ENTRA_COMMON_DISCOVERY), 'https://login.microsoftonline.com/common/v2.0', ['RS256', 'ES256'])
    ).toBeNull()
  })

  it("refuses Entra's shared document even for a relying party configured with the placeholder itself, which no id token could carry", () => {
    expect(
      acceptMetadata(JSON.parse(ENTRA_COMMON_DISCOVERY), 'https://login.microsoftonline.com/%7Btenantid%7D/v2.0', ['RS256', 'ES256'])
    ).toBeNull()
  })

  it('refuses the document of GitHub Actions as a provider to sign in with, since it names no authorization or token endpoint', () => {
    expect(acceptMetadata(JSON.parse(GITHUB_ACTIONS_DISCOVERY), 'https://token.actions.githubusercontent.com', ['RS256'])).toBeNull()
  })
})

describe('createDiscovery', () => {
  it('fetches nothing when it is built', () => {
    expect(bench([]).provider.calls).toEqual([])
  })

  it('freezes the discovery', () => {
    expect(Object.isFrozen(bench([]).discovery)).toBe(true)
  })

  it('fetches the document on first use, with GET, asking for JSON, tied to no request', async () => {
    const { discovery, provider } = bench([jsonAnswer(200, least())])
    await discovery.metadata(recordingContext())
    expect(provider.calls).toEqual([
      {
        url: DOCUMENT_URL,
        method: 'GET',
        headers: { Accept: 'application/json' },
        body: null,
        maxBytes: 262144,
        timeoutMs: 5000,
        signal: null,
      },
    ])
  })

  it('resolves with the metadata of the document', async () => {
    const { discovery } = bench([jsonAnswer(200, least())])
    expect(await discovery.metadata(recordingContext())).toEqual(expect.objectContaining({ tokenEndpoint: 'https://idp.example/token' }))
  })

  it('answers a second use from memory', async () => {
    const { discovery, provider } = bench([jsonAnswer(200, least())])
    await discovery.metadata(recordingContext())
    await discovery.metadata(recordingContext())
    expect(provider.calls).toHaveLength(1)
  })

  it('takes the cache numbers it was given', async () => {
    const { discovery, provider } = bench([jsonAnswer(200, least())], { timeoutMs: 700, maxBytes: 4096 })
    await discovery.metadata(recordingContext())
    expect(provider.calls[0]).toEqual(expect.objectContaining({ timeoutMs: 700, maxBytes: 4096 }))
  })

  it.each([
    ['cannot be reached', new Error('down')],
    ['answers another status', jsonAnswer(404, least())],
    ['answers something that is no JSON object', textAnswer(200, '<html>')],
    ['names another issuer', jsonAnswer(200, least({ issuer: 'https://other.example' }))],
  ])('rejects 503 when the provider %s', async (_label, step) => {
    const { discovery } = bench([step])
    expect(await outcome(discovery.metadata(recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('reports a refused document once as discovery-failed', async () => {
    const { discovery } = bench([jsonAnswer(200, least({ issuer: 'https://other.example' }))])
    const context = recordingContext()
    await outcome(discovery.metadata(context))
    expect(context.reports.map(([code]) => code)).toEqual(['discovery-failed'])
  })

  it('does not fetch again inside the cooldown after a failure', async () => {
    const { discovery, provider, clock } = bench([new Error('down'), jsonAnswer(200, least())])
    await outcome(discovery.metadata(recordingContext()))
    clock.shift(29999)
    expect([await outcome(discovery.metadata(recordingContext())), provider.calls.length]).toEqual([UNAVAILABLE, 1])
  })

  it('fetches again once the cooldown has passed', async () => {
    const { discovery, clock } = bench([new Error('down'), jsonAnswer(200, least())])
    await outcome(discovery.metadata(recordingContext()))
    clock.shift(30000)
    expect(await outcome(discovery.metadata(recordingContext()))).toEqual(expect.objectContaining({ jwksUri: 'https://idp.example/jwks' }))
  })

  it.each([['token_endpoint'], ['jwks_uri'], ['authorization_endpoint']])(
    'makes no request to a loopback %s that the document of a public issuer names',
    async (member) => {
      const { discovery, provider } = bench([jsonAnswer(200, least({ [member]: 'http://127.0.0.1:9100/metrics' }))])
      const context = recordingContext()
      const results = [await outcome(discovery.metadata(context)), await outcome(discovery.keys(context))]
      expect({ results, asked: provider.calls.map((call) => call.url) }).toEqual({
        results: [UNAVAILABLE, UNAVAILABLE],
        asked: [DOCUMENT_URL],
      })
    }
  )

  it('fetches the key set from the address the document names', async () => {
    const pair = ecPair('discovery-a')
    const { discovery, provider } = bench([jsonAnswer(200, least()), jsonAnswer(200, keySet([{ kid: 'a1', pair }]))])
    const context = recordingContext()
    const key = await (await discovery.keys(context)).find('ES256', 'a1', context)
    expect({ found: key !== null, asked: provider.calls.map((call) => call.url) }).toEqual({
      found: true,
      asked: [DOCUMENT_URL, 'https://idp.example/jwks'],
    })
  })

  it('keeps one key source while the document names the same address', async () => {
    const { discovery } = bench([jsonAnswer(200, least())])
    const context = recordingContext()
    expect(await discovery.keys(context)).toBe(await discovery.keys(context))
  })

  it('rejects 503 for the keys when there is no document', async () => {
    const { discovery } = bench([new Error('down')])
    expect(await outcome(discovery.keys(recordingContext()))).toEqual(UNAVAILABLE)
  })

  it('follows a later document to another key set address', async () => {
    const older = ecPair('discovery-old')
    const newer = ecPair('discovery-new')
    const { discovery, provider, clock } = bench([
      jsonAnswer(200, least()),
      jsonAnswer(200, keySet([{ kid: 'k', pair: older }])),
      jsonAnswer(200, least({ jwks_uri: 'https://keys.idp.example/v2' })),
      jsonAnswer(200, keySet([{ kid: 'k2', pair: newer }])),
    ])
    const context = recordingContext()
    await (await discovery.keys(context)).find('ES256', 'k', context)
    clock.shift(600000)
    // note: the stale document is used at once and its refresh runs beside this request
    await discovery.metadata(context)
    await flushPromises()
    const found = await (await discovery.keys(context)).find('ES256', 'k2', context)
    expect({ found: found !== null, asked: provider.calls.map((call) => call.url) }).toEqual({
      found: true,
      asked: [DOCUMENT_URL, 'https://idp.example/jwks', DOCUMENT_URL, 'https://keys.idp.example/v2'],
    })
  })
})
