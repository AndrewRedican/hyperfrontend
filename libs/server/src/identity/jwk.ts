import type { EcVerifyJwk, RsaVerifyJwk } from './crypto'
import type { TokenAlgorithm } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { importVerifyKey } from './crypto'
import { fromBase64Url, toBase64Url } from './encoding'
import { isToken } from './principal'

/** One public key of a provider's key set that passed every rule and was imported: what a signature is verified with. */
export interface VerifyKey {
  /** The id the set gives the key, or `undefined` for a key without one. */
  readonly kid: string | undefined
  /** The one algorithm the key verifies: `RS256` for an RSA key, `ES256` for a P-256 key. */
  readonly algorithm: TokenAlgorithm
  /** The imported key: not extractable, and good for verifying only. */
  readonly key: CryptoKey
}

// note: Members only a private or a symmetric key has. An entry with any of them is not a public key and is never handed to the runtime.
const PRIVATE_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'])

// note: The bounds of an RSA modulus in bytes, 2048 to 4096 bits, and the most bytes of a public exponent.
const SHORTEST_MODULUS = 256
const LONGEST_MODULUS = 512
const LONGEST_EXPONENT = 8

// note: The length of one coordinate of a P-256 point, in bytes.
const COORDINATE_BYTES = 32

// note: The most characters of a key id.
const LONGEST_KID = 256

/**
 * Reads a member that holds an unsigned integer: canonical base64url, with leading zero bytes dropped.
 * The standard forbids those bytes and some serialisers write them all the same; a key skipped for them would be an outage that names no cause.
 *
 * @param value - The member as parsed.
 * @returns The bytes of the number without leading zeros, or `null` for a value that is not canonical base64url.
 */
function unsignedBytes(value: unknown): Uint8Array | null {
  const bytes = fromBase64Url(value)
  if (bytes === null) {
    return null
  }
  const first = bytes.findIndex((byte) => byte !== 0)
  return bytes.subarray(first === -1 ? bytes.length : first)
}

/**
 * Tells whether the number some bytes hold is odd.
 *
 * @param bytes - The bytes of an unsigned integer, most significant first.
 * @returns `true` when the lowest bit of the last byte is set; an empty number is not odd.
 */
function isOdd(bytes: Uint8Array): boolean {
  return bytes.length > 0 && ((bytes[bytes.length - 1] as number) & 1) === 1
}

/**
 * Reads the modulus and the exponent of an RSA entry: a modulus of 256 to 512 bytes that is odd, and an exponent of 1 to 8 bytes that is odd and at least 3.
 * Under an exponent of 1 a signature equal to the padded digest verifies for every token, and the runtime imports such a key, so the exponent is judged here.
 *
 * @param entry - The entry of a key set.
 * @returns The two members, written again without leading zeros, or `null` for a key outside the rule.
 */
function rsaMembers(entry: Readonly<Record<string, unknown>>): RsaVerifyJwk | null {
  const n = unsignedBytes(entry['n'])
  const e = unsignedBytes(entry['e'])
  const sound =
    n !== null &&
    e !== null &&
    n.length >= SHORTEST_MODULUS &&
    n.length <= LONGEST_MODULUS &&
    isOdd(n) &&
    e.length <= LONGEST_EXPONENT &&
    isOdd(e) &&
    (e.length > 1 || (e[0] as number) >= 3)
  return sound ? { kty: 'RSA', n: toBase64Url(n), e: toBase64Url(e) } : null
}

/**
 * Reads the point of an elliptic-curve entry: `crv` exactly `P-256` and two coordinates of exactly 32 bytes each.
 * A runtime may ignore `crv` and import a P-256 point whatever the entry calls its curve, so the label and the lengths are judged here.
 *
 * @param entry - The entry of a key set.
 * @returns The curve and the two coordinates, or `null` for a key outside the rule.
 */
function ecMembers(entry: Readonly<Record<string, unknown>>): EcVerifyJwk | null {
  const { crv, x, y } = entry
  return crv === 'P-256' && fromBase64Url(x)?.length === COORDINATE_BYTES && fromBase64Url(y)?.length === COORDINATE_BYTES
    ? { kty: 'EC', crv, x: x as string, y: y as string }
    : null
}

/**
 * Tells whether an entry says nothing against being used as a public key that verifies signatures of one algorithm.
 *
 * @param entry - The entry of a key set.
 * @param algorithm - The algorithm of the entry's key type.
 * @returns `true` when the entry has no private member, `use` is absent or `sig`, `key_ops` is absent or holds `verify`, `alg` is absent or the algorithm, and `kid` is absent or a key id.
 */
function isVerifyingEntry(entry: Readonly<Record<string, unknown>>, algorithm: TokenAlgorithm): boolean {
  const { use, key_ops: operations, alg, kid } = entry
  return (
    PRIVATE_MEMBERS.every((member) => entry[member] === undefined) &&
    (use === undefined || use === 'sig') &&
    (operations === undefined || (isArray(operations) && operations.includes('verify'))) &&
    (alg === undefined || alg === algorithm) &&
    (kid === undefined || isToken(kid, LONGEST_KID))
  )
}

/**
 * Reads one entry of a provider's key set and imports it, or skips it. A key set is the provider's word and a runtime's own import is laxer than that word deserves,
 * so every rule is judged here first: an RSA key of 2048 to 4096 bits with an odd modulus and an odd exponent of at least 3, or a point labelled `P-256` with coordinates of 32 bytes;
 * no private member; `use`, `key_ops` and `alg` either absent or naming signature verification with the algorithm of the key's type; a `kid` that is absent or a key id.
 * The runtime is handed only the members checked, built anew, never the entry as received. Leading zero bytes of a modulus or an exponent are dropped, not refused.
 *
 * @param entry - One entry of a key set's `keys`, as parsed.
 * @returns The imported key with its id and its algorithm, or `null` for an entry that is skipped, an import the runtime refuses included.
 *
 * @example Keeping a signing key and skipping an encryption key
 * ```typescript
 * await readVerifyKey({ kty: 'EC', crv: 'P-256', x, y, kid: 'a1', use: 'sig' }) // { kid: 'a1', algorithm: 'ES256', key }
 * await readVerifyKey({ kty: 'RSA', n, e: 'AQAB', kid: 'enc-1', use: 'enc' }) // null
 * await readVerifyKey({ kty: 'RSA', n, e: 'AQ', kid: 'r1' }) // null: under an exponent of 1 every signature would verify
 * ```
 */
export async function readVerifyKey(entry: unknown): Promise<VerifyKey | null> {
  if (typeof entry !== 'object' || entry === null || isArray(entry)) {
    return null
  }
  const given = entry as Readonly<Record<string, unknown>>
  const algorithm: TokenAlgorithm = given['kty'] === 'EC' ? 'ES256' : 'RS256'
  const members = given['kty'] === 'RSA' ? rsaMembers(given) : given['kty'] === 'EC' ? ecMembers(given) : null
  if (members === null || !isVerifyingEntry(given, algorithm)) {
    return null
  }
  const key = await importVerifyKey(members)
  return key === null ? null : freeze({ kid: given['kid'] as string | undefined, algorithm, key })
}
