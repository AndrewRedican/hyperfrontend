import type { TokenAlgorithm } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { deepFreeze, fromBase64Url, readJsonObject } from './encoding'
import { isToken } from './principal'

/** A compact JWS whose shape, header and payload passed their rules. Its signature and its claims have not been judged. */
export interface ReadJws {
  /** Marks the outcome. */
  readonly ok: true
  /** The header's `alg`, one of the two the tier verifies. */
  readonly algorithm: TokenAlgorithm
  /** The header's `kid`, or `undefined` for a token that names no key. */
  readonly kid: string | undefined
  /** The kind of token the header's `typ` names, in lower case and without a leading `application/`, or `null` for a header without `typ`. */
  readonly type: string | null
  /** The payload, deeply frozen. Nothing in it is trusted until the signature has verified. */
  readonly claims: Readonly<Record<string, unknown>>
  /** The header and the payload segments joined by a dot, exactly as sent: the text the signature covers. */
  readonly signingInput: string
  /** The bytes of the signature, of a length its algorithm allows. */
  readonly signature: Uint8Array
}

/** A text that is no compact JWS the tier reads. */
export interface RefusedJws {
  /** Marks the outcome. */
  readonly ok: false
  /** The failure code of the first rule that failed. */
  readonly code: string
}

// note: The lengths a signature may have, in bytes: two integers of 32 bytes on P-256, and the modulus of an RSA key of 2048 to 4096 bits.
const ES256_SIGNATURE = 64
const SHORTEST_RS256_SIGNATURE = 256
const LONGEST_RS256_SIGNATURE = 512

// note: The most characters of a key id a header may name.
const LONGEST_KID = 256

// note: What a media type may begin with in a header's `typ`, where the standard lets a writer leave it out.
const MEDIA_PREFIX = 'application/'

/**
 * Builds the refusal of a text.
 *
 * @param code - The failure code of the rule that failed.
 * @returns The frozen refusal.
 */
function refused(code: string): RefusedJws {
  return freeze({ ok: false, code })
}

/**
 * Reads the kind of token a header's `typ` names, in the one spelling kinds are compared in.
 *
 * @param typ - The header's member as parsed.
 * @returns The member in lower case and without a leading `application/`, or `null` for a member that is no string, a header without one included.
 */
function typeOf(typ: unknown): string | null {
  if (typeof typ !== 'string') {
    return null
  }
  const name = typ.toLowerCase()
  return name.startsWith(MEDIA_PREFIX) ? name.slice(MEDIA_PREFIX.length) : name
}

/**
 * Tells whether the kind of token a header names is one of the kinds a caller accepts.
 *
 * @param type - The kind as a read token carries it: in lower case and without the media prefix, or `null` for a header that names none.
 * @param types - The accepted kinds, in lower case and without the media prefix.
 * @returns `true` for a kind that is listed; `false` for another kind and for none.
 *
 * @example Holding a token that was read to the kinds its issuer lists
 * ```typescript
 * const jws = readJws(credentials, 8192, ['jwt', 'at+jwt'])
 * if (jws.ok === false) return { ok: false, code: jws.code }
 * isAcceptedType(jws.type, ['at+jwt']) // true for a header of typ "at+JWT" or "application/at+jwt"; false for "JWT" and for a header without typ
 * ```
 */
export function isAcceptedType(type: string | null, types: readonly string[]): boolean {
  return type !== null && types.includes(type)
}

/**
 * Tells whether a signature has a length its algorithm can produce.
 *
 * @param algorithm - The header's algorithm.
 * @param signature - The decoded signature segment.
 * @returns `true` for 64 bytes under ES256 and for 256 to 512 bytes under RS256.
 */
function hasSignatureLength(algorithm: TokenAlgorithm, signature: Uint8Array): boolean {
  return algorithm === 'ES256'
    ? signature.length === ES256_SIGNATURE
    : signature.length >= SHORTEST_RS256_SIGNATURE && signature.length <= LONGEST_RS256_SIGNATURE
}

/**
 * Freezes the claims of a payload all the way down.
 *
 * @param claims - The parsed payload, or `null` when the bytes were no JSON object.
 * @returns The same claims, frozen, or `null` for no object and for one nested deeper than the walk can follow.
 */
function frozenClaims(claims: Record<string, unknown> | null): Record<string, unknown> | null {
  try {
    return deepFreeze(claims)
  } catch {
    // why: a payload nested thousands of levels deep exhausts the stack of the walk, and no issuer writes such a token
    return null
  }
}

/**
 * Reads a compact JWS up to the point where a key is needed: its length, its three segments, its header and its payload.
 * Each segment must be canonical base64url, so one token has one spelling. Of the header only `alg`, `typ`, `kid` and `crit` are read:
 * any `crit` is refused, `alg` must be `RS256` or `ES256`, so `none` and every keyed-hash algorithm end here, and a `typ` that is present must name a kind the caller accepts.
 * A payload nested deeper than its freezing can follow, thousands of levels, is malformed like one that is no object.
 * The first rule that fails decides the code. Nothing is verified here: the claims that come back are not to be believed before the signature has been checked.
 *
 * @param token - The value offered as a token, which no compiler need have seen.
 * @param limit - The most characters accepted: 8192 for a bearer token, 32768 for an id token.
 * @param types - The kinds of token accepted in a header's `typ`, in lower case: `jwt` and `at+jwt` for a bearer token, `jwt` for an id token.
 * @returns The algorithm, the key id, the type, the frozen payload, the signing input and the signature, or the failure code.
 *
 * @example Reading a bearer token before its key is looked up
 * ```typescript
 * const jws = readJws(credentials, 8192, ['jwt', 'at+jwt'])
 * if (jws.ok === false) return { ok: false, code: jws.code }
 * // jws.algorithm is 'RS256' or 'ES256'; jws.type is 'jwt', 'at+jwt' or null; jws.claims['iss'] picks the issuer whose keys are asked for jws.kid
 * ```
 *
 * @example Refusing a token that asks for no signature
 * ```typescript
 * readJws('eyJhbGciOiJub25lIn0.e30.', 8192, ['jwt']) // { ok: false, code: 'token-algorithm' }
 * ```
 */
export function readJws(token: unknown, limit: number, types: readonly string[]): ReadJws | RefusedJws {
  if (typeof token !== 'string' || token.length > limit) {
    return refused('token-malformed')
  }
  const segments = token.split('.')
  if (segments.length !== 3) {
    return refused('token-malformed')
  }
  const head = fromBase64Url(segments[0] as string)
  const body = fromBase64Url(segments[1] as string)
  const tail = fromBase64Url(segments[2] as string)
  if (head === null || body === null || tail === null) {
    return refused('token-malformed')
  }
  const header = readJsonObject(head)
  if (header === null || header['crit'] !== undefined || (header['kid'] !== undefined && !isToken(header['kid'], LONGEST_KID))) {
    return refused('token-malformed')
  }
  const algorithm = header['alg']
  if (algorithm !== 'RS256' && algorithm !== 'ES256') {
    return refused('token-algorithm')
  }
  const type = typeOf(header['typ'])
  if (header['typ'] !== undefined && !isAcceptedType(type, types)) {
    return refused('token-type')
  }
  if (!hasSignatureLength(algorithm, tail)) {
    return refused('token-signature')
  }
  const claims = frozenClaims(readJsonObject(body))
  return claims === null
    ? refused('token-malformed')
    : freeze({
        ok: true,
        algorithm,
        kid: header['kid'] as string | undefined,
        type,
        claims,
        signingInput: token.slice(0, token.lastIndexOf('.')),
        signature: tail,
      })
}
