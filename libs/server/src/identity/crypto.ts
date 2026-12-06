import { createHash, timingSafeEqual } from 'node:crypto'
import { expandKey, getRandomValues, open, seal, subtle } from '@hyperfrontend/cryptography/node'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { toBase64Url, utf8Bytes } from './encoding'

/** The members of an RSA public key the runtime is handed, each already checked by the caller. */
export interface RsaVerifyJwk {
  /** Marks an RSA key. */
  readonly kty: 'RSA'
  /** The modulus, canonical base64url without a leading zero byte. */
  readonly n: string
  /** The public exponent, canonical base64url without a leading zero byte. */
  readonly e: string
}

/** The members of a P-256 public key the runtime is handed, each already checked by the caller. */
export interface EcVerifyJwk {
  /** Marks an elliptic-curve key. */
  readonly kty: 'EC'
  /** The one curve the tier verifies on. */
  readonly crv: 'P-256'
  /** The first coordinate of the public point, canonical base64url of 32 bytes. */
  readonly x: string
  /** The second coordinate of the public point, canonical base64url of 32 bytes. */
  readonly y: string
}

/** A public key whose members the tier checked itself, since a runtime's own import is laxer than a key set deserves. */
export type VerifyJwk = RsaVerifyJwk | EcVerifyJwk

// note: An id the tier makes is 16 random bytes, which base64url writes in 22 characters.
const ID_BYTES = 16
const RANDOM_ID = /^[A-Za-z0-9_-]{22}$/

/**
 * Digests bytes, or the UTF-8 bytes of a text, with SHA-256.
 *
 * @param data - What to digest.
 * @returns The 32 bytes of the digest, as a buffer a caller writes in whichever encoding it needs.
 *
 * @example Looking a token up by its digest
 * ```typescript
 * sha256('abc').toString('hex') // 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
 * ```
 */
export function sha256(data: string | Uint8Array): Buffer {
  return createHash('sha256').update(data).digest()
}

/**
 * Compares two values by their SHA-256 digests in constant time, so the comparison leaks neither where they differ nor how long they are.
 *
 * @param left - One value, as text or as bytes.
 * @param right - The other.
 * @returns `true` when both digest to the same bytes.
 *
 * @example Comparing the state a provider sent back with the one sealed in the flow
 * ```typescript
 * digestEquals(request.query.get('state') ?? '', flow.st) // true only for the same text
 * ```
 */
export function digestEquals(left: string | Uint8Array, right: string | Uint8Array): boolean {
  return timingSafeEqual(sha256(left), sha256(right))
}

/**
 * Draws random bytes from the platform's generator: the default of the tier's injectable source.
 *
 * @param length - How many bytes to draw, at least 1.
 * @returns As many fresh random bytes as were asked for.
 *
 * @example Drawing the salt of a sealed cookie
 * ```typescript
 * randomBytes(16).length // 16
 * ```
 */
export function randomBytes(length: number): Uint8Array {
  return getRandomValues(length)
}

/**
 * Makes an id: 16 bytes from a source of random bytes, written as 22 characters of base64url.
 * It is the one shape of a session's id, of a flow's id, state and nonce, and of a forwarded assertion's id.
 *
 * @param draw - Where the bytes come from, which is asked once, for 16.
 * @returns The 22 characters, different with every call of a random source.
 *
 * @example Naming a new session
 * ```typescript
 * randomId(randomBytes).length // 22
 * ```
 */
export function randomId(draw: (length: number) => Uint8Array): string {
  return toBase64Url(draw(ID_BYTES))
}

/**
 * Tells whether a value has the shape of an id {@link randomId} makes.
 *
 * @param value - The value offered as an id, which no compiler need have seen.
 * @returns `true` for a string of 22 characters of the base64url alphabet.
 *
 * @example Judging the id a sealed session carries
 * ```typescript
 * isRandomId(randomId(randomBytes)) // true
 * isRandomId('u-1') // false
 * ```
 */
export function isRandomId(value: unknown): value is string {
  return typeof value === 'string' && RANDOM_ID.test(value)
}

/**
 * Derives the AES-256-GCM key a value is sealed under: HKDF-SHA-256 over a ring secret, a salt and a purpose. The key is not extractable.
 *
 * @param secret - The ring secret, as input key material.
 * @param salt - The salt, random per sealed value.
 * @param info - The purpose the key is bound to, as ASCII text.
 * @returns The key, good for sealing and for opening.
 *
 * @example Deriving the key of one cookie
 * ```typescript
 * const key = await sealingKey(ring.reveal('k1') as Uint8Array, salt, 'hyperfrontend/identity/v1/seal')
 * ```
 */
export function sealingKey(secret: Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> {
  return expandKey(secret, salt, utf8Bytes(info), ['encrypt', 'decrypt'])
}

/**
 * Derives an HMAC-SHA-256 key of 256 bits: HKDF-SHA-256 over a ring secret, a salt and a purpose. The key is not extractable.
 *
 * @param secret - The ring secret, as input key material.
 * @param salt - The salt; it may be empty for a key that is derived once and kept.
 * @param info - The purpose the key is bound to, as ASCII text.
 * @returns The key, good for signing and for verifying.
 *
 * @example Deriving the key a gateway and one service share
 * ```typescript
 * const key = await macKey(ring.reveal('k1') as Uint8Array, new Uint8Array(0), 'hyperfrontend/identity/v1/forwarded/reports')
 * ```
 */
export async function macKey(secret: Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> {
  const material = await subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveKey'])
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: utf8Bytes(info) as BufferSource },
    material,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify']
  )
}

/**
 * Computes the HMAC-SHA-256 of bytes.
 *
 * @param key - A key from {@link macKey}.
 * @param data - The bytes the code covers.
 * @returns The 32 bytes of the code.
 *
 * @example Signing a forwarded principal
 * ```typescript
 * const code = await mac(key, utf8Bytes('v1.k1.eyJhdWRpZW5jZSI6InJlcG9ydHMifQ'))
 * ```
 */
export async function mac(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  return createUint8Array(await subtle.sign('HMAC', key, data as BufferSource))
}

/**
 * Checks an HMAC-SHA-256 in constant time. Whatever the platform throws counts as a code that does not verify.
 *
 * @param key - A key from {@link macKey}.
 * @param code - The code that came with the bytes.
 * @param data - The bytes the code should cover.
 * @returns `true` only when the code is the key's own over exactly these bytes.
 *
 * @example Refusing a changed byte
 * ```typescript
 * await macVerifies(key, await mac(key, utf8Bytes('v1.k1.e30')), utf8Bytes('v1.k1.e30')) // true
 * await macVerifies(key, await mac(key, utf8Bytes('v1.k1.e30')), utf8Bytes('v1.k2.e30')) // false
 * ```
 */
export async function macVerifies(key: CryptoKey, code: Uint8Array, data: Uint8Array): Promise<boolean> {
  try {
    return await subtle.verify('HMAC', key, code as BufferSource, data as BufferSource)
  } catch {
    // why: nothing is read from a platform error, whose type differs between Node.js versions
    return false
  }
}

/**
 * Seals a payload with AES-256-GCM under a key, a nonce and data the tag also covers.
 *
 * @param key - A key from {@link sealingKey}.
 * @param nonce - 12 bytes, never used twice under one key.
 * @param bound - Data that is not secret and must not change: it is authenticated, not encrypted.
 * @param payload - The bytes to encrypt, at least one.
 * @returns The ciphertext followed by its 16-byte tag.
 *
 * @example Sealing a session
 * ```typescript
 * const body = await sealBytes(key, nonce, bound, utf8Bytes('{"sid":"..."}'))
 * ```
 */
export function sealBytes(key: CryptoKey, nonce: Uint8Array, bound: Uint8Array, payload: Uint8Array): Promise<Uint8Array> {
  return seal(key, nonce, bound, payload)
}

/**
 * Opens what {@link sealBytes} made. A wrong key, nonce, bound data, ciphertext or tag all fail alike, and nothing says which.
 *
 * @param key - A key from {@link sealingKey}.
 * @param nonce - The 12 bytes the payload was sealed with.
 * @param bound - The data the tag covers.
 * @param sealed - The ciphertext followed by its tag.
 * @returns The payload, or `null` when it does not open.
 *
 * @example Opening a cookie under another name
 * ```typescript
 * await openBytes(key, nonce, bound, body) // the payload
 * await openBytes(key, nonce, otherBound, body) // null
 * ```
 */
export async function openBytes(key: CryptoKey, nonce: Uint8Array, bound: Uint8Array, sealed: Uint8Array): Promise<Uint8Array | null> {
  try {
    return await open(key, nonce, bound, sealed)
  } catch {
    // why: the library throws one fixed error for every failure, and the tier reads nothing from it
    return null
  }
}

/**
 * Imports a public key for verification from members the caller checked, and only from those: the object handed to the runtime is built here,
 * so no other member of a key set's entry ever reaches it. The key is not extractable and can only verify.
 *
 * @param jwk - The checked members of an RSA or a P-256 public key.
 * @returns The key, or `null` when the runtime refuses it, for example a point that is not on the curve.
 *
 * @example Importing a key of a provider's key set
 * ```typescript
 * const key = await importVerifyKey({ kty: 'EC', crv: 'P-256', x: entry.x, y: entry.y })
 * ```
 */
export async function importVerifyKey(jwk: VerifyJwk): Promise<CryptoKey | null> {
  try {
    return jwk.kty === 'RSA'
      ? await subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
      : await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
          'verify',
        ])
  } catch {
    // why: an import that throws anything skips the key, and what it throws differs between Node.js versions
    return null
  }
}

/**
 * Verifies an RS256 or an ES256 signature, by the kind of key it is given: RSASSA-PKCS1-v1_5 with SHA-256 for an RSA key,
 * ECDSA with SHA-256 over a signature of two 32-byte integers for a P-256 key. Whatever the platform throws counts as a signature that does not verify.
 *
 * @param key - A key from {@link importVerifyKey}.
 * @param signature - The signature bytes, as a compact JWS carries them.
 * @param data - The bytes the signature should cover.
 * @returns `true` only when the signature is the key's own over exactly these bytes.
 *
 * @example Verifying the signing input of a token
 * ```typescript
 * await signatureVerifies(key, fromBase64Url(signature) as Uint8Array, utf8Bytes(`${header}.${payload}`))
 * ```
 */
export async function signatureVerifies(key: CryptoKey, signature: Uint8Array, data: Uint8Array): Promise<boolean> {
  try {
    return await subtle.verify(
      key.algorithm.name === 'ECDSA' ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5',
      key,
      signature as BufferSource,
      data as BufferSource
    )
  } catch {
    // why: nothing is read from a platform error, whose type differs between Node.js versions
    return false
  }
}
