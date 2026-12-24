import type { ServiceClock } from '../service/clock'
import type { KeySource } from './jwks'
import type { IdentityContext, TokenAlgorithm } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { audienceRefusal, claimsRefusal } from './claims'
import { digestEquals } from './crypto'
import { signatureRefusal } from './jwks'
import { readJws } from './jws'

/** What an id token must say to be the answer to one sign-in. */
export interface IdTokenExpectation {
  /** The provider's issuer, which `iss` must equal exactly. */
  readonly issuer: string
  /** The client id, which `aud` must be or hold, and which `azp` must equal when it is present. */
  readonly clientId: string
  /** The algorithms the relying party accepts an id token under. */
  readonly algorithms: readonly TokenAlgorithm[]
  /** The nonce sealed in the flow, which the token must carry. */
  readonly nonce: string
  /** The tolerance on the token's times, in milliseconds. */
  readonly clockSkewMs: number
}

/** An id token that passed every check. */
export interface AcceptedIdToken {
  /** Marks the outcome. */
  readonly ok: true
  /** The verified claims, deeply frozen. */
  readonly claims: Readonly<Record<string, unknown>>
}

/** An id token that failed a check. */
export interface RefusedIdToken {
  /** Marks the outcome. */
  readonly ok: false
  /** The `token-` code of the first check that failed. */
  readonly code: string
}

// note: The most characters of an id token, and the one kind of token a header's `typ` may name for one. An access token presented as an id token ends there.
const LONGEST_ID_TOKEN = 32768
const ID_TOKEN_TYPES: readonly string[] = /*#__PURE__*/ freeze(['jwt'])

// note: The most characters of a subject, which is the bound of a principal's subject.
const LONGEST_SUBJECT = 255

/**
 * Builds the refusal of an id token.
 *
 * @param code - The code of the check that failed.
 * @returns The frozen refusal.
 */
function refused(code: string): RefusedIdToken {
  return freeze({ ok: false, code })
}

/**
 * Judges the claims an id token is held to beyond those of any signed token, once its signature has verified and its times have passed, in this order:
 * `iss` must equal the provider's issuer exactly (`token-issuer-unknown`); `sub` must be a string of 1 to 255 characters (`token-claims`);
 * `aud` must be the client id or an array that holds it, an array of several audiences needs an `azp`, and an `azp` that is present must equal the client id (`token-audience`);
 * `iat` must be present, and `nonce` must be a string equal to the flow's, compared by digest in constant time (`token-claims`).
 * The nonce is what ties the token to the browser that began the sign-in: a token issued for another sign-in, however valid, is refused here.
 *
 * @param claims - The payload of a token whose signature has verified and whose `exp`, `nbf`, `iat` and `aud` have their types.
 * @param expected - The issuer, the client id and the flow's nonce.
 * @returns The code of the first check that failed, or `null`.
 *
 * @example Refusing a token another client was meant to get
 * ```typescript
 * const expected = { issuer: 'https://idp.example', clientId: 'reports', algorithms: ['RS256'], nonce, clockSkewMs: 60000 } as const
 * idClaimsRefusal({ iss: 'https://idp.example', sub: 'u-1', aud: 'reports', iat, exp, nonce }, expected) // null
 * idClaimsRefusal({ iss: 'https://idp.example', sub: 'u-1', aud: ['reports', 'billing'], iat, exp, nonce }, expected) // 'token-audience': no azp
 * idClaimsRefusal({ iss: 'https://idp.example', sub: 'u-1', aud: 'reports', iat, exp, nonce: 'another' }, expected) // 'token-claims'
 * ```
 */
export function idClaimsRefusal(claims: Readonly<Record<string, unknown>>, expected: IdTokenExpectation): string | null {
  const { iss, sub, aud, azp, iat, nonce } = claims
  if (iss !== expected.issuer) {
    return 'token-issuer-unknown'
  }
  if (typeof sub !== 'string' || sub === '' || sub.length > LONGEST_SUBJECT) {
    return 'token-claims'
  }
  const several = isArray(aud) && aud.length > 1
  if (
    audienceRefusal(claims, expected.clientId) !== null ||
    (several && azp === undefined) ||
    (azp !== undefined && azp !== expected.clientId)
  ) {
    return 'token-audience'
  }
  return iat !== undefined && typeof nonce === 'string' && digestEquals(nonce, expected.nonce) ? null : 'token-claims'
}

/**
 * Verifies the id token of a sign-in. The token is read as a compact JWS of at most 32768 characters whose `typ`, when present, is `JWT`;
 * its algorithm must be one the relying party accepts; its signature must verify under the one key of the provider's key set its `kid` names;
 * its `exp`, `nbf` and `iat` must hold within the clock tolerance; and its claims must pass {@link idClaimsRefusal}.
 * The first check that fails decides the code. No mapping runs here: the claims go back to the caller as they were signed.
 *
 * @param token - The `id_token` of the token answer, which no compiler need have seen.
 * @param expected - The issuer, the client id, the accepted algorithms, the flow's nonce and the clock tolerance.
 * @param keys - The provider's keys.
 * @param clock - The clock the token's times are judged on.
 * @param context - The context a failed key set fetch is reported through, whose signal ends this request's wait.
 * @returns The frozen claims, or the code of the check that failed. Rejects with 503 `identity-unavailable` when there is no key set to look in.
 *
 * @example Believing an id token only for the sign-in it answers
 * ```typescript
 * const verdict = await readIdToken(idToken, { issuer, clientId, algorithms: ['RS256', 'ES256'], nonce: flow.nonce, clockSkewMs: 60000 }, keys, clock, context)
 * if (verdict.ok === false) throw httpError(502, 'sign-in-token-invalid')
 * verdict.claims['sub'] // the caller's id at the provider
 * ```
 */
export async function readIdToken(
  token: unknown,
  expected: IdTokenExpectation,
  keys: KeySource,
  clock: ServiceClock,
  context: IdentityContext
): Promise<AcceptedIdToken | RefusedIdToken> {
  const jws = readJws(token, LONGEST_ID_TOKEN, ID_TOKEN_TYPES)
  if (jws.ok === false) {
    return refused(jws.code)
  }
  if (!expected.algorithms.includes(jws.algorithm)) {
    return refused('token-algorithm')
  }
  const { claims } = jws
  const code =
    (await signatureRefusal(keys, jws, context)) ??
    claimsRefusal(claims, clock.now(), expected.clockSkewMs) ??
    idClaimsRefusal(claims, expected)
  return code === null ? freeze({ ok: true, claims }) : refused(code)
}
