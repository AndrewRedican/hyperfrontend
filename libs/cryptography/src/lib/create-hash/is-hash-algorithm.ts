import type { HashAlgorithm } from './model'

/** The algorithms `createHash` accepts on every platform, the members of `HashAlgorithm`. */
const HASH_ALGORITHMS: readonly string[] = ['SHA-256', 'SHA-384', 'SHA-512']

/**
 * Whether a value names an algorithm `createHash` accepts, so each platform refuses the same
 * others, whatever its own crypto library could compute.
 *
 * @param algorithm - The algorithm asked for
 * @returns True for a member of `HashAlgorithm`
 *
 * @example Telling an accepted algorithm from another
 * ```typescript
 * isHashAlgorithm('SHA-384') // => true
 * isHashAlgorithm('MD5') // => false
 * ```
 */
export function isHashAlgorithm(algorithm: unknown): algorithm is HashAlgorithm {
  return typeof algorithm === 'string' && HASH_ALGORITHMS.includes(algorithm)
}
