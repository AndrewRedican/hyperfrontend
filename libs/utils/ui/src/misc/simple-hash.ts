import { imul } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The number of distinct six-character base-36 strings, 36 to the power of 6. */
const SIX_BASE36_DIGITS = 2_176_782_336

/**
 * Generates a short, deterministic hash from a string.
 * Not cryptographic: use it to derive compact keys, not to protect anything.
 *
 * @param input - The string to hash
 * @returns Six characters from `0-9` and `a-z`
 *
 * @example Generating simple hash
 * ```typescript
 * simpleHash('user-1')
 * // => 'x69b70'
 *
 * simpleHash('user-2')
 * // => 'e3z26p'
 * ```
 */
export function simpleHash(input: string): string {
  // how: FNV-1a over UTF-16 code units, then the murmur3 finaliser so a change in the last character reaches every bit.
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash = imul(hash ^ input.charCodeAt(i), 0x01000193)
  }
  hash = imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  hash = (hash ^ (hash >>> 16)) >>> 0
  return (hash % SIX_BASE36_DIGITS).toString(36).padStart(6, '0')
}
