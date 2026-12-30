import type { HashAlgorithm } from './model'
import { createHash as _createHash } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isHashAlgorithm } from './is-hash-algorithm'

/**
 * Creates a cryptographic hash of the provided data.
 *
 * @param data - The string data to hash
 * @param algorithm - The hash algorithm to use (defaults to SHA-256)
 * @returns A promise that resolves to the hexadecimal hash string
 * @throws {Error} When the data is not a string, the algorithm is not a `HashAlgorithm`, or hashing fails
 *
 * @example Creating a hash
 * ```typescript
 * const hash = await createHash('secret-message')
 * // => '64-character hexadecimal string'
 * ```
 */
export async function createHash(data: string, algorithm: HashAlgorithm = 'SHA-256'): Promise<string> {
  if (typeof data !== 'string' || !isHashAlgorithm(algorithm)) throw createError('Error creating hash')
  return _createHash(algorithm).update(data).digest('hex')
}
