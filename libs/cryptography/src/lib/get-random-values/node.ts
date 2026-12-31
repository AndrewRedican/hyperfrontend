import { randomBytes } from 'node:crypto'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { assertByteLength } from './assert-byte-length'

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
  return createUint8Array(randomBytes(byteLength))
}
