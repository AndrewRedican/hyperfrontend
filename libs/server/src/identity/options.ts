import type { ServiceClock } from '../service/clock'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isSerialisedOrigin } from '../service/origins'

// note: A name the tier logs or writes into a cookie or a store key: an authenticator, a cookie, a store prefix.
const NAME = /^[a-z][a-z0-9-]{0,31}$/

// note: The id of one key of a ring.
const KEY_ID = /^[a-z0-9][a-z0-9-]{0,15}$/

// note: Visible ASCII: what a path a browser is sent back to may hold.
const VISIBLE = /^[!-~]+$/

// note: Unix time in milliseconds has been above this since September 2001; a monotonic reading that starts at zero is below it for thirty years.
const WALL_CLOCK_FLOOR = 1000000000000

// note: The one line a clock is refused with, whatever was wrong with it.
const NO_WALL_CLOCK = '"clock.now()" must be Unix time in milliseconds.'

// note: The most origins a list may hold.
const MOST_ORIGINS = 32

// note: The most characters of a path a browser is sent back to.
const LONGEST_RETURN_PATH = 1024

/**
 * Tells whether a value is a name: what an authenticator shows in the log, a cookie is called without its prefix, a store key starts with.
 *
 * @param value - What an option was given as.
 * @returns `true` for a string matching `[a-z][a-z0-9-]{0,31}`.
 *
 * @example Judging a cookie name
 * ```typescript
 * isName('sign-in') // true
 * isName('Session') // false
 * isName('a'.repeat(33)) // false
 * ```
 */
export function isName(value: unknown): value is string {
  return typeof value === 'string' && NAME.test(value)
}

/**
 * Tells whether a value is the id of a ring key.
 *
 * @param value - The value offered as an id.
 * @returns `true` for a string matching `[a-z0-9][a-z0-9-]{0,15}`.
 *
 * @example Judging the id a sealed value names
 * ```typescript
 * isKeyId('k1') // true
 * isKeyId('2026-11') // true
 * isKeyId('K1') // false
 * ```
 */
export function isKeyId(value: unknown): value is string {
  return typeof value === 'string' && KEY_ID.test(value)
}

/**
 * Tells whether a value picks from a fixed set of values: an array of at least one entry, each one of the values and none listed twice.
 * The order is free. A repeat is refused because a list that names a value twice was most likely meant to name another.
 *
 * @param value - What an option was given as.
 * @param choices - The values an entry may be.
 * @returns `true` for a non-empty array of the values, each at most once; `false` for anything else, a hole included.
 *
 * @example Judging the algorithms an issuer accepts
 * ```typescript
 * isDistinctListOf(['ES256'], ['RS256', 'ES256']) // true
 * isDistinctListOf(['RS256', 'RS256'], ['RS256', 'ES256']) // false
 * isDistinctListOf(['HS256'], ['RS256', 'ES256']) // false
 * isDistinctListOf([], ['RS256', 'ES256']) // false
 * ```
 */
export function isDistinctListOf(value: unknown, choices: readonly unknown[]): boolean {
  if (!isArray(value) || value.length < 1) {
    return false
  }
  // how: spreading turns a hole into `undefined`, which is no choice, where a plain walk would skip it
  const entries: readonly unknown[] = [...value]
  return entries.every((entry, place) => choices.includes(entry) && entries.indexOf(entry) === place)
}

/**
 * Lists what is wrong with a list of origins: it must be an array of 1 to 32 entries, each an origin as a browser serialises it,
 * by the test the `cors` step uses, so the opaque origin `null` cannot be listed.
 *
 * @param option - The option in the words a caller wrote it.
 * @param value - What the option was given as.
 * @returns One line for a value that is no array of 1 to 32 entries, else one line per refused entry, a hole included.
 *
 * @example Listing an origin exactly as a browser sends it
 * ```typescript
 * originListProblems('origins', ['https://site.example']) // []
 * originListProblems('origins', ['https://site.example/', 'null'])
 * // ['"origins[0]" must be a serialised origin such as "https://site.example".', '"origins[1]" must be a serialised origin such as "https://site.example".']
 * originListProblems('origins', []) // ['"origins" must be an array of 1 to 32 serialised origins.']
 * ```
 */
export function originListProblems(option: string, value: unknown): string[] {
  if (!isArray(value) || value.length < 1 || value.length > MOST_ORIGINS) {
    return [`"${option}" must be an array of 1 to ${MOST_ORIGINS} serialised origins.`]
  }
  // how: spreading turns a hole into `undefined`, which is no origin, where a plain walk would skip it
  return [...value].flatMap((entry, index) =>
    isSerialisedOrigin(entry) ? [] : [`"${option}[${index}]" must be a serialised origin such as "https://site.example".`]
  )
}

/**
 * Tells whether a value is a path on this origin a browser may be sent to: 1 to 1024 visible ASCII characters that start with one slash,
 * with no backslash anywhere. A second slash or a backslash after the first slash would make a browser read a host out of it.
 *
 * @param value - The value offered as a path, from a request or from an option.
 * @returns `true` for a path that can only lead back to the origin that serves it.
 *
 * @example Telling a path from a way off the origin
 * ```typescript
 * isReturnPath('/reports?page=2') // true
 * isReturnPath('//evil.example') // false
 * isReturnPath('/\\evil.example') // false
 * isReturnPath('https://evil.example/') // false
 * ```
 */
export function isReturnPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= LONGEST_RETURN_PATH &&
    VISIBLE.test(value) &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
  )
}

/**
 * Lists what is wrong with a clock the tier is to read absolute times from. It calls `now()` once:
 * token expiry, session times and forwarded assertions cross processes and restarts, so a scale that only serves differences is refused.
 *
 * @param clock - The clock a constructor was handed, or the system clock.
 * @returns No line for a clock whose reading is a finite number of at least 1,000,000,000,000, else the one line that says what it must be.
 *
 * @example Refusing a monotonic clock
 * ```typescript
 * clockProblems({ now: () => performance.now(), setTimeout, clearTimeout }) // ['"clock.now()" must be Unix time in milliseconds.']
 * clockProblems({ now: () => Date.now(), setTimeout, clearTimeout }) // []
 * ```
 */
export function clockProblems(clock: unknown): string[] {
  try {
    const reading: unknown = (clock as ServiceClock).now()
    return isFinite(reading) && (reading as number) >= WALL_CLOCK_FLOOR ? [] : [NO_WALL_CLOCK]
  } catch {
    // why: a clock that throws, or a value that is no clock at all, gives no time, and its error is not the caller's to read
    return [NO_WALL_CLOCK]
  }
}
