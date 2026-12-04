import type { ServiceRequest } from '../service/contract'
import type { KeyRing, Principal } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { canonicalTarget } from '../service/request-target'
import { mac, macKey, macVerifies } from './crypto'
import { fromBase64Url, hasExactly, readJsonObject, toBase64Url, utf8Bytes } from './encoding'
import { isKeyRing } from './key-ring'
import { isKeyId } from './options'
import { checkPrincipal } from './principal'

/** What one forwarded principal says: who the caller is, for which service, for which one request, and for how long. */
export interface ForwardedAssertion {
  /** The receiving service's name. */
  readonly audience: string
  /** 22 base64url characters, random: what makes the assertion single use when the receiver has a store. */
  readonly id: string
  /** Unix milliseconds at which the gateway signed. */
  readonly issuedAt: number
  /** Unix milliseconds after which the assertion is refused. */
  readonly expiresAt: number
  /** The method of the request the assertion is bound to. */
  readonly method: string
  /** The canonical decoded path of that request. */
  readonly path: string
  /** The query of that request as sent, without its question mark; empty when it has none. */
  readonly query: string
  /** The caller, as the gateway verified it. */
  readonly principal: Principal
}

/** What a receiving service holds a forwarded principal against. */
export interface ForwardedExpectation {
  /** This service's name. */
  readonly audience: string
  /** The clock's reading, in milliseconds. */
  readonly now: number
  /** Tolerance between the gateway's clock and this one. */
  readonly clockSkewMs: number
  /** The longest lifetime accepted. */
  readonly maxLifetimeMs: number
  /** The request the header arrived on. */
  readonly request: Pick<ServiceRequest, 'method' | 'path' | 'url'>
}

/** A forwarded principal that passed every check a store is not needed for. */
export interface ReadForwarded {
  /** Marks the outcome. */
  readonly ok: true
  /** The assertion's id, which becomes a store key when an assertion is single use. */
  readonly id: string
  /** Unix milliseconds after which the assertion is refused. */
  readonly expiresAt: number
  /** The caller, checked and frozen, with the id of the key that signed as the credential's `via`. */
  readonly principal: Principal
}

/** A header value that is no forwarded principal this service accepts. */
export interface RefusedForwarded {
  /** Marks the outcome. */
  readonly ok: false
  /** The failure code of the first check that failed. */
  readonly code: string
}

/** Looks the key of a ring id up: the HMAC key derived for one audience, or `null` for an id the ring does not hold. */
export type ForwardedKeys = (id: string) => Promise<CryptoKey> | null

/** The header a forwarded principal travels in. */
export const FORWARDED_PRINCIPAL_HEADER = 'Forwarded-Principal'

/** The most characters of the header's value, for the signer and for the reader: half of the request head Node.js accepts by default. */
export const LONGEST_FORWARDED = 8192

// note: The literal first segment: the format's version. Another format is another word, read beside this one.
const VERSION = 'v1'

// note: What the per-audience key is derived for; the audience follows the last slash.
const KEY_INFO = 'hyperfrontend/identity/v1/forwarded/'

// note: The length of an HMAC-SHA-256 written as base64url.
const MAC_CHARACTERS = 43

// note: The grammars of an audience, an assertion id and a method.
const AUDIENCE = /^[a-z0-9][a-z0-9.-]{0,62}$/
const ID = /^[A-Za-z0-9_-]{22}$/
const METHOD = /^[A-Z]{1,16}$/

// note: The members of the payload and of the two objects inside it, in the order they are written.
const PAYLOAD_MEMBERS: readonly string[] = freeze(['audience', 'id', 'issuedAt', 'expiresAt', 'method', 'path', 'query', 'principal'])
const PRINCIPAL_MEMBERS: readonly string[] = freeze(['issuer', 'subject', 'tenant', 'roles', 'credential'])
const CREDENTIAL_MEMBERS: readonly string[] = freeze(['kind', 'id', 'scopes'])

/**
 * Builds the refusal of a header value.
 *
 * @param code - The failure code of the check that failed.
 * @returns The frozen refusal.
 */
function refused(code: string): RefusedForwarded {
  return freeze({ ok: false, code })
}

/**
 * Tells whether a value is a string of a grammar.
 *
 * @param pattern - The grammar.
 * @param value - The value offered.
 * @returns `true` for a string the pattern matches.
 */
function matches(pattern: RegExp, value: unknown): value is string {
  return typeof value === 'string' && pattern.test(value)
}

/**
 * Tells whether a parsed JSON value is an object with exactly a set of members.
 *
 * @param value - The value as parsed.
 * @param members - The names it must have and may have.
 * @returns `true` for a non-null object that is no array and has each name once and nothing else.
 */
function isShaped(value: unknown, members: readonly string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value) && hasExactly(value as Record<string, unknown>, members)
}

/**
 * Tells whether a value is the name of a receiving service: `[a-z0-9][a-z0-9.-]{0,62}`.
 *
 * @param value - What an option or a payload gave as the audience.
 * @returns `true` for a string of the grammar.
 *
 * @example Judging the audience option of both sides
 * ```typescript
 * isAudience('reports.internal') // true
 * isAudience('Reports') // false
 * ```
 */
export function isAudience(value: unknown): value is string {
  return matches(AUDIENCE, value)
}

/**
 * Lists what is wrong with the two options both sides of a forwarded principal share: the ring and the receiving service's name.
 *
 * @param keys - What the `keys` option was given as.
 * @param audience - What the `audience` option was given as.
 * @returns One line for a value that is no key ring, and one for an audience outside its grammar.
 *
 * @example Checking what a gateway and its service both configure
 * ```typescript
 * sharedOptionProblems(ring, 'reports') // []
 * sharedOptionProblems(ring, 'Reports') // ['"audience" must be 1 to 63 characters of a-z, 0-9, "." and "-", the first a letter or a digit.']
 * ```
 */
export function sharedOptionProblems(keys: unknown, audience: unknown): string[] {
  return [
    ...(isKeyRing(keys) ? [] : ['"keys" must be a key ring, as asKeyRing() reads one.']),
    ...(isAudience(audience) ? [] : ['"audience" must be 1 to 63 characters of a-z, 0-9, "." and "-", the first a letter or a digit.']),
  ]
}

/**
 * Tells whether a value is a method a forwarded principal can be bound to: 1 to 16 upper-case letters.
 *
 * @param value - What a gateway or a payload gave as the method.
 * @returns `true` for a string of the grammar.
 *
 * @example Refusing a method a request never carries
 * ```typescript
 * isForwardedMethod('POST') // true
 * isForwardedMethod('post') // false
 * ```
 */
export function isForwardedMethod(value: unknown): value is string {
  return matches(METHOD, value)
}

/**
 * Builds the lookup of the keys two sides share for one audience. Each is HMAC-SHA-256 of 256 bits, derived by HKDF-SHA-256 from a ring secret,
 * an empty salt and a purpose that ends in the audience; it is derived on first use, once per key id, and kept.
 * Only the ids the ring lists are ever derived, so a caller who invents key ids makes this hold nothing.
 *
 * @param ring - The keys shared by the gateway and the one receiving service.
 * @param audience - The receiving service's name.
 * @returns The lookup: the key under an id, or `null` for an id the ring does not hold.
 *
 * @example Deriving the key a gateway signs with
 * ```typescript
 * const keys = forwardedKeys(ring, 'reports')
 * const key = await keys(ring.ids[0]) // the same key the service named reports derives from the same ring
 * keys('unknown') // null
 * ```
 */
export function forwardedKeys(ring: KeyRing, audience: string): ForwardedKeys {
  const derived = createMap<string, Promise<CryptoKey>>()
  return (id: string) => {
    const known = derived.get(id)
    if (known !== undefined) {
      return known
    }
    const secret = ring.ids.includes(id) ? ring.reveal(id) : undefined
    if (secret === undefined) {
      return null
    }
    const key = macKey(secret, createUint8Array(0), `${KEY_INFO}${audience}`)
    derived.set(id, key)
    return key
  }
}

/**
 * Writes the header's value for one assertion: `v1.<kid>.<payload>.<mac>`, where the payload is the base64url of a JSON object whose members are written in a fixed order,
 * and the MAC is HMAC-SHA-256 over the ASCII bytes of everything before its dot. Of the credential only the kind, the id and the scopes travel: the receiver sets `via` itself.
 * A value over 8192 characters is refused here, where it is made: the receiver would refuse it, and nothing there would point at size.
 *
 * @param keyId - The id of the ring key that signs.
 * @param key - That key, as {@link forwardedKeys} derived it.
 * @param assertion - What the value says, every member already checked.
 * @returns The value of the `Forwarded-Principal` header.
 * @throws {TypeError} For a value longer than 8192 characters. It rejects; the message holds nothing of the principal.
 *
 * @example Writing the value a gateway sends
 * ```typescript
 * const value = await writeForwarded('k1', key, { audience: 'reports', id, issuedAt, expiresAt, method: 'POST', path: '/reports/7', query: 'page=2', principal })
 * value.split('.').length // 4: 'v1', 'k1', the payload and the 43 characters of the MAC
 * ```
 */
export async function writeForwarded(keyId: string, key: CryptoKey, assertion: ForwardedAssertion): Promise<string> {
  const { audience, id, issuedAt, expiresAt, method, path, query, principal } = assertion
  const { issuer, subject, tenant, roles, credential } = principal
  const caller = { issuer, subject, tenant, roles, credential: { kind: credential.kind, id: credential.id, scopes: credential.scopes } }
  const payload = stringify({ audience, id, issuedAt, expiresAt, method, path, query, principal: caller })
  const signed = `${VERSION}.${keyId}.${toBase64Url(utf8Bytes(payload))}`
  const value = `${signed}.${toBase64Url(await mac(key, utf8Bytes(signed)))}`
  if (value.length > LONGEST_FORWARDED) {
    throw createTypeError(`identity: a forwarded principal must not be longer than ${LONGEST_FORWARDED} characters.`)
  }
  return value
}

/**
 * Reads the caller out of a payload's `principal`: an object with exactly the five members of a principal, whose credential has exactly a kind, an id and scopes.
 * The id of the key that signed becomes the credential's `via`, and the whole is held to the alphabets and bounds of a principal.
 *
 * @param value - The payload's member as parsed.
 * @param keyId - The id of the ring key whose MAC verified.
 * @returns The caller, checked and frozen, or `null`.
 */
function forwardedCaller(value: unknown, keyId: string): Principal | null {
  if (!isShaped(value, PRINCIPAL_MEMBERS) || !isShaped(value['credential'], CREDENTIAL_MEMBERS)) {
    return null
  }
  return checkPrincipal({ ...value, credential: { ...value['credential'], via: keyId } })
}

/**
 * Reads the payload of a value whose MAC has verified: a JSON object with exactly the members of the format, each by its rule.
 *
 * @param bytes - The decoded payload segment.
 * @param keyId - The id of the ring key whose MAC verified.
 * @returns The assertion with its caller checked, or `null` for a payload outside the format.
 */
function readAssertion(bytes: Uint8Array, keyId: string): ForwardedAssertion | null {
  const payload = readJsonObject(bytes)
  if (payload === null || !hasExactly(payload, PAYLOAD_MEMBERS)) {
    return null
  }
  const { audience, id, issuedAt, expiresAt, method, path: route, query } = payload
  const principal = forwardedCaller(payload['principal'], keyId)
  return isAudience(audience) &&
    matches(ID, id) &&
    isSafeInteger(issuedAt) &&
    isSafeInteger(expiresAt) &&
    isForwardedMethod(method) &&
    typeof route === 'string' &&
    route.startsWith('/') &&
    typeof query === 'string' &&
    principal !== null
    ? { audience, id, issuedAt: issuedAt as number, expiresAt: expiresAt as number, method, path: route, query, principal }
    : null
}

/**
 * Reads the value of a `Forwarded-Principal` header and holds it against one request, in a fixed order where the first check that fails decides the code:
 * the shape of the value (`forwarded-malformed`), a key the ring holds (`forwarded-key-unknown`), the MAC, before anything of the payload is parsed (`forwarded-signature`),
 * the payload's members and a lifetime above zero and within the longest accepted (`forwarded-malformed`), this service's audience (`forwarded-audience`),
 * the times with the clock tolerance (`forwarded-expired`), and the request's own method, path and query (`forwarded-target`).
 * What it cannot check is whether the value was presented before: that needs a store, and is left to the caller, who gets the id back for it.
 *
 * @param value - The header's value, which no compiler need have seen.
 * @param keys - The keys this service shares with its gateway, from {@link forwardedKeys}.
 * @param expected - This service's audience, the time, the tolerances and the request.
 * @returns The caller with `via` set, the assertion's id and its expiry, or the failure code.
 *
 * @example Reading the header of a request a gateway passed on
 * ```typescript
 * const reading = await readForwarded(request.headers['forwarded-principal'], keys, { audience: 'reports', now, clockSkewMs: 10000, maxLifetimeMs: 300000, request })
 * if (reading.ok === true) reading.principal.credential.via // 'k1': the key the gateway signed with
 * ```
 */
export async function readForwarded(
  value: unknown,
  keys: ForwardedKeys,
  expected: ForwardedExpectation
): Promise<ReadForwarded | RefusedForwarded> {
  const segments = typeof value === 'string' && value.length <= LONGEST_FORWARDED ? value.split('.') : []
  const [version, keyId, body, code] = segments
  const payload = fromBase64Url(body)
  const tag = fromBase64Url(code)
  if (
    segments.length !== 4 ||
    version !== VERSION ||
    !isKeyId(keyId) ||
    payload === null ||
    tag === null ||
    typeof code !== 'string' ||
    code.length !== MAC_CHARACTERS
  ) {
    return refused('forwarded-malformed')
  }
  const key = keys(keyId)
  if (key === null) {
    return refused('forwarded-key-unknown')
  }
  if (!(await macVerifies(await key, tag, utf8Bytes(`${version}.${keyId}.${body}`)))) {
    return refused('forwarded-signature')
  }
  const assertion = readAssertion(payload, keyId)
  const lifetime = assertion === null ? 0 : assertion.expiresAt - assertion.issuedAt
  if (assertion === null || lifetime <= 0 || lifetime > expected.maxLifetimeMs) {
    return refused('forwarded-malformed')
  }
  if (assertion.audience !== expected.audience) {
    return refused('forwarded-audience')
  }
  const { now, clockSkewMs, request } = expected
  if (assertion.issuedAt > now + clockSkewMs || now > assertion.expiresAt + clockSkewMs) {
    return refused('forwarded-expired')
  }
  if (assertion.method !== request.method || assertion.path !== request.path || assertion.query !== canonicalTarget(request.url)?.query) {
    return refused('forwarded-target')
  }
  return freeze({ ok: true, id: assertion.id, expiresAt: assertion.expiresAt, principal: assertion.principal })
}
