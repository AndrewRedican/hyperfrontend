import { createError, createRangeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** The most bytes one call draws: the largest length `node:crypto` accepts, and so the bound every platform keeps. */
export const MAX_BYTE_LENGTH = 2_147_483_647

/**
 * Checks the length `getRandomValues` is asked for, the same way on every platform.
 *
 * @param byteLength - The number of random bytes asked for
 * @throws {Error} When byteLength is not provided or is zero
 * @throws {RangeError} When byteLength is not a whole number from 1 to 2³¹ − 1
 *
 * @example Lengths that pass and lengths that throw
 * ```typescript
 * assertByteLength(32) // passes
 * assertByteLength(0) // throws Error: Cannot generate random values without a byte length.
 * assertByteLength(1.5) // throws RangeError
 * ```
 */
export function assertByteLength(byteLength: number): void {
  if (!byteLength) {
    throw createError('Cannot generate random values without a byte length.')
  }
  if (typeof byteLength !== 'number' || !isInteger(byteLength) || byteLength < 1 || byteLength > MAX_BYTE_LENGTH) {
    throw createRangeError(`The byte length must be a whole number from 1 to ${MAX_BYTE_LENGTH}, not ${String(byteLength)}.`)
  }
}
