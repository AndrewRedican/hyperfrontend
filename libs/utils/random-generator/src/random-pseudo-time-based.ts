import { randomPseudo } from './random-pseudo'

/**
 * Hashes a date to a pseudo-random number at or above 0 and below 1.
 *
 * The hash is `randomPseudo` over the date's millisecond timestamp, so any two distinct
 * instants give different values. For a value that holds for a whole day or hour, truncate
 * the date to that window before passing it in.
 *
 * @param seedTime - The date to hash.
 * @returns A pseudo-random number between 0 and 1.
 *
 * @example Reproducible randomness for a specific timestamp
 * ```typescript
 * const releaseDate = new Date('2024-03-15T10:30:00Z')
 *
 * // Same date always produces the same result
 * const value1 = randomPseudoTimeBased(releaseDate)
 * const value2 = randomPseudoTimeBased(releaseDate)
 * // value1 === value2 (deterministic)
 * ```
 *
 * @example One value per day
 * ```typescript
 * const today = new Date()
 * today.setUTCHours(0, 0, 0, 0)
 * const dailyVariation = randomPseudoTimeBased(today)
 * // => the same value all day, a new one tomorrow
 * ```
 */
export function randomPseudoTimeBased(seedTime: Date): number {
  return randomPseudo(seedTime.getTime())
}
