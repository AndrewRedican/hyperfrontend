import type { KeyObject } from 'node:crypto'
import type { EcVerifyJwk, RsaVerifyJwk, VerifyJwk } from '../crypto'
import { createECDH, createHash, createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A key pair for specs: the private half as a key object to sign with, the public half as the members a key set publishes. */
export interface TestKeyPair<Jwk extends VerifyJwk = VerifyJwk> {
  /** The private key, for `tokens.ts` to sign with. It exists in memory only. */
  readonly privateKey: KeyObject
  /** The public key: `kty` and the members that make the key, with no `kid`, `use` or `alg`. */
  readonly jwk: Jwk
}

// note: One RSA pair per size and spec process: an RSA key cannot be derived from a label without a seeded prime search, and generating one takes a while.
const generated: Partial<Record<number, TestKeyPair<RsaVerifyJwk>>> = {}

/**
 * Derives a P-256 key pair from a label: the private scalar is the SHA-256 of the label and the public point is computed from it.
 * The same label gives the same pair in every run, and no key is written anywhere.
 *
 * @param label - Any text; two labels give two pairs.
 * @returns The private key object and the public members, frozen.
 *
 * @example Making the key a stand-in issuer signs with
 * ```typescript
 * const issuerKey = ecPair('issuer-a')
 * const token = signToken({ alg: 'ES256', kid: 'a1' }, { iss: 'https://issuer.example', sub: 'u-1' }, issuerKey.privateKey)
 * const keys = keySet([{ kid: 'a1', pair: issuerKey }])
 * ```
 */
export function ecPair(label: string): TestKeyPair<EcVerifyJwk> {
  const scalar = createHash('sha256').update(label).digest()
  const curve = createECDH('prime256v1')
  curve.setPrivateKey(scalar)
  // how: an uncompressed point is one marker byte followed by two coordinates of 32 bytes
  const point = curve.getPublicKey()
  const jwk: EcVerifyJwk = freeze({
    kty: 'EC',
    crv: 'P-256',
    x: point.subarray(1, 33).toString('base64url'),
    y: point.subarray(33, 65).toString('base64url'),
  })
  return freeze({ privateKey: createPrivateKey({ key: { ...jwk, d: scalar.toString('base64url') }, format: 'jwk' }), jwk })
}

/**
 * Generates an RSA pair of a size once per spec process and hands the same one back afterwards.
 *
 * @param bits - The length of the modulus.
 * @returns The private key object and the public modulus and exponent, frozen.
 */
function rsaPairOf(bits: number): TestKeyPair<RsaVerifyJwk> {
  const known = generated[bits]
  if (known !== undefined) {
    return known
  }
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: bits })
  const { n, e } = publicKey.export({ format: 'jwk' }) as Record<string, string>
  const pair: TestKeyPair<RsaVerifyJwk> = freeze({ privateKey, jwk: freeze({ kty: 'RSA', n: n as string, e: e as string }) })
  generated[bits] = pair
  return pair
}

/**
 * The one RSA pair of 2048 bits a spec process uses, generated on first use. No spec asserts on its bytes, only on verdicts.
 *
 * @returns The same 2048-bit pair on every call of one process.
 *
 * @example Signing an RS256 token
 * ```typescript
 * const token = signToken({ alg: 'RS256', kid: 'r1' }, claims, rsaPair().privateKey)
 * ```
 */
export function rsaPair(): TestKeyPair<RsaVerifyJwk> {
  return rsaPairOf(2048)
}

/**
 * An RSA pair of 1024 bits, generated on first use: a key the tier must refuse although the platform imports it.
 *
 * @returns The same 1024-bit pair on every call of one process.
 *
 * @example Offering a key that is too short
 * ```typescript
 * const keys = keySet([{ kid: 'weak', pair: weakRsaPair() }])
 * ```
 */
export function weakRsaPair(): TestKeyPair<RsaVerifyJwk> {
  return rsaPairOf(1024)
}
