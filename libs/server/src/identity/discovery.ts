import type { ServiceClock } from '../service/clock'
import type { KeySource } from './jwks'
import type { ResolvedDocumentOptions } from './remote-document'
import type { HttpFetch, IdentityContext, TokenAlgorithm } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseProviderUrl } from './issuer'
import { keySource } from './jwks'
import { remoteDocument } from './remote-document'

/** What a relying party keeps of a provider's discovery document. Every address is the URL parser's own spelling of what the document gave. */
export interface ProviderMetadata {
  /** Where a browser is sent to sign in. */
  readonly authorizationEndpoint: string
  /** Where an authorization code is exchanged. */
  readonly tokenEndpoint: string
  /** Where the provider's key set is fetched. */
  readonly jwksUri: string
  /** `true` when the provider lists `client_secret_post` and not `client_secret_basic`: the one case in which a client's secret goes in the body of the token request. */
  readonly secretInBody: boolean
  /** `true` when the provider says it sends `iss` with its answer, so an answer without it is refused. */
  readonly sendsIssuer: boolean
}

/** What the discovery of one provider is built from. */
export interface DiscoverySource {
  /** The configured issuer, exactly as its tokens spell it. */
  readonly issuer: string
  /** The algorithms the relying party accepts an id token under. */
  readonly algorithms: readonly TokenAlgorithm[]
  /** The five numbers of the cache, for the document and for the key set alike. */
  readonly options: ResolvedDocumentOptions
  /** How both documents are fetched. */
  readonly http: HttpFetch
  /** The clock ages and cooldowns are counted on. */
  readonly clock: ServiceClock
}

/** The two documents of one provider, each fetched on first use and cached. */
export interface Discovery {
  /** The provider's metadata. Rejects with 503 `identity-unavailable` when there is no usable document. */
  metadata(context: IdentityContext): Promise<ProviderMetadata>
  /** The keys under the address the current document names. Rejects with 503 `identity-unavailable` when there is no usable document. */
  keys(context: IdentityContext): Promise<KeySource>
}

/** A key source and the address it was built on. */
interface HeldKeys {
  /** The address of the key set. */
  readonly url: string
  /** The keys fetched from it. */
  readonly source: KeySource
}

// note: Where a provider publishes its metadata, after its issuer.
const WELL_KNOWN = '/.well-known/openid-configuration'

/**
 * Names the address a provider's discovery document is fetched from: the issuer with one trailing slash removed, followed by the well-known path.
 *
 * @param issuer - The configured issuer.
 * @returns The address of the document.
 *
 * @example Finding the document of an issuer with a path
 * ```typescript
 * discoveryUrl('https://accounts.google.com') // 'https://accounts.google.com/.well-known/openid-configuration'
 * discoveryUrl('https://login.example/tenant-a/') // 'https://login.example/tenant-a/.well-known/openid-configuration'
 * ```
 */
export function discoveryUrl(issuer: string): string {
  return `${issuer.endsWith('/') ? issuer.slice(0, -1) : issuer}${WELL_KNOWN}`
}

/**
 * Reads one endpoint a discovery document names.
 *
 * @param value - The document's member as parsed.
 * @param plainAllowed - Whether the configured issuer is itself plain http on a loopback host.
 * @returns The address in the parser's spelling, or `null` for a value that is no `https` URL without credentials or fragment, nor, where allowed, an `http` URL on a loopback host.
 */
function endpointOf(value: unknown, plainAllowed: boolean): string | null {
  const url = parseProviderUrl(value)
  return url !== null && (url.protocol === 'https:' || plainAllowed) ? url.href : null
}

/**
 * Tells whether an optional list of a discovery document allows what the relying party will do.
 *
 * @param value - The document's member as parsed, `undefined` when it has none.
 * @param wanted - The entries of which the list must hold at least one.
 * @returns `true` for a member that is left out and for an array that holds one of the entries.
 */
function allows(value: unknown, wanted: readonly string[]): boolean {
  return value === undefined || (isArray(value) && wanted.some((entry) => value.includes(entry)))
}

/**
 * Accepts or refuses the body of a discovery document. Its `issuer` must equal the configured one exactly: a document that names another issuer, a placeholder included, describes another provider.
 * Its three endpoints must be `https` URLs without credentials or fragment. One may be plain `http` on a loopback host only when the configured issuer is itself plain `http` on a loopback host:
 * without that, a document served by a public issuer could send the key set fetch, and the token request with the client's secret, to an address on the service's own machine.
 * What the document lists of response types, challenge methods and signing algorithms must allow the code flow with S256 under an algorithm the relying party accepts, when it lists them at all.
 * Members the relying party does not read are ignored.
 *
 * @param body - The parsed body of the provider's answer.
 * @param issuer - The configured issuer.
 * @param algorithms - The algorithms the relying party accepts an id token under.
 * @returns The metadata, frozen, or `null` for a document that is refused.
 *
 * @example Refusing a public issuer whose document points at this machine
 * ```typescript
 * const endpoints = { authorization_endpoint: 'https://idp.example/authorize', token_endpoint: 'https://idp.example/token' }
 * acceptMetadata({ issuer: 'https://idp.example', ...endpoints, jwks_uri: 'https://idp.example/jwks' }, 'https://idp.example', ['RS256'])
 * // { authorizationEndpoint: 'https://idp.example/authorize', tokenEndpoint: 'https://idp.example/token', jwksUri: 'https://idp.example/jwks', secretInBody: false, sendsIssuer: false }
 * acceptMetadata({ issuer: 'https://idp.example', ...endpoints, jwks_uri: 'http://127.0.0.1:9100/metrics' }, 'https://idp.example', ['RS256']) // null
 * ```
 */
export function acceptMetadata(
  body: Readonly<Record<string, unknown>>,
  issuer: string,
  algorithms: readonly TokenAlgorithm[]
): ProviderMetadata | null {
  const plainAllowed = issuer.startsWith('http:')
  const authorizationEndpoint = endpointOf(body['authorization_endpoint'], plainAllowed)
  const tokenEndpoint = endpointOf(body['token_endpoint'], plainAllowed)
  const jwksUri = endpointOf(body['jwks_uri'], plainAllowed)
  const methods = body['token_endpoint_auth_methods_supported']
  const sendsIssuer = body['authorization_response_iss_parameter_supported']
  const sound =
    body['issuer'] === issuer &&
    authorizationEndpoint !== null &&
    tokenEndpoint !== null &&
    jwksUri !== null &&
    allows(body['response_types_supported'], ['code']) &&
    allows(body['code_challenge_methods_supported'], ['S256']) &&
    allows(body['id_token_signing_alg_values_supported'], algorithms) &&
    (methods === undefined || (isArray(methods) && methods.every((method) => typeof method === 'string'))) &&
    (sendsIssuer === undefined || typeof sendsIssuer === 'boolean')
  return sound
    ? freeze({
        authorizationEndpoint,
        tokenEndpoint,
        jwksUri,
        secretInBody: isArray(methods) && methods.includes('client_secret_post') && !methods.includes('client_secret_basic'),
        sendsIssuer: sendsIssuer === true,
      })
    : null
}

/**
 * Builds the discovery of one provider. Nothing is fetched until the first use; the document is then cached, refreshed beside the requests it serves,
 * and fetched at most once per cooldown while the provider cannot be reached. A document that is refused is a failed fetch, reported as `discovery-failed`.
 * The provider's key set is a cache of its own on the address the document names, and is replaced when a later document names another address.
 *
 * @param source - The issuer, the accepted algorithms, the numbers of the cache, the HTTP function and the clock.
 * @returns The frozen discovery.
 *
 * @example Reading where a provider wants a browser sent
 * ```typescript
 * const discovery = createDiscovery({ issuer: 'https://idp.example', algorithms: ['RS256', 'ES256'], options: resolveDocumentOptions(undefined), http, clock })
 * const { authorizationEndpoint } = await discovery.metadata(context) // fetches https://idp.example/.well-known/openid-configuration once
 * const key = await (await discovery.keys(context)).find('RS256', 'r1', context)
 * ```
 */
export function createDiscovery(source: DiscoverySource): Discovery {
  const { issuer, algorithms, options, http, clock } = source
  const document = remoteDocument<ProviderMetadata>({
    url: discoveryUrl(issuer),
    failureCode: 'discovery-failed',
    accept: (body) => acceptMetadata(body, issuer, algorithms),
    options,
    http,
    clock,
  })
  let held: HeldKeys | null = null
  return freeze({
    metadata: (context: IdentityContext) => document.get(context),
    keys: async (context: IdentityContext): Promise<KeySource> => {
      const { jwksUri } = await document.get(context)
      if (held === null || held.url !== jwksUri) {
        held = { url: jwksUri, source: keySource({ url: jwksUri, options, http, clock }) }
      }
      return held.source
    },
  })
}
