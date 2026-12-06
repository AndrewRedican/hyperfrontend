import type { ServiceClock } from '../service/clock'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isFinite, isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isSerialisedOrigin } from '../service/cors'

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

// note: A name that reads as an identifier may be quoted in a line; any other key is text a caller supplied and never is.
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/

// note: The most unknown names of one object that get a line each; the rest are counted.
const MOST_UNKNOWN = 8

/**
 * Throws the one error of a construction check when the check found anything.
 * The first line names the function; each further line is one problem, in the order given, and none holds a value that was given.
 *
 * @param name - The function whose arguments were checked, as a caller writes it.
 * @param problems - One sentence per problem, each starting with the option in double quotes.
 * @throws {TypeError} `Invalid <name> options:` and one indented line per problem, when there is at least one.
 *
 * @example Refusing two options at once
 * ```typescript
 * refuseOptions('createSessions', ['"sameSite" must be "lax" or "strict".', '"store.compareAndSet" must be a function.'])
 * // throws TypeError: Invalid createSessions options:
 * //   - "sameSite" must be "lax" or "strict".
 * //   - "store.compareAndSet" must be a function.
 * refuseOptions('createSessions', []) // returns
 * ```
 */
export function refuseOptions(name: string, problems: readonly string[]): void {
  if (problems.length > 0) {
    throw createTypeError([`Invalid ${name} options:`, ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  }
}

/**
 * Lists the members of an options object that are no option: every own enumerable name the object has beyond the known ones, whatever it is set to, `undefined` included.
 * A mistyped name would otherwise leave the option it was meant for at its default, without a word. The first eight get a line each, in the order the object lists them, and the rest are counted.
 * A line holds the name only when it reads as an identifier of at most 64 characters, since a key is text a caller supplied, and never the value.
 *
 * @param given - The object as given, already known to be an object.
 * @param known - The names the object may have.
 * @param within - The option the object was given under, such as `keySets` or `issuers[0]`; none for the options themselves.
 * @returns One line per unknown name, then one that counts those past the eighth.
 *
 * @example Refusing a name written in another case
 * ```typescript
 * unknownOptionProblems({ keys, absoluteMS: 3600000 }, ['keys', 'absoluteMs']) // ['"absoluteMS" is not an option.']
 * unknownOptionProblems({ coolDownMs: 1000 }, ['cooldownMs'], 'keySets') // ['"keySets.coolDownMs" is not an option.']
 * unknownOptionProblems({ 'not a name': 1 }, []) // ['an option with a name that is no identifier is not an option.']
 * ```
 */
export function unknownOptionProblems(given: Readonly<Record<string, unknown>>, known: readonly string[], within?: string): string[] {
  const unknown = keys(given).filter((name) => !known.includes(name))
  const [path, where] = within === undefined ? ['', ''] : [`${within}.`, ` of "${within}"`]
  return [
    ...unknown
      .slice(0, MOST_UNKNOWN)
      .map((name) =>
        IDENTIFIER.test(name)
          ? `"${path}${name}" is not an option.`
          : `an option${where} with a name that is no identifier is not an option.`
      ),
    ...(unknown.length > MOST_UNKNOWN ? [`and ${unknown.length - MOST_UNKNOWN} more${where}.`] : []),
  ]
}

/**
 * Runs the construction check of a function that takes an options object. A value that is no object is refused by itself,
 * with the single line `"options" must be an object.`, so the check proper only ever reads members of an object.
 * A member the function does not know is a problem as well: its lines come last, after those of the check.
 *
 * @param name - The function whose options are checked, as a caller writes it.
 * @param options - The options as given, which no compiler need have seen.
 * @param known - The names of the options the function has.
 * @param check - Lists what is wrong with the members, in the order the function's documentation states.
 * @throws {TypeError} `Invalid <name> options:` and one indented line per problem.
 *
 * @example Checking the options of a constructor
 * ```typescript
 * const realmProblems = (given) => (isName(given['realm']) ? [] : ['"realm" must be 1 to 32 characters of a-z, 0-9 and "-".'])
 * checkOptions('serviceKey', { realm: 'reports', Realm: 'reports' }, ['realm'], realmProblems)
 * // throws TypeError: Invalid serviceKey options:
 * //   - "Realm" is not an option.
 * checkOptions('serviceKey', undefined, ['realm'], realmProblems)
 * // throws TypeError: Invalid serviceKey options:
 * //   - "options" must be an object.
 * ```
 */
export function checkOptions(
  name: string,
  options: unknown,
  known: readonly string[],
  check: (given: Record<string, unknown>) => readonly string[]
): void {
  refuseOptions(
    name,
    typeof options === 'object' && options !== null && !isArray(options)
      ? [...check(options as Record<string, unknown>), ...unknownOptionProblems(options as Record<string, unknown>, known)]
      : ['"options" must be an object.']
  )
}

/**
 * Tells whether a value is a whole number inside a range.
 *
 * @param value - What an option was given as.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns `true` for an integer from `lowest` to `highest`, both included.
 *
 * @example Judging a lifetime
 * ```typescript
 * isIntegerBetween(60000, 60000, 3600000) // true
 * isIntegerBetween(59999.5, 60000, 3600000) // false
 * isIntegerBetween('60000', 60000, 3600000) // false
 * ```
 */
export function isIntegerBetween(value: unknown, lowest: number, highest: number): value is number {
  return isInteger(value) && (value as number) >= lowest && (value as number) <= highest
}

/**
 * Lists what is wrong with an option that must be a whole number inside a fixed range.
 *
 * @param option - The option in the words a caller wrote it, by its path.
 * @param value - What the option was given as.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns No line for a number in range, else the one line that names the option and both bounds.
 *
 * @example Wording a number out of range
 * ```typescript
 * integerProblems('clockSkewMs', 300001, 0, 300000) // ['"clockSkewMs" must be an integer between 0 and 300000.']
 * integerProblems('clockSkewMs', 60000, 0, 300000) // []
 * ```
 */
export function integerProblems(option: string, value: unknown, lowest: number, highest: number): string[] {
  return isIntegerBetween(value, lowest, highest) ? [] : [`"${option}" must be an integer between ${lowest} and ${highest}.`]
}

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
