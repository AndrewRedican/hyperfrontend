import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { assertByteLength } from './assert-byte-length'

/** The most bytes Web Crypto's `getRandomValues` fills in one call. */
const WEB_CRYPTO_QUOTA = 65_536

/**
 * Generates cryptographically secure random values.
 *
 * @param byteLength - The number of random bytes to generate, a whole number from 1 to 2³¹ − 1
 * @returns A Uint8Array containing the random bytes
 * @throws {Error} When byteLength is not provided or is zero
 * @throws {RangeError} When byteLength is not a whole number from 1 to 2³¹ − 1
 *
 * @example Generating random bytes
 * ```typescript
 * const randomBytes = getRandomValues(16)
 * // => Uint8Array(16) with cryptographically secure random values
 * ```
 */
export function getRandomValues(byteLength: number): Uint8Array<ArrayBuffer> {
  assertByteLength(byteLength)
  const bytes = createUint8Array(byteLength)
  // why: Web Crypto refuses more than 65,536 bytes a call, which node:crypto does not, so a longer request is filled a quota at a time to give every platform the same range
  for (let offset = 0; offset < byteLength; offset += WEB_CRYPTO_QUOTA) {
    globalThis.crypto.getRandomValues(bytes.subarray(offset, min(offset + WEB_CRYPTO_QUOTA, byteLength)))
  }
  return bytes
}
