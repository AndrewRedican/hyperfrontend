import type { ArgumentProblem } from './rules'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isIntegerBetween } from '../service/option-checks'
import { firstProblem, routeNameProblem, unknownMemberProblem } from './rules'

/** One line as a writer hands it over. */
export interface LineToStore {
  /** When the line was written, by the writer's clock: whole milliseconds since the epoch. */
  readonly at: number
  /** The text, at most 262144 UTF-16 units. */
  readonly line: string
}

/** One line as the store answers it. */
export interface StoredLine {
  /** When the line was written, by the writer's clock: whole milliseconds since the epoch. */
  readonly at: number
  /** Which writer it came from. */
  readonly source: string
  /** The text, as it was appended; half a character that stood alone is U+FFFD. */
  readonly line: string
}

/** Which lines a query asks for. Every condition given must hold. A member that is none of these rejects the query with `store-argument-invalid`. */
export interface LineQuery {
  /** The first moment asked for, in milliseconds since the epoch; a line written at it matches. No bound when omitted. */
  readonly since?: number
  /** The moment the question ends at, in milliseconds since the epoch; a line written at it does not match, so two windows that meet share no line. No bound when omitted. */
  readonly until?: number
  /** One writer, compared exactly; every writer when omitted. */
  readonly source?: string
  /** Text the line holds, compared character by character and in its case: no character of it is a wildcard. At most 1024 UTF-16 units; any line when omitted. */
  readonly contains?: string
  /** The most lines to answer: an integer from 1 to 10000. */
  readonly limit: number
}

/** What the store holds of one writer. */
export interface LineSource {
  /** The writer. */
  readonly source: string
  /** How many lines of it the store holds. */
  readonly lines: number
  /** The time of its oldest line. */
  readonly oldest: number
  /** The time of its newest line. */
  readonly newest: number
}

/** What a store keeps when it forgets. A member that is none of these rejects the trim with `store-argument-invalid`. */
export interface LineTrim {
  /** Every line written before this moment goes, in milliseconds since the epoch. */
  readonly olderThan: number
  /** How many lines the store may hold, over all its writers, before the shares apply: an integer from 0. Lines are counted and not their bytes, so the disk is sized for this many of the longest line its writers send. */
  readonly most: number
  /** How many lines, whatever their length, each writer keeps once the store holds more than `most`: an integer from 0. Make it `most` divided by the number of writers: a store whose writers are all within their share stays as it is, even above `most`. */
  readonly share: number
}

/**
 * A store of the lines of many writers, which is asked by time, by writer and by text, and which forgets.
 * Lines are ordered by the time their writer gave them, and lines of one time by when they arrived.
 */
export interface LineStore {
  /**
   * Keeps lines of one writer, all of them or none. A line given twice is kept twice.
   *
   * @param source - The writer: a letter or a digit, then up to 63 of `A-Z a-z 0-9 . _ : -`.
   * @param lines - The lines, at most 10000.
   */
  append(source: string, lines: readonly LineToStore[]): Promise<void>
  /**
   * Finds lines.
   *
   * @param query - The conditions and the limit.
   * @returns The newest `limit` lines that match, oldest first.
   */
  query(query: LineQuery): Promise<readonly StoredLine[]>
  /**
   * Counts what is held, by writer.
   *
   * @returns One entry per writer that has a line, ordered by name.
   */
  sources(): Promise<readonly LineSource[]>
  /**
   * Forgets: first every line older than `olderThan`, then, when more than `most` are left, the oldest lines of each writer beyond its `share`.
   * A writer that floods the store therefore pushes out its own lines and no other writer's, and two trims that overlap keep the share as one does.
   *
   * @param trim - The age, the count and the share.
   * @returns How many lines went.
   */
  trim(trim: LineTrim): Promise<number>
}

/** The latest moment a line may carry: the last one a `Date` holds. */
export const LATEST_MS = 8640000000000000

// note: The most lines of one append, and the longest line, in UTF-16 units: whatever one call of the wire format can carry fits.
const MOST_APPENDED = 10000
const LONGEST_STORED = 262144

// note: The most lines one query answers, and the longest text it looks for, in UTF-16 units.
const MOST_ANSWERED = 10000
const LONGEST_SOUGHT = 1024

// note: The members a query and a trim may hold.
const QUERY_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['since', 'until', 'source', 'contains', 'limit'])
const TRIM_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['olderThan', 'most', 'share'])

/**
 * Judges a whole number that may not be omitted.
 *
 * @param value - What was given.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns The code of an argument outside its rule, or `null`.
 */
function integerProblem(value: unknown, lowest: number, highest: number): ArgumentProblem {
  return isIntegerBetween(value, lowest, highest) ? null : 'store-argument-invalid'
}

/**
 * Judges the lines of an append.
 *
 * @param lines - What was given.
 * @returns `store-value-too-large` when every line is well formed and one is too long, `store-argument-invalid` for any other fault, or `null`.
 */
function linesProblem(lines: unknown): ArgumentProblem {
  if (!isArray(lines) || lines.length > MOST_APPENDED) {
    return 'store-argument-invalid'
  }
  const given = lines as (Partial<Record<keyof LineToStore, unknown>> | null | undefined)[]
  if (!given.every((entry) => typeof entry?.line === 'string' && isIntegerBetween(entry.at, 0, LATEST_MS))) {
    return 'store-argument-invalid'
  }
  return given.some((entry) => (entry as LineToStore).line.length > LONGEST_STORED) ? 'store-value-too-large' : null
}

/**
 * Judges the arguments of an append, before anything is kept.
 *
 * @param source - What was given as the writer.
 * @param lines - What was given as the lines.
 * @returns The code to reject with, or `null`.
 *
 * @example A line without a time
 * ```typescript
 * lineAppendProblem('gateway', [{ line: 'started' }]) // 'store-argument-invalid'
 * lineAppendProblem('gateway', [{ at: 1765762800000, line: 'started' }]) // null
 * ```
 */
export function lineAppendProblem(source: unknown, lines: unknown): ArgumentProblem {
  return firstProblem(routeNameProblem(source), linesProblem(lines))
}

/**
 * Judges a query.
 *
 * @param query - What was given.
 * @returns The code to reject with, or `null`.
 *
 * @example A query without a limit
 * ```typescript
 * lineQueryProblem({ source: 'gateway' }) // 'store-argument-invalid'
 * lineQueryProblem({ source: 'gateway', limit: 200 }) // null
 * ```
 */
export function lineQueryProblem(query: LineQuery): ArgumentProblem {
  const { since = 0, until = 0, source, contains = '', limit } = query
  return firstProblem(
    unknownMemberProblem(query, QUERY_MEMBERS),
    integerProblem(since, 0, LATEST_MS),
    integerProblem(until, 0, LATEST_MS),
    source === undefined ? null : routeNameProblem(source),
    typeof contains === 'string' && contains.length <= LONGEST_SOUGHT ? null : 'store-argument-invalid',
    integerProblem(limit, 1, MOST_ANSWERED)
  )
}

/**
 * Judges what a trim was asked for.
 *
 * @param trim - What was given.
 * @returns The code to reject with, or `null`.
 *
 * @example A share that is no number of lines
 * ```typescript
 * lineTrimProblem({ olderThan: 0, most: 400000, share: -1 }) // 'store-argument-invalid'
 * lineTrimProblem({ olderThan: 0, most: 400000, share: 80000 }) // null
 * ```
 */
export function lineTrimProblem(trim: LineTrim): ArgumentProblem {
  return firstProblem(
    unknownMemberProblem(trim, TRIM_MEMBERS),
    integerProblem(trim.olderThan, 0, LATEST_MS),
    integerProblem(trim.most, 0, LATEST_MS),
    integerProblem(trim.share, 0, LATEST_MS)
  )
}
