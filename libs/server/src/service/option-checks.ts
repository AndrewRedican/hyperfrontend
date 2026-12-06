import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: A name that reads as an identifier may be quoted in a line; any other key is text a caller supplied and never is.
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/

// note: The most unknown names of one object that get a line each; the rest are counted.
const MOST_UNKNOWN = 8

/**
 * Throws the one error of a construction check when the check found anything.
 * The first line names the function; each further line is one problem, in the order given, and none holds a value that was given.
 *
 * @param name - The function whose arguments were checked, as a caller writes it.
 * @param problems - One sentence per problem, each starting with the option in double quotes; a `null` is a check that found nothing and is skipped.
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
export function refuseOptions(name: string, problems: readonly (string | null)[]): void {
  const found = problems.filter((problem) => problem !== null)
  if (found.length > 0) {
    throw createTypeError([`Invalid ${name} options:`, ...found.map((problem) => `  - ${problem}`)].join('\n'))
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
 * @param check - Lists what is wrong with the members, in the order the function's documentation states; a `null` is a member inside its rule and is skipped.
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
  check: (given: Record<string, unknown>) => readonly (string | null)[]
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
