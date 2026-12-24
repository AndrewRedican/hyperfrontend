import type { ServiceClock } from '../service/clock'
import type { KeySource } from './jwks'
import type { IdentityContext, IdentityDeps, RemoteDocumentOptions, TokenAlgorithm, TokenVerdict, TokenVerifier } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { httpError } from '../service/http-error'
import { checkOptions, integerProblems, unknownOptionProblems } from '../service/option-checks'
import { audienceRefusal, claimsRefusal, credentialId } from './claims'
import { createHttpFetch } from './http-fetch'
import { isIssuer, parseProviderUrl } from './issuer'
import { keySource, signatureRefusal } from './jwks'
import { isAcceptedType, readJws } from './jws'
import { lookup } from './lookups'
import { clockProblems, isDistinctListOf } from './options'
import { checkPrincipal, isToken } from './principal'
import { documentOptionProblems, resolveDocumentOptions } from './remote-document'

/** Who a token's caller is to this service, as its claims were mapped. */
export interface MappedClaims {
  /** The caller's stable id at the issuer: 1 to 255 visible ASCII characters. */
  readonly subject: string
  /** The tenant the caller acts in: 1 to 128 visible ASCII characters. */
  readonly tenant: string
  /** Names the service's own checks read: at most 64, each 1 to 64 visible ASCII characters. */
  readonly roles: readonly string[]
  /** What the token is narrowed to. `null` narrows nothing; it is written out. */
  readonly scopes: readonly string[] | null
}

/** Turns verified claims into who the caller is, or `null` for a token whose caller this service does not know. The claims are deeply frozen. */
export type ClaimMapper = (
  claims: Readonly<Record<string, unknown>>,
  context: IdentityContext
) => MappedClaims | null | Promise<MappedClaims | null>

/** A kind of token a verifier accepts as a bearer token, as the `typ` of a header names it: a plain `JWT`, or the `at+jwt` of an access token under RFC 9068. */
export type TokenType = 'jwt' | 'at+jwt'

/** One issuer whose tokens a verifier accepts. */
export interface TokenIssuer {
  /** The exact `iss` of the tokens: an `https` URL, or `http` on a loopback host, spelled as the tokens spell it. Compared as written, never normalised. */
  readonly issuer: string
  /**
   * The value `aud` must be or contain: the name this API has at the issuer.
   * It must never be the client id of an application whose id tokens leave a server, such as a single-page or a native application:
   * an id token is a signed token of the same issuer with that client id as its audience, so it would verify here as an access token.
   * An issuer that marks its access tokens `at+jwt` is listed with `types: ['at+jwt']`, which keeps its id tokens out whatever their audience.
   */
  readonly audience: string
  /** Where the issuer's key set is fetched: an `https` URL, or `http` on a loopback host, without credentials or fragment. */
  readonly jwksUri: string
  /** The algorithms accepted from this issuer, each listed once; both when omitted. */
  readonly algorithms?: readonly TokenAlgorithm[]
  /**
   * The kinds of token accepted from this issuer, each listed once. A header's `typ` is compared in any case and with or without a leading `application/`.
   * When omitted, a header may name `JWT` or `at+jwt` or carry no `typ` at all, since most providers mark their access tokens as a plain `JWT` or not at all.
   * When listed, a header must carry a `typ` and it must name one of the listed kinds: a token of another kind, or without `typ`, is refused as `token-type`.
   * An issuer that marks its access tokens `at+jwt`, as RFC 9068 has it, is listed with `['at+jwt']`, which keeps its id tokens and its logout tokens out.
   */
  readonly types?: readonly TokenType[]
  /** Turns the verified claims of a token into who its caller is. */
  readonly mapClaims: ClaimMapper
}

/** What a token verifier is built from. */
export interface TokenVerifierOptions {
  /** The issuers whose tokens are accepted: 1 to 16, each listed once. */
  readonly issuers: readonly TokenIssuer[]
  /** Tolerance on `exp`, `nbf` and `iat`, 60000 when omitted. */
  readonly clockSkewMs?: number
  /** How each issuer's key set is cached. */
  readonly keySets?: RemoteDocumentOptions
}

/** One issuer as the verifier holds it. */
interface TrustedIssuer {
  /** The value `aud` must be or contain. */
  readonly audience: string
  /** The algorithms accepted from this issuer. */
  readonly algorithms: readonly TokenAlgorithm[]
  /** The kinds of token a header's `typ` must name, or `null` for an issuer that lists none, whose tokens may also carry no `typ`. */
  readonly types: readonly TokenType[] | null
  /** The issuer's mapping. */
  readonly mapClaims: ClaimMapper
  /** The issuer's keys, fetched on first use. */
  readonly keys: KeySource
}

// note: The names of the options and of the members of one issuer, which are all each object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['issuers', 'clockSkewMs', 'keySets'])
const ISSUER_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['issuer', 'audience', 'jwksUri', 'algorithms', 'types', 'mapClaims'])

// note: The two algorithms the tier verifies, which is what an issuer accepts when it lists none.
const ALGORITHMS: readonly TokenAlgorithm[] = /*#__PURE__*/ freeze(['RS256', 'ES256'])

// note: The most characters of a bearer token, and the kinds of token a header's `typ` may name for one.
const LONGEST_BEARER_TOKEN = 8192
const BEARER_TYPES: readonly TokenType[] = /*#__PURE__*/ freeze(['jwt', 'at+jwt'])

// note: The bounds of the options.
const MOST_ISSUERS = 16
const LONGEST_AUDIENCE = 255
const DEFAULT_CLOCK_SKEW = 60000
const LONGEST_CLOCK_SKEW = 300000

/**
 * Lists what is wrong with one entry of `issuers`.
 *
 * @param entry - The entry as given.
 * @param index - Where the entry stands in the list.
 * @param earlier - The entries listed before it, as given.
 * @returns One line per problem: the issuer, the key set's address, a repeated issuer, the audience, the algorithms, the types, the mapping, a member that is no option.
 */
function issuerProblems(entry: unknown, index: number, earlier: readonly unknown[]): string[] {
  const at = `issuers[${index}]`
  if (typeof entry !== 'object' || entry === null) {
    return [`"${at}" must be an object.`]
  }
  const { issuer, jwksUri, audience, algorithms, types, mapClaims } = entry as Record<string, unknown>
  const repeated = earlier.some(
    (other) => typeof other === 'object' && other !== null && (other as Record<string, unknown>)['issuer'] === issuer
  )
  return [
    ...(isIssuer(issuer)
      ? []
      : [
          `"${at}.issuer" must be an https URL, or http on a loopback host, without credentials, query or fragment, spelled as its tokens spell it.`,
        ]),
    ...(parseProviderUrl(jwksUri) === null
      ? [`"${at}.jwksUri" must be an https URL, or http on a loopback host, without credentials or fragment.`]
      : []),
    ...(isIssuer(issuer) && repeated ? [`"${at}.issuer" must not repeat the issuer of another entry.`] : []),
    ...(isToken(audience, LONGEST_AUDIENCE) ? [] : [`"${at}.audience" must be 1 to ${LONGEST_AUDIENCE} visible ASCII characters.`]),
    ...(algorithms === undefined || isDistinctListOf(algorithms, ALGORITHMS)
      ? []
      : [`"${at}.algorithms" must be a non-empty array of "RS256" and "ES256", each listed once.`]),
    ...(types === undefined || isDistinctListOf(types, BEARER_TYPES)
      ? []
      : [`"${at}.types" must be a non-empty array of "jwt" and "at+jwt", each listed once.`]),
    ...(typeof mapClaims === 'function' ? [] : [`"${at}.mapClaims" must be a function.`]),
    ...unknownOptionProblems(entry as Record<string, unknown>, ISSUER_MEMBERS, at),
  ]
}

/**
 * Lists what is wrong with the options of a verifier, in the order its documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock the verifier will read.
 * @returns One line per problem.
 */
function verifierProblems(given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { issuers, clockSkewMs, keySets } = given
  // how: spreading turns a hole into `undefined`, which is no entry, where a plain walk would skip it
  const entries: readonly unknown[] = isArray(issuers) ? [...issuers] : []
  return [
    ...(entries.length >= 1 && entries.length <= MOST_ISSUERS
      ? entries.flatMap((entry, index) => issuerProblems(entry, index, entries.slice(0, index)))
      : [`"issuers" must be an array of 1 to ${MOST_ISSUERS} issuers.`]),
    ...(clockSkewMs === undefined ? [] : integerProblems('clockSkewMs', clockSkewMs, 0, LONGEST_CLOCK_SKEW)),
    ...documentOptionProblems('keySets', keySets),
    ...clockProblems(clock),
  ]
}

/**
 * Reads what a claim mapping returned: `null`, or an object whose four members have their types. What the members hold is judged later, with the whole principal.
 *
 * @param value - What the service's function gave.
 * @returns `null`, the four members, or `undefined` for anything else, a member that throws while it is read included.
 */
function readMapped(value: unknown): MappedClaims | null | undefined {
  if (value === null) {
    return null
  }
  try {
    const { subject, tenant, roles, scopes } = value as Record<string, unknown>
    return typeof subject === 'string' && typeof tenant === 'string' && isArray(roles) && (scopes === null || isArray(scopes))
      ? { subject, tenant, roles: roles as readonly string[], scopes: scopes as readonly string[] | null }
      : undefined
  } catch {
    // why: a value that cannot be read has no shape, and its error is not the caller's to read
    return undefined
  }
}

/**
 * Builds the verdict of a token that failed a check.
 *
 * @param code - The failure code of the check.
 * @returns The frozen verdict.
 */
function refusedToken(code: string): TokenVerdict {
  return freeze({ ok: false, code })
}

/**
 * Builds a verifier of signed tokens (compact JWS, RS256 or ES256) from one or more issuers. It never discovers: each issuer's key set address is given.
 * A token is read, its `iss` must be one of the configured issuers exactly as written, its algorithm one that issuer accepts, its `typ` one of the kinds that issuer lists
 * when it lists any, and its signature must verify under the one key of that issuer's key set its `kid` names.
 * Only then are its claims believed: `exp`, `nbf` and `iat` within the clock tolerance, and `aud` equal to or holding the issuer's audience.
 * Nothing else tells an access token from another signed token of the same issuer: an id token whose audience is the configured one verifies unless the issuer's `types` leave its kind out.
 * The issuer's own mapping then says who the caller is; `null` from it is a token whose caller this service does not know.
 * The first check that fails decides the code of the verdict, and nothing of the token is reported or annotated.
 * Key sets are fetched on first use and cached; an issuer that cannot be reached and has no usable keys is a rejection with 503, never a verdict.
 *
 * @param options - The issuers, the clock tolerance and the cache numbers of the key sets.
 * @param deps - The clock and the HTTP function; the system clock and the entry's own client over `node:https` when omitted.
 * @returns The verifier. `verify` resolves with a verdict and rejects with an `HttpError`: 503 `identity-unavailable`, 500 `lookup-invalid` or 500 `principal-invalid`.
 * @throws {TypeError} `Invalid createTokenVerifier options:` and one line per problem, a member that is no option among them, in an issuer and in `keySets` as well.
 *
 * @example Verifying the tokens of one issuer
 * ```typescript
 * import { createTokenVerifier } from '@hyperfrontend/server/identity'
 *
 * const verifier = createTokenVerifier({
 *   issuers: [
 *     {
 *       issuer: 'https://issuer.example',
 *       audience: 'reports',
 *       jwksUri: 'https://issuer.example/.well-known/jwks.json',
 *       mapClaims: (claims) =>
 *         typeof claims['sub'] === 'string' ? { subject: claims['sub'], tenant: 'acme', roles: ['reader'], scopes: null } : null,
 *     },
 *   ],
 * })
 * const verdict = await verifier.verify(token, context)
 * // { ok: true, principal } with a credential of kind 'bearer', or { ok: false, code: 'token-expired' }
 * ```
 *
 * @example Accepting only the access tokens of an issuer that marks them
 * ```typescript
 * import { createTokenVerifier } from '@hyperfrontend/server/identity'
 *
 * const verifier = createTokenVerifier({
 *   issuers: [
 *     {
 *       issuer: 'https://issuer.example',
 *       audience: 'https://reports.example',
 *       jwksUri: 'https://issuer.example/.well-known/jwks.json',
 *       types: ['at+jwt'],
 *       mapClaims: (claims) =>
 *         typeof claims['sub'] === 'string' ? { subject: claims['sub'], tenant: 'acme', roles: ['reader'], scopes: null } : null,
 *     },
 *   ],
 * })
 * await verifier.verify(idToken, context)
 * // { ok: false, code: 'token-type' }: its header says JWT, or names no type, where an access token of this issuer says at+jwt
 * ```
 */
export function createTokenVerifier(options: TokenVerifierOptions, deps?: IdentityDeps): TokenVerifier {
  const clock = deps?.clock ?? systemClock
  checkOptions('createTokenVerifier', options, OPTIONS, (given) => verifierProblems(given, clock))
  const http = deps?.http ?? createHttpFetch({ clock })
  const clockSkewMs = options.clockSkewMs ?? DEFAULT_CLOCK_SKEW
  const issuers = createMap<string, TrustedIssuer>(
    options.issuers.map((entry) => [
      entry.issuer,
      {
        audience: entry.audience,
        algorithms: freeze([...(entry.algorithms ?? ALGORITHMS)]),
        types: entry.types === undefined ? null : freeze([...entry.types]),
        mapClaims: entry.mapClaims,
        keys: keySource({ url: entry.jwksUri, options: resolveDocumentOptions(options.keySets), http, clock }),
      },
    ])
  )
  return freeze({
    verify: async (token: string, context: IdentityContext): Promise<TokenVerdict> => {
      const jws = readJws(token, LONGEST_BEARER_TOKEN, BEARER_TYPES)
      if (jws.ok === false) {
        return refusedToken(jws.code)
      }
      const { claims } = jws
      const issuer = claims['iss']
      const trusted = typeof issuer === 'string' ? issuers.get(issuer) : undefined
      if (trusted === undefined) {
        return refusedToken('token-issuer-unknown')
      }
      if (!trusted.algorithms.includes(jws.algorithm)) {
        return refusedToken('token-algorithm')
      }
      if (trusted.types !== null && !isAcceptedType(jws.type, trusted.types)) {
        return refusedToken('token-type')
      }
      const code =
        (await signatureRefusal(trusted.keys, jws, context)) ??
        claimsRefusal(claims, clock.now(), clockSkewMs) ??
        audienceRefusal(claims, trusted.audience)
      if (code !== null) {
        return refusedToken(code)
      }
      const mapped = await lookup('claim-mapping-failed', context, () => trusted.mapClaims(claims, context), readMapped)
      if (mapped === null) {
        return refusedToken('token-unmapped')
      }
      const credential = { kind: 'bearer', id: credentialId(claims, jws.signingInput), scopes: mapped.scopes, via: null }
      const principal = checkPrincipal({ issuer, subject: mapped.subject, tenant: mapped.tenant, roles: mapped.roles, credential })
      if (principal === null) {
        context.report('principal-invalid', createTypeError('identity: a claim mapping returned a caller outside the rules of a principal'))
        throw httpError(500, 'principal-invalid')
      }
      return freeze({ ok: true, principal })
    },
  })
}
