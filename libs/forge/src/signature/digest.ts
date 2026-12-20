/* lint-disable workspace/lib-require-jsdoc-example */
import { atob, createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { typeTag } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array, isView } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { byteStringOf } from './headers'

// note: The length of an HMAC-SHA-256, and of the random key both sides of a comparison are put through, in bytes.
const DIGEST_BYTES = 32

// note: The character codes of '0' and of 'a', from which a lower-case hexadecimal digit's value is counted.
const DIGIT_ZERO = 48
const LETTER_A = 97
const LETTER_A_VALUE = 10

/**
 * Answers the runtime's Web Crypto, read on each call so that loading a verifier never needs it.
 *
 * @returns The global `crypto`, with its `subtle`.
 * @throws {Error} Where the runtime has no `crypto.subtle`: a browser gives it only to a secure context.
 */
export function webCrypto(): Crypto {
  const crypto = globalThis.crypto as Partial<Crypto> | undefined
  if (crypto?.subtle === undefined) {
    throw createError(
      'Web Crypto is unavailable: this runtime has no crypto.subtle, which webhook verification needs; a browser gives it only to a secure context.'
    )
  }
  return crypto as Crypto
}

/**
 * Imports the bytes of a key for HMAC-SHA-256, to sign with and nothing else.
 *
 * @param key - The key's bytes, at least one.
 * @returns The key Web Crypto signs with.
 */
export function hmacKey(key: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return webCrypto().subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

/**
 * Signs bytes with HMAC-SHA-256.
 *
 * @param key - The key, from {@link hmacKey}.
 * @param data - The bytes, passed as the view they are and never as the buffer under them, which may hold other bytes.
 * @returns The 32 bytes of the digest.
 */
export async function hmacSha256(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return createUint8Array(await webCrypto().subtle.sign('HMAC', key, data))
}

/**
 * Decodes lower-case hexadecimal text that has already been checked for its shape.
 *
 * @param text - An even number of characters, each `0` to `9` or `a` to `f`.
 * @returns The bytes the text stands for.
 */
export function bytesOfHex(text: string): Uint8Array<ArrayBuffer> {
  const bytes = createUint8Array(text.length / 2)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = nibbleOf(text.charCodeAt(2 * index)) * 16 + nibbleOf(text.charCodeAt(2 * index + 1))
  }
  return bytes
}

/**
 * The value of one lower-case hexadecimal digit.
 *
 * @param code - The digit's character code.
 * @returns Its value, 0 to 15.
 */
function nibbleOf(code: number): number {
  return code >= LETTER_A ? code - LETTER_A + LETTER_A_VALUE : code - DIGIT_ZERO
}

/**
 * Decodes padded base64 text that has already been checked for its shape.
 *
 * @param text - Base64 in the standard alphabet, padded.
 * @returns The bytes the text stands for.
 */
export function bytesOfBase64(text: string): Uint8Array<ArrayBuffer> {
  // why: every character atob answers is a byte, so the text always has a byte string
  return byteStringOf(atob(text)) as Uint8Array<ArrayBuffer>
}

/**
 * Tells whether any of the provided values equals the expected one, without the time taken saying how much of either matched.
 *
 * Both sides are put through HMAC-SHA-256 under 32 random bytes drawn for this call, and the results are compared over all 32 bytes, so
 * neither a length nor a common prefix survives into what is compared. Every value is compared, with no early exit.
 *
 * @param expected - What a genuine delivery carries.
 * @param provided - What the request carried, each decoded.
 * @returns `true` when at least one provided value equals the expected one.
 */
export async function matchesAny(expected: Uint8Array<ArrayBuffer>, provided: readonly Uint8Array<ArrayBuffer>[]): Promise<boolean> {
  const random = await hmacKey(webCrypto().getRandomValues(createUint8Array(DIGEST_BYTES)))
  const sealed = await hmacSha256(random, expected)
  let matched = false
  for (const value of provided) {
    const candidate = await hmacSha256(random, value)
    let difference = 0
    for (let index = 0; index < DIGEST_BYTES; index++) {
      difference |= (sealed[index] as number) ^ (candidate[index] as number)
    }
    matched = matched || difference === 0
  }
  return matched
}

/**
 * Tells whether a receiver's secret can sign anything: a text with at least one character. Under an empty key anybody could sign.
 *
 * @param secret - What the caller passed to sign with.
 * @returns `true` for a non-empty text.
 */
export function isSecret(secret: unknown): secret is string {
  return typeof secret === 'string' && secret !== ''
}

/**
 * The UTF-8 encoding of a text.
 *
 * @param text - Any text, encoded as it is, with no normalisation.
 * @returns Its bytes.
 */
export function utf8Of(text: string): Uint8Array<ArrayBuffer> {
  return createTextEncoder().encode(text)
}

/**
 * Takes a delivery's body as the bytes Web Crypto signs: a text encoded as UTF-8, or a `Uint8Array` as the view it is.
 *
 * @param body - What the caller passed as the body.
 * @returns The bytes, or null for a value of another type, or a view on a shared buffer, which Web Crypto refuses to sign.
 */
export function bodyBytesOf(body: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof body === 'string') return utf8Of(body)
  // why: tagged rather than instanceof, so a Buffer and a Uint8Array of another realm are taken
  if (!isView(body) || typeTag(body) !== '[object Uint8Array]') return null
  return typeTag((body as Uint8Array).buffer) === '[object ArrayBuffer]' ? (body as Uint8Array<ArrayBuffer>) : null
}

/**
 * Tells whether a body was signed under a secret, given the hexadecimal digests a request carried: the scheme of GitHub, Forgejo and Forge.
 *
 * @param body - The body's bytes.
 * @param secret - The receiver's secret, whose UTF-8 encoding is the key.
 * @param provided - The digests, each 64 lower-case hexadecimal characters already checked for their shape.
 * @returns `true` when one of them is the HMAC-SHA-256 of the body under the secret.
 */
export async function signedWithHex(body: Uint8Array<ArrayBuffer>, secret: string, provided: readonly string[]): Promise<boolean> {
  // why: the body's digest is computed once, before any value is compared
  const digest = await hmacSha256(await hmacKey(utf8Of(secret)), body)
  return matchesAny(digest, provided.map(bytesOfHex))
}
