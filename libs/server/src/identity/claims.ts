import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { sha256 } from './crypto'
import { toBase64Url } from './encoding'
import { isToken } from './principal'

// note: A token writes its times in seconds and the clock reads milliseconds.
const MS_PER_SECOND = 1000

// note: The most characters of a `jti` that is taken as the credential's id, which is the bound of that id.
const LONGEST_TOKEN_ID = 128

// note: What the id of a credential starts with when it is the digest of the signing input and not the token's own `jti`.
const DIGEST_PREFIX = 's256.'

/**
 * Tells whether a claim is a time a check can compute with.
 *
 * @param value - The claim as parsed.
 * @returns `true` for a finite number.
 */
function isTime(value: unknown): value is number {
  return isFinite(value)
}

/**
 * Tells whether a claim that may be left out is either left out or a time.
 *
 * @param value - The claim as parsed, `undefined` when the token has none.
 * @returns `true` for `undefined` and for a finite number.
 */
function isOptionalTime(value: unknown): boolean {
  return value === undefined || isTime(value)
}

/**
 * Tells whether an `aud` claim has one of its two shapes.
 *
 * @param value - The claim as parsed.
 * @returns `true` for a string and for a non-empty array of strings.
 */
function isAudienceClaim(value: unknown): boolean {
  return typeof value === 'string' || (isArray(value) && value.length > 0 && value.every((entry) => typeof entry === 'string'))
}

/**
 * Tells whether a time claim lies further in the future than the tolerance allows.
 *
 * @param value - The claim, already known to be left out or a finite number.
 * @param now - The clock's reading, in milliseconds.
 * @param clockSkewMs - The tolerance between the issuer's clock and this one.
 * @returns `true` for a claim that is present and later than now plus the tolerance.
 */
function isAhead(value: unknown, now: number, clockSkewMs: number): boolean {
  return value !== undefined && (value as number) * MS_PER_SECOND > now + clockSkewMs
}

/**
 * Judges the claims every signed token is held to once its signature has verified, in the order the checks are stated:
 * `exp` must be a finite number, `nbf` and `iat` finite numbers when present, and `aud` a string or a non-empty array of strings (`token-claims`);
 * the token must not have expired (`token-expired`); and neither `nbf` nor `iat` may lie in the future (`token-not-yet-valid`).
 * Each time is compared with a tolerance, since two clocks never agree. The audience is judged apart, by {@link audienceRefusal}, because an id token has a rule of its own for it.
 *
 * @param claims - The payload of a token whose signature has verified.
 * @param now - The clock's reading, in milliseconds.
 * @param clockSkewMs - The tolerance on each time, in milliseconds.
 * @returns The failure code of the first check that failed, or `null`.
 *
 * @example Judging the times of a token
 * ```typescript
 * claimsRefusal({ exp: 1700000300, iat: 1700000000, aud: 'reports' }, 1700000000000, 60000) // null
 * claimsRefusal({ exp: 1700000300, iat: 1700000000, aud: 'reports' }, 1700000360000, 60000) // 'token-expired': the tolerance ends where it began
 * claimsRefusal({ exp: '1700000300', aud: 'reports' }, 1700000000000, 60000) // 'token-claims'
 * ```
 */
export function claimsRefusal(claims: Readonly<Record<string, unknown>>, now: number, clockSkewMs: number): string | null {
  const { exp, nbf, iat, aud } = claims
  if (!isTime(exp) || !isOptionalTime(nbf) || !isOptionalTime(iat) || !isAudienceClaim(aud)) {
    return 'token-claims'
  }
  if (now >= exp * MS_PER_SECOND + clockSkewMs) {
    return 'token-expired'
  }
  return isAhead(nbf, now, clockSkewMs) || isAhead(iat, now, clockSkewMs) ? 'token-not-yet-valid' : null
}

/**
 * Judges whether a token was made for this service: its `aud` must be the audience, or an array that holds it. The comparison is exact.
 * It runs after {@link claimsRefusal}, which has already settled that `aud` is a string or an array of strings.
 *
 * @param claims - The payload of a token that passed {@link claimsRefusal}.
 * @param audience - The one value this service answers to.
 * @returns `'token-audience'` for a token made for somebody else, or `null`.
 *
 * @example Refusing a token another service was meant to get
 * ```typescript
 * audienceRefusal({ aud: ['billing', 'reports'] }, 'reports') // null
 * audienceRefusal({ aud: 'billing' }, 'reports') // 'token-audience'
 * ```
 */
export function audienceRefusal(claims: Readonly<Record<string, unknown>>, audience: string): string | null {
  const { aud } = claims
  return aud === audience || (isArray(aud) && aud.includes(audience)) ? null : 'token-audience'
}

/**
 * Names the credential a signed token is: its `jti` when that is 1 to 128 visible ASCII characters, else `s256.` followed by the base64url SHA-256 of the signing input.
 * The digest is taken of the signing input and not of the whole token, because one signing input has more than one valid ECDSA signature,
 * and a caller who rewrote the signature would otherwise be a new credential to every limit and binding keyed by it.
 *
 * @param claims - The payload of a token whose signature has verified.
 * @param signingInput - The header and the payload segments joined by a dot, exactly as sent.
 * @returns The id, stable for every presentation of the token and never the token itself.
 *
 * @example Taking the id of a token with and without a jti
 * ```typescript
 * credentialId({ jti: 'tok-7f3a' }, 'eyJhbGciOiJFUzI1NiJ9.eyJqdGkiOiJ0b2stN2YzYSJ9') // 'tok-7f3a'
 * credentialId({}, 'eyJhbGciOiJFUzI1NiJ9.e30') // 's256.' and 43 base64url characters
 * ```
 */
export function credentialId(claims: Readonly<Record<string, unknown>>, signingInput: string): string {
  const { jti } = claims
  return isToken(jti, LONGEST_TOKEN_ID) ? jti : `${DIGEST_PREFIX}${toBase64Url(sha256(signingInput))}`
}
