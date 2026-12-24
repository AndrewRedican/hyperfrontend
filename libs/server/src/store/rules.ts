import type { StoreErrorCode } from './store-error'
import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { integerProblems, isIntegerBetween } from '../service/option-checks'

/** What a check of an argument answers: the code to reject with, or `null` for a value inside its rule. */
export type ArgumentProblem = StoreErrorCode | null

/** One rule of an argument: a check that reads the value and nothing else, and never throws. */
export type ArgumentRule = (value: unknown) => ArgumentProblem

/** A value whose JSON text fits the bound it was read against. */
export interface JsonTextRead {
  /** The text `JSON.stringify` gave, which is what a store keeps and what a read parses. */
  readonly text: string
  /** Always `null`: the value has a text. */
  readonly problem: null
}

/** A value that has no JSON text, or one over the bound. */
export interface JsonTextRefused {
  /** Always `null`: nothing may be stored. */
  readonly text: null
  /** The code to reject with: `store-argument-invalid` or `store-value-too-large`. */
  readonly problem: StoreErrorCode
}

/** What reading a value as JSON text gives: the text, or the code to reject with. */
export type JsonTextReading = JsonTextRead | JsonTextRefused

/** The query of a list of blobs or of documents as it is given, which no compiler need have seen. */
export interface ListQueryGiven {
  /** What was given as the prefix. */
  readonly prefix?: unknown
  /** What was given as the cursor. */
  readonly after?: unknown
  /** What was given as the limit. */
  readonly limit?: unknown
}

/** The longest lifetime or delay an operation accepts, in milliseconds: ten years. */
export const LONGEST_LIFETIME_MS = 315360000000

/** The longest lease of a job, in milliseconds: one day. */
export const LONGEST_LEASE_MS = 86400000

/** How many items a list or a read returns when its query names no limit. */
export const DEFAULT_LIMIT = 50

// note: The one code of a value outside its rule; its message is the code, so it never holds the value.
const INVALID: StoreErrorCode = 'store-argument-invalid'

/**
 * Builds the rule of an argument that is text of one shape.
 *
 * @param pattern - The whole shape, anchored at both ends.
 * @param optional - Whether an omitted argument is inside the rule.
 * @returns The rule: `null` for a string of that shape, and for `undefined` when the argument may be omitted.
 */
function textRule(pattern: RegExp, optional: boolean): ArgumentRule {
  return (value) => ((optional && value === undefined) || (typeof value === 'string' && pattern.test(value)) ? null : INVALID)
}

/**
 * Builds the rule of an argument that is a whole number of milliseconds or of items.
 *
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @param optional - Whether an omitted argument is inside the rule.
 * @returns The rule: `null` for an integer in the range, and for `undefined` when the argument may be omitted.
 */
function integerRule(lowest: number, highest: number, optional: boolean): ArgumentRule {
  return (value) => ((optional && value === undefined) || isIntegerBetween(value, lowest, highest) ? null : INVALID)
}

/** The rule of a tenant: 1 to 128 characters from `!` to `~`, the class the identity entry accepts for a principal's tenant. */
export const tenantProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[!-~]{1,128}$/, false)

/** The rule of a key of a key-value store and of the id of a document: 1 to 256 characters of `A-Z a-z 0-9 . _ : / @ + = ~ -`, compared exactly. */
export const keyProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[A-Za-z0-9._:/@+=~-]{1,256}$/, false)

/** The rule of a collection and of a queue: a lower-case letter, then up to 62 of `a-z 0-9 -`. */
export const nameProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[a-z][a-z0-9-]{0,62}$/, false)

/** The rule of the name of a schedule or of a rate limit, which is the kernel's rule of a route's name: a letter or a digit, then up to 63 of `A-Z a-z 0-9 . _ : -`. */
export const routeNameProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/, false)

/** The rule of a digest: the SHA-256 of the bytes as 64 lower-case hexadecimal characters. */
export const digestProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[0-9a-f]{64}$/, false)

/** The rule of a prefix of keys or ids: omitted, or 0 to 256 characters of the key alphabet. */
export const keyPrefixProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[A-Za-z0-9._:/@+=~-]{0,256}$/, true)

/** The rule of a prefix of digests: omitted, or 0 to 64 lower-case hexadecimal characters. */
export const digestPrefixProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[0-9a-f]{0,64}$/, true)

/** The rule of the id a tenant's own sequence gives: the decimal text of a positive integer of at most 15 digits, which stays below 2^53. */
export const sequenceProblem: ArgumentRule = /*#__PURE__*/ textRule(/^[1-9][0-9]{0,14}$/, false)

/** The rule of the `limit` of a list or a read: omitted, or an integer from 1 to 200. */
export const limitProblem: ArgumentRule = /*#__PURE__*/ integerRule(1, 200, true)

/** The rule of a lifetime, `ttlMs`: omitted, or an integer from 1 to ten years of milliseconds. */
export const ttlProblem: ArgumentRule = /*#__PURE__*/ integerRule(1, LONGEST_LIFETIME_MS, true)

/** The rule of a delay, `delayMs`: omitted, or an integer from 0 to ten years of milliseconds. */
export const delayProblem: ArgumentRule = /*#__PURE__*/ integerRule(0, LONGEST_LIFETIME_MS, true)

/** The rule of a job's lease, `leaseMs`, which may not be omitted: an integer from 1 to one day of milliseconds. */
export const leaseProblem: ArgumentRule = /*#__PURE__*/ integerRule(1, LONGEST_LEASE_MS, false)

/** The rule of the version a document is written or deleted against, which may not be omitted: an integer from 1 to the largest a number holds exactly. */
export const versionProblem: ArgumentRule = /*#__PURE__*/ integerRule(1, MAX_SAFE_INTEGER, false)

// note: The one member the options of a write may hold, and the three a query of a list may.
const WRITE_OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['ttlMs'])
const LIST_QUERY: readonly string[] = /*#__PURE__*/ freeze(['prefix', 'after', 'limit'])

/**
 * Picks the code an operation rejects with from the checks of its arguments, in the order the arguments are written.
 *
 * @param problems - What each check answered.
 * @returns The first code among them, or `null` when every argument is inside its rule.
 *
 * @example Checking the arguments of a write before anything is read or written
 * ```typescript
 * import { storeError } from '@hyperfrontend/server/store'
 *
 * const problem = firstProblem(tenantProblem(tenant), keyProblem(key), valueProblem(value, 262144), ttlProblem(options?.ttlMs))
 * if (problem !== null) throw storeError(problem)
 * ```
 */
export function firstProblem(...problems: readonly ArgumentProblem[]): ArgumentProblem {
  return problems.find((problem) => problem !== null) ?? null
}

/**
 * Checks that an options or a query object of an operation holds nothing but the members the operation knows.
 * A mistyped member would otherwise leave the one it was meant for at its default without a word: an entry that never expires, a job that is due at once, a list that is not narrowed.
 *
 * @param value - The object as given. Anything that is no object has no member to judge and is left to the checks of the members.
 * @param known - The names the object may hold.
 * @returns `store-argument-invalid` for an object with an own enumerable name beyond the known ones, whatever it is set to, `undefined` included; else `null`.
 *
 * @example A lifetime under a name no write knows
 * ```typescript
 * unknownMemberProblem({ ttl: 60000 }, ['ttlMs']) // 'store-argument-invalid'
 * unknownMemberProblem({ ttlMs: 60000 }, ['ttlMs']) // null
 * unknownMemberProblem(undefined, ['ttlMs']) // null
 * ```
 */
export function unknownMemberProblem(value: unknown, known: readonly string[]): ArgumentProblem {
  return typeof value === 'object' && value !== null && keys(value).some((name) => !known.includes(name)) ? INVALID : null
}

/**
 * Checks the options of a write of a key-value entry, which every key-value store judges alike.
 *
 * @param options - The value offered as options; `undefined` is a write with no lifetime.
 * @returns `store-argument-invalid` for a member that is not `ttlMs` and for a `ttlMs` outside its rule, else `null`.
 *
 * @example A lifetime, and one under a name no write knows
 * ```typescript
 * writeOptionsProblem({ ttlMs: 60000 }) // null
 * writeOptionsProblem({ ttl: 60000 }) // 'store-argument-invalid'
 * writeOptionsProblem({ ttlMs: 0 }) // 'store-argument-invalid'
 * ```
 */
export function writeOptionsProblem(options: unknown): ArgumentProblem {
  return firstProblem(
    unknownMemberProblem(options, WRITE_OPTIONS),
    ttlProblem((options as Readonly<Record<string, unknown>> | null | undefined)?.['ttlMs'])
  )
}

/**
 * Checks the query of a list of blobs or of documents, which pages in ascending order of a digest or an id.
 *
 * @param query - The query as given, an object.
 * @param prefixRule - The rule of the prefix this kind of list takes: `digestPrefixProblem` or `keyPrefixProblem`.
 * @param cursorRule - The rule of the text this kind of list mints as a cursor: `digestProblem` or `keyProblem`.
 * @returns `store-argument-invalid` for a member that is none of `prefix`, `after` and `limit` and for a prefix or a limit outside its rule,
 * `store-cursor-invalid` for an `after` that is no cursor of this list, else `null`.
 *
 * @example The queries of a list of documents
 * ```typescript
 * listQueryProblem({ prefix: 'clock-', limit: 20 }, keyPrefixProblem, keyProblem) // null
 * listQueryProblem({ perfix: 'clock-' }, keyPrefixProblem, keyProblem) // 'store-argument-invalid'
 * listQueryProblem({ prefix: 'clock-', after: 'koi-1' }, keyPrefixProblem, keyProblem) // 'store-cursor-invalid'
 * ```
 */
export function listQueryProblem(query: ListQueryGiven, prefixRule: ArgumentRule, cursorRule: ArgumentRule): ArgumentProblem {
  const { prefix, after, limit } = query
  return firstProblem(
    unknownMemberProblem(query, LIST_QUERY),
    prefixRule(prefix),
    cursorProblem(after, cursorRule, prefix as string | undefined),
    limitProblem(limit)
  )
}

/**
 * Tells whether a value is bytes as a key-value store takes them: a `Uint8Array`, which a `Buffer` is.
 *
 * @param value - The value offered as bytes.
 * @returns `true` for a `Uint8Array`; `false` for a string, an `ArrayBuffer`, another typed array and anything else.
 *
 * @example Telling bytes from what holds them
 * ```typescript
 * isBytes(Buffer.from('held')) // true
 * isBytes(new ArrayBuffer(4)) // false
 * ```
 */
export function isBytes(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array
}

/**
 * Checks a value of a key-value store against the store's bound.
 *
 * @param value - The value offered.
 * @param maxBytes - The most bytes the store accepts; `Infinity` checks the type alone.
 * @returns `store-argument-invalid` for anything but a `Uint8Array`, `store-value-too-large` for one over the bound, else `null`.
 *
 * @example A value one byte over the bound
 * ```typescript
 * valueProblem(new Uint8Array(262145), 262144) // 'store-value-too-large'
 * valueProblem('text', 262144) // 'store-argument-invalid'
 * valueProblem(new Uint8Array(0), 262144) // null
 * ```
 */
export function valueProblem(value: unknown, maxBytes: number): ArgumentProblem {
  if (!isBytes(value)) {
    return INVALID
  }
  return value.byteLength > maxBytes ? 'store-value-too-large' : null
}

/**
 * Checks a cursor: omitted, or text that follows the rule of what the store mints as one and starts with the query's prefix.
 * A cursor past either end of what is stored is still a cursor; only its shape is judged.
 *
 * @param value - The cursor a query carries, or `undefined` when it carries none.
 * @param rule - The rule of the text this kind of read mints: `keyProblem`, `digestProblem` or `sequenceProblem`.
 * @param prefix - The prefix of the same query, when the read takes one and it was given.
 * @returns `store-cursor-invalid` for anything else, else `null`.
 *
 * @example The cursors of two kinds of read
 * ```typescript
 * cursorProblem('a/2', keyProblem, 'a/') // null
 * cursorProblem('b/1', keyProblem, 'a/') // 'store-cursor-invalid'
 * cursorProblem('0', sequenceProblem) // 'store-cursor-invalid'
 * cursorProblem(undefined, sequenceProblem) // null
 * ```
 */
export function cursorProblem(value: unknown, rule: ArgumentRule, prefix?: string): ArgumentProblem {
  if (value === undefined) {
    return null
  }
  // why: a prefix that is no text is the prefix rule's to refuse, and comparing against it here could throw
  const inside = typeof value === 'string' && rule(value) === null && (typeof prefix !== 'string' || value.startsWith(prefix))
  return inside ? null : 'store-cursor-invalid'
}

/**
 * Compares two values byte for byte, each by its own view: an offset into a larger buffer is honoured.
 *
 * @param left - One value.
 * @param right - The other.
 * @returns `true` when both have the same length and the same bytes; two values of zero bytes are equal.
 *
 * @example Comparing an expected value with a stored one
 * ```typescript
 * equalBytes(Buffer.from('holder-a'), new TextEncoder().encode('holder-a')) // true
 * equalBytes(new Uint8Array(0), new Uint8Array(1)) // false
 * ```
 */
export function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return Buffer.compare(left, right) === 0
}

/**
 * Copies a value, so that what a store keeps and what a caller holds never share memory.
 *
 * @param value - The bytes to copy, read by the view's own offset and length.
 * @returns A new `Uint8Array` on a buffer of its own, whatever the value was a view of.
 *
 * @example A stored value does not follow the buffer it came from
 * ```typescript
 * const given = Buffer.from('first')
 * const kept = copyBytes(given)
 * given.write('other')
 * Buffer.from(kept).toString() // 'first'
 * ```
 */
export function copyBytes(value: Uint8Array): Uint8Array {
  return createUint8Array(value)
}

/**
 * Reads a document or a payload as the JSON text a store keeps, within the store's bound.
 * What a read gives back is that text parsed: a member that is `undefined` is gone and `NaN` is `null`.
 *
 * @param value - The value offered, which no compiler need have seen.
 * @param maxBytes - The most bytes the text may take in UTF-8.
 * @returns The text; or `store-argument-invalid` for a value `JSON.stringify` throws for or gives no text for, such as a `BigInt`, a cycle
 * and `undefined`; or `store-value-too-large` for a text over the bound.
 *
 * @example A document, a value that has no JSON text, and one over the bound
 * ```typescript
 * jsonText({ name: 'app', size: Number.NaN }, 262144) // { text: '{"name":"app","size":null}', problem: null }
 * jsonText(10n, 262144) // { text: null, problem: 'store-argument-invalid' }
 * jsonText('four', 5) // { text: null, problem: 'store-value-too-large' }
 * ```
 */
export function jsonText(value: unknown, maxBytes: number): JsonTextReading {
  let text: unknown
  try {
    text = stringify(value)
  } catch {
    // why: the thrown error may quote the value, and a refusal carries a code alone
    return { text: null, problem: INVALID }
  }
  if (typeof text !== 'string') {
    return { text: null, problem: INVALID }
  }
  return Buffer.byteLength(text, 'utf8') > maxBytes ? { text: null, problem: 'store-value-too-large' } : { text, problem: null }
}

/**
 * Computes the SHA-256 of a text's UTF-8 bytes in lower-case hexadecimal.
 * It is how a tenant becomes a name on disk, so that no character of a tenant ever reaches a path and two tenants that differ only in case stay two.
 *
 * @param text - The text to hash: a tenant, or anything else that must not be stored or written as it is.
 * @returns 64 lower-case hexadecimal characters.
 *
 * @example The directory of a tenant
 * ```typescript
 * `t-${sha256Hex('acme')}` // 't-' followed by 64 hexadecimal characters
 * sha256Hex('Acme') === sha256Hex('acme') // false
 * ```
 */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * Checks one whole-number option of a factory that may be left out.
 *
 * @param name - The option as a caller writes it.
 * @param value - What the option was given as; `undefined` is an option left to its default.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns The sentence that names the option and its range, or `null` for a value inside it. The sentence never holds the value.
 *
 * @example An option outside its range
 * ```typescript
 * integerOptionProblem('maxEntries', 0, 1, 10000000) // '"maxEntries" must be an integer between 1 and 10000000.'
 * integerOptionProblem('maxEntries', undefined, 1, 10000000) // null
 * ```
 */
export function integerOptionProblem(name: string, value: unknown, lowest: number, highest: number): string | null {
  return value === undefined ? null : (integerProblems(name, value, lowest, highest)[0] ?? null)
}
