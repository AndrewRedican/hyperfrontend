import type { Secret } from '../environment/readers'
import type { ServiceClock } from '../service/clock'
import type { ServiceRequest } from '../service/contract'
import type { CookieShape } from './cookies'
import type { SealedFlow, Sealer } from './sealed'
import type {
  BeginOptions,
  BegunSignIn,
  CompletedSignIn,
  IdentityContext,
  IdentityDeps,
  IdentityProvider,
  IdentityStore,
  KeyRing,
  RemoteDocumentOptions,
  TokenAlgorithm,
} from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { setHeader } from '../service/headers'
import { httpError, isHttpError } from '../service/http-error'
import { checkOptions, integerProblems } from '../service/option-checks'
import { clearCookie, cookieName, writeCookie } from './cookies'
import { randomBytes } from './crypto'
import { createDiscovery } from './discovery'
import { authorizationCode, authorizationUrl, newFlow, openFlowCookie, returnPath, stateRefusal } from './flow'
import { createHttpFetch } from './http-fetch'
import { readIdToken } from './id-token'
import { isIssuer, parseProviderUrl } from './issuer'
import { keyRingProblems } from './key-ring'
import { clockProblems, isDistinctListOf, isName } from './options'
import { isToken } from './principal'
import { documentOptionProblems, resolveDocumentOptions } from './remote-document'
import { sealFlow } from './sealed'
import { exchangeCode, providerErrorNote } from './token-exchange'

/** What an OIDC relying party is built from. */
export interface IdentityProviderOptions {
  /**
   * The provider's issuer, exactly as its tokens spell it: an `https` URL, or `http` on a loopback host. Read from the environment with `asIssuer()`.
   * One tenant of Microsoft Entra works with that tenant's issuer. Entra's shared endpoints, the ones named `common` and `organizations`, are refused:
   * their metadata names an issuer with a placeholder in it, which is no issuer a token carries, so an application that signs in people of any tenant is not served.
   */
  readonly issuer: string
  /** The client id the relying party is registered under: 1 to 255 visible ASCII characters. */
  readonly clientId: string
  /** The client's secret, 1 to 1024 characters. Left out, the client is public and proves itself by PKCE alone. */
  readonly clientSecret?: Secret
  /** The public URL of the callback route: an `https` URL, or `http` on a loopback host, without query. Fixed here; never read from a request. */
  readonly redirectUri: string
  /** 1 to 16 scopes, `openid` among them; `['openid']` when omitted. */
  readonly scopes?: readonly string[]
  /** The keys the flow cookie is sealed under. A ring built by hand is held to what `asKeyRing()` reads: under every id a secret of its own of 32 to 64 bytes. */
  readonly keys: KeyRing
  /** The algorithms an id token may be signed with, each listed once; both when omitted. */
  readonly algorithms?: readonly TokenAlgorithm[]
  /** The flow cookie's name without its prefix: `[a-z][a-z0-9-]{0,31}`, `sign-in` when omitted. */
  readonly cookieName?: string
  /** How long a sign-in may take, 600000 when omitted. */
  readonly flowLifetimeMs?: number
  /** Tolerance on the id token's times, 60000 when omitted. */
  readonly clockSkewMs?: number
  /** The time allowed to the token request, 10000 when omitted. */
  readonly exchangeTimeoutMs?: number
  /**
   * `true` drops `Secure` and the `__Host-` prefix of the flow cookie, for plain http on a loopback host in development.
   * It is refused unless `redirectUri` is `http` on a loopback host, so a switch left on by mistake cannot reach a deployment. `false` when omitted.
   */
  readonly insecure?: boolean
  /** How the discovery document and the key set are cached. */
  readonly documents?: RemoteDocumentOptions
  /** Makes a flow single use on the server. */
  readonly store?: IdentityStore
  /** The prefix of every key written to the store: `[a-z][a-z0-9-]{0,31}`, `identity` when omitted. */
  readonly storePrefix?: string
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze([
  'issuer',
  'clientId',
  'clientSecret',
  'redirectUri',
  'scopes',
  'keys',
  'algorithms',
  'cookieName',
  'flowLifetimeMs',
  'clockSkewMs',
  'exchangeTimeoutMs',
  'insecure',
  'documents',
  'store',
  'storePrefix',
])

// note: The two algorithms the tier verifies, which is what a relying party accepts when it lists none.
const ALGORITHMS: readonly TokenAlgorithm[] = /*#__PURE__*/ freeze(['RS256', 'ES256'])

// note: The defaults of the three numbers, in milliseconds: ten minutes for a sign-in, a minute of clock tolerance, ten seconds for the token request.
const DEFAULT_FLOW_LIFETIME = 600000
const DEFAULT_CLOCK_SKEW = 60000
const DEFAULT_EXCHANGE_TIMEOUT = 10000

// note: The bounds of the texts.
const LONGEST_CLIENT_ID = 255
const LONGEST_SECRET = 1024
const MOST_SCOPES = 16
const LONGEST_SCOPE = 128

// why: A spent flow is remembered a minute past its own expiry, so a replica whose clock runs behind still finds the entry.
const SPENT_MARGIN = 60000

// note: The three functions a store must have, in the order their problems are listed.
const STORE_FUNCTIONS: readonly string[] = /*#__PURE__*/ freeze(['get', 'set', 'compareAndSet'])

const NAME_RULE = 'must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.'

/**
 * Reveals a client's secret.
 *
 * @param secret - What the option was given as.
 * @returns The text, or `null` for a value that reveals nothing, or reveals something other than 1 to 1024 characters.
 */
function secretOf(secret: unknown): string | null {
  try {
    const text: unknown = (secret as Secret).reveal()
    return typeof text === 'string' && text !== '' && text.length <= LONGEST_SECRET ? text : null
  } catch {
    // why: a value that is no secret reveals nothing, and its error is not the caller's to read
    return null
  }
}

/**
 * Lists what is wrong with the texts and lists of a relying party's options.
 *
 * @param given - The options as given, already known to be an object.
 * @returns One line per problem: the issuer, the client id, the secret, the redirect address, the scopes, the ring, the algorithms, the cookie's name.
 */
function clientProblems(given: Readonly<Record<string, unknown>>): string[] {
  const { issuer, clientId, clientSecret, redirectUri, scopes, keys, algorithms } = given
  // how: spreading turns a hole into `undefined`, which is no scope, where a plain walk would skip it
  const asked: readonly unknown[] = isArray(scopes) ? [...scopes] : []
  const scoped =
    asked.length >= 1 && asked.length <= MOST_SCOPES && asked.every((scope) => isToken(scope, LONGEST_SCOPE)) && asked.includes('openid')
  return [
    ...(isIssuer(issuer)
      ? []
      : [
          '"issuer" must be an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it.',
        ]),
    ...(isToken(clientId, LONGEST_CLIENT_ID) ? [] : [`"clientId" must be 1 to ${LONGEST_CLIENT_ID} visible ASCII characters.`]),
    ...(clientSecret === undefined || secretOf(clientSecret) !== null
      ? []
      : [`"clientSecret" must be a secret of 1 to ${LONGEST_SECRET} characters.`]),
    ...(typeof redirectUri === 'string' && !redirectUri.includes('?') && parseProviderUrl(redirectUri) !== null
      ? []
      : ['"redirectUri" must be an https URL, or http on a loopback host, without credentials, query or fragment.']),
    ...(scopes === undefined || scoped
      ? []
      : [
          `"scopes" must be an array of 1 to ${MOST_SCOPES} scopes of 1 to ${LONGEST_SCOPE} visible ASCII characters, "openid" among them.`,
        ]),
    ...keyRingProblems('keys', keys),
    ...(algorithms === undefined || isDistinctListOf(algorithms, ALGORITHMS)
      ? []
      : ['"algorithms" must be a non-empty array of "RS256" and "ES256", each listed once.']),
    ...(given['cookieName'] === undefined || isName(given['cookieName']) ? [] : [`"cookieName" ${NAME_RULE}`]),
  ]
}

/**
 * Lists what is wrong with the switch that drops `Secure` and the `__Host-` prefix. It is for plain http on a loopback host and for nothing else,
 * so beside a redirect address a browser reaches over TLS it is a mistake, such as a development default that reached a deployment.
 *
 * @param insecure - What the `insecure` option was given as.
 * @param redirectUri - What the `redirectUri` option was given as.
 * @returns One line for a value that is no boolean, and one for `true` beside an `https` redirect address.
 */
function insecureProblems(insecure: unknown, redirectUri: unknown): string[] {
  if (insecure !== undefined && typeof insecure !== 'boolean') {
    return ['"insecure" must be a boolean.']
  }
  // why: a redirect address that is refused has a line of its own, and one accepted over http is on a loopback host by the rule that accepted it
  return insecure === true && parseProviderUrl(redirectUri)?.protocol === 'https:'
    ? ['"insecure" must be false or omitted unless "redirectUri" is http on a loopback host.']
    : []
}

/**
 * Lists what is wrong with the options of a relying party, in the order its documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock the relying party will read.
 * @returns One line per problem: the texts and lists, the three numbers, `insecure`, the cache numbers, the store, its prefix, the clock.
 */
function providerProblems(given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { flowLifetimeMs, clockSkewMs, exchangeTimeoutMs, insecure, documents, store, storePrefix } = given
  const stored = (typeof store === 'object' && store !== null ? store : {}) as Record<string, unknown>
  return [
    ...clientProblems(given),
    ...(flowLifetimeMs === undefined ? [] : integerProblems('flowLifetimeMs', flowLifetimeMs, 60000, 3600000)),
    ...(clockSkewMs === undefined ? [] : integerProblems('clockSkewMs', clockSkewMs, 0, 300000)),
    ...(exchangeTimeoutMs === undefined ? [] : integerProblems('exchangeTimeoutMs', exchangeTimeoutMs, 100, 30000)),
    ...insecureProblems(insecure, given['redirectUri']),
    ...documentOptionProblems('documents', documents),
    ...(store === undefined
      ? []
      : STORE_FUNCTIONS.filter((name) => typeof stored[name] !== 'function').map((name) => `"store.${name}" must be a function.`)),
    ...(storePrefix === undefined || isName(storePrefix) ? [] : [`"storePrefix" ${NAME_RULE}`]),
    ...clockProblems(clock),
  ]
}

/**
 * Builds an OIDC relying party for one provider: the authorization code flow with PKCE (S256), a state and a nonce, all of them made here and sealed in a flow cookie.
 * Nothing is fetched when it is built: the provider's discovery document and key set are fetched on first use and cached, so a provider that is down does not stop a boot.
 * `begin` returns the address to send a browser to and the complete line that sets the flow cookie, `__Host-sign-in` by default, `SameSite=Lax`, good for the flow's lifetime.
 * `complete` takes the callback request and reads the cookie itself. It refuses, in order: a request without a flow of this provider that is still good, an answer that is malformed,
 * a state that is not the flow's, an `iss` that is not the issuer or is missing where the provider says it sends one (each a 400 that clears nothing, since any site can send a browser to a callback);
 * then an `error` from the provider (403), a missing code (400), a flow already spent when a store is given (400), a token endpoint that cannot be reached (503) or answers wrongly (502),
 * and an id token that fails a check (502). Every failure from the provider's `error` on carries the line that clears the flow cookie as its `Set-Cookie` header.
 * The client proves itself with `client_secret_basic`, with `client_secret_post` only when the provider lists just that, and by PKCE alone without a secret.
 * Of the token answer only the id token is kept. The place to return to is a path on this origin, sealed in the flow: anything else asked for becomes `/`.
 * Nothing of a code, a token, a secret or a cookie's value is reported or annotated: the request's event gets `provider_error` and `id_token`, each a fixed word.
 *
 * @param options - The issuer, the client, the redirect address, the scopes, the ring of the flow cookie and the numbers.
 * @param deps - The clock, the HTTP function and the source of random bytes; the system clock, the entry's own client over `node:https` and the platform's generator when omitted.
 * @returns The frozen relying party.
 * @throws {TypeError} `Invalid createIdentityProvider options:` and one line per problem, a clock that does not give Unix time in milliseconds and a member that is no option among them.
 *
 * @example Starting and finishing a sign-in by hand
 * ```typescript
 * import { asSecret, defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asIssuer, asKeyRing, createIdentityProvider } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({
 *   oidc: { OIDC_ISSUER: required(asIssuer()), OIDC_CLIENT_SECRET: required(asSecret()), SESSION_KEYS: required(asKeyRing()) },
 * })
 * const { oidc } = environment.load(process.env)
 * const provider = createIdentityProvider({
 *   issuer: oidc.OIDC_ISSUER,
 *   clientId: 'reports',
 *   clientSecret: oidc.OIDC_CLIENT_SECRET,
 *   redirectUri: 'https://app.example/auth/callback',
 *   keys: oidc.SESSION_KEYS,
 * })
 * const { url, cookies } = await provider.begin({ returnTo: '/reports' }, context) // redirect the browser to url, with the cookie
 * const { claims, returnTo } = await provider.complete(request, context) // on the callback: the verified claims of the id token
 * ```
 */
export function createIdentityProvider(options: IdentityProviderOptions, deps?: IdentityDeps): IdentityProvider {
  const clock = deps?.clock ?? systemClock
  checkOptions('createIdentityProvider', options, OPTIONS, (given) => providerProblems(given, clock))
  const http = deps?.http ?? createHttpFetch({ clock })
  const { issuer, clientId, redirectUri } = options
  const insecure = options.insecure ?? false
  const algorithms: readonly TokenAlgorithm[] = freeze([...(options.algorithms ?? ALGORITHMS)])
  const clientSecret = options.clientSecret === undefined ? null : secretOf(options.clientSecret)
  const store = options.store ?? null
  const spentPrefix = `${options.storePrefix ?? 'identity'}:flow:`
  const lifetimeMs = options.flowLifetimeMs ?? DEFAULT_FLOW_LIFETIME
  const timeoutMs = options.exchangeTimeoutMs ?? DEFAULT_EXCHANGE_TIMEOUT
  const clockSkewMs = options.clockSkewMs ?? DEFAULT_CLOCK_SKEW
  const shape: CookieShape = freeze({ name: cookieName(options.cookieName ?? 'sign-in', insecure), sameSite: 'lax', insecure })
  const sealer: Sealer = freeze({ keys: options.keys, cookieName: shape.name, randomBytes: deps?.randomBytes ?? randomBytes })
  const client = freeze({ clientId, redirectUri, scopes: freeze([...(options.scopes ?? ['openid'])]) })
  const discovery = createDiscovery({ issuer, algorithms, options: resolveDocumentOptions(options.documents), http, clock })
  const cleared: readonly string[] = freeze([clearCookie(shape)])
  /**
   * Finishes a sign-in whose answer is known to be this flow's: the checks after which the flow is spent whatever comes of them.
   *
   * @param answer - The callback request.
   * @param context - The context of the callback request.
   * @param flow - The flow the request's cookie holds.
   * @param now - The instant the flow was judged at.
   * @returns The verified claims, the sealed path and the line that clears the flow cookie.
   */
  const confirmed = async (answer: ServiceRequest, context: IdentityContext, flow: SealedFlow, now: number): Promise<CompletedSignIn> => {
    const refusal = answer.query.get('error')
    if (refusal !== null) {
      context.annotate('provider_error', providerErrorNote(refusal))
      throw httpError(403, 'sign-in-denied')
    }
    const code = authorizationCode(answer.query)
    if (code === null) {
      throw httpError(400, 'sign-in-answer-malformed')
    }
    if (store !== null) {
      let wrote: unknown
      try {
        wrote = await store.compareAndSet(`${spentPrefix}${flow.id}`, null, '1', { ttlMs: flow.expiresAt - now + SPENT_MARGIN })
      } catch (error) {
        context.report('identity-store-failed', error)
        throw httpError(503, 'identity-unavailable')
      }
      // why: only `true` says the entry was written by this request; anything else is a flow somebody already completed
      if (wrote !== true) {
        throw httpError(400, 'sign-in-flow-spent')
      }
    }
    const { tokenEndpoint: endpoint, secretInBody } = await discovery.metadata(context)
    const exchange = { endpoint, clientId, clientSecret, secretInBody, redirectUri, code, verifier: flow.verifier, timeoutMs }
    const idToken = await exchangeCode(exchange, http, context)
    const expected = { issuer, clientId, algorithms, nonce: flow.nonce, clockSkewMs }
    const verdict = await readIdToken(idToken, expected, await discovery.keys(context), clock, context)
    if (verdict.ok === false) {
      context.annotate('id_token', verdict.code)
      throw httpError(502, 'sign-in-token-invalid')
    }
    return freeze({ claims: verdict.claims, returnTo: flow.returnTo, cookies: cleared })
  }
  return freeze({
    issuer,
    begin: async (asked: BeginOptions, context: IdentityContext): Promise<BegunSignIn> => {
      const { authorizationEndpoint } = await discovery.metadata(context)
      // why: a whole number of milliseconds, since a sealed time is an integer, whatever the clock's resolution
      const flow = newFlow({ issuer, clientId }, returnPath(asked.returnTo), floor(clock.now()) + lifetimeMs, sealer.randomBytes)
      return freeze({
        url: authorizationUrl(authorizationEndpoint, client, flow),
        cookies: freeze([writeCookie(shape, await sealFlow(sealer, flow), lifetimeMs)]),
      })
    },
    complete: async (answer: ServiceRequest, context: IdentityContext): Promise<CompletedSignIn> => {
      const now = floor(clock.now())
      const flow = await openFlowCookie(sealer, answer.headers.cookie, { issuer, clientId }, now)
      if (flow === null) {
        throw httpError(400, 'sign-in-flow-missing')
      }
      const refusal = stateRefusal(answer.query, flow)
      if (refusal !== null) {
        throw httpError(400, refusal)
      }
      const sent = answer.query.get('iss')
      if (sent === null ? (await discovery.metadata(context)).sendsIssuer : sent !== issuer) {
        throw httpError(400, 'sign-in-issuer-mismatch')
      }
      try {
        return await confirmed(answer, context, flow, now)
      } catch (error) {
        // why: from here on the answer was this flow's, so the flow is spent and every failure clears its cookie
        throw isHttpError(error) ? httpError(error.status, error.code, setHeader(error.headers, 'Set-Cookie', cleared[0] as string)) : error
      }
    },
  })
}
