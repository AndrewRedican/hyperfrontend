import type { ResolvedRetryPolicy, RetryPolicy } from '../../service/retry'
import { isAbsolute } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions } from '../../service/option-checks'
import { queueOptionProblems, queuePolicy } from '../jobs-job'
import { integerOptionProblem, LONGEST_LIFETIME_MS } from '../rules'

/** What the SQLite stores are opened with. Only the path is required. */
export interface SqliteOptions {
  /** The database file: an absolute path in a directory that exists. The file is created when it is not there. */
  readonly path: string
  /**
   * How long a statement waits for another process's write lock, during which the event loop is blocked: an integer from 0 to 60000; 500 when omitted.
   * No timer can cut that wait short, so it is also the longest one call of these stores takes: a store that a schedule's memory or lease is built on
   * keeps it at or below 2000, which is what a schedule allows such a call while it stops. While the file is being opened the wait is never
   * less than 5000, whatever is given here, so that two processes may open a new file together.
   */
  readonly busyTimeoutMs?: number
  /** `normal` can lose the last transactions to a power loss, never to a crash of the process; `full` flushes at every commit. `normal` when omitted. */
  readonly synchronous?: 'normal' | 'full'
  /** The most bytes a key-value value may hold: an integer from 1 to 16777216; 262144 when omitted. */
  readonly maxValueBytes?: number
  /** The most bytes of a document's JSON text in UTF-8: an integer from 1 to 16777216; 262144 when omitted. */
  readonly maxDocumentBytes?: number
  /** The most bytes of a job payload's JSON text in UTF-8: an integer from 1 to 1048576; 65536 when omitted. */
  readonly maxPayloadBytes?: number
  /** The policy of a job enqueued without one. `{ attempts: 5 }` when omitted. */
  readonly retry?: RetryPolicy
  /** The interval of the expiry sweep, in milliseconds: an integer from 1000 to 86400000; 60000 when omitted. */
  readonly sweepEveryMs?: number
  /** The interval of the job reaper, in milliseconds: an integer from 1000 to 86400000; 60000 when omitted. */
  readonly reapEveryMs?: number
  /** How long a dead job's row is kept, in milliseconds: an integer from 0 to 315360000000; 604800000 (seven days) when omitted. */
  readonly deadRetentionMs?: number
}

/** The options of the SQLite stores, checked, with every default filled in. Frozen. */
export interface SqliteSettings {
  /** The database file. */
  readonly path: string
  /** How long a statement waits for another process's write lock, in milliseconds. */
  readonly busyTimeoutMs: number
  /** How much is flushed at a commit. */
  readonly synchronous: 'normal' | 'full'
  /** The most bytes a key-value value may hold. */
  readonly maxValueBytes: number
  /** The most bytes of a document's JSON text. */
  readonly maxDocumentBytes: number
  /** The most bytes of a job payload's JSON text. */
  readonly maxPayloadBytes: number
  /** The policy of a job enqueued without one, with every field present. */
  readonly retry: ResolvedRetryPolicy
  /** The interval of the expiry sweep, in milliseconds. */
  readonly sweepEveryMs: number
  /** The interval of the job reaper, in milliseconds. */
  readonly reapEveryMs: number
  /** How long a dead job's row is kept, in milliseconds. */
  readonly deadRetentionMs: number
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze([
  'path',
  'busyTimeoutMs',
  'synchronous',
  'maxValueBytes',
  'maxDocumentBytes',
  'maxPayloadBytes',
  'retry',
  'sweepEveryMs',
  'reapEveryMs',
  'deadRetentionMs',
])

// note: The longest busy timeout, a minute: every millisecond of it is one the event loop may spend blocked.
const LONGEST_BUSY_MS = 60000

// note: The largest value and the largest document, as the memory built-ins bound them.
const LARGEST_VALUE_BYTES = 16777216

// note: The bounds of a maintenance interval: a second to a day.
const SHORTEST_INTERVAL_MS = 1000
const LONGEST_INTERVAL_MS = 86400000

/**
 * Checks the options of the SQLite stores and fills in what was omitted, before the file is touched.
 *
 * @param options - The options as the service gave them, which no compiler need have seen.
 * @returns The options with every default present, frozen.
 * @throws {TypeError} `Invalid openSqliteStores options:` and one line per option outside its bounds, in the order the options are documented, then one per member that is no option. No line holds a value.
 *
 * @example Reading the defaults of stores that were given a path alone
 * ```typescript
 * const settings = resolveSqliteOptions({ path: '/var/lib/app/store.db' })
 * settings.busyTimeoutMs // 500
 * settings.synchronous // 'normal'
 * settings.retry.attempts // 5
 * ```
 *
 * @example Every problem arrives in one error
 * ```typescript
 * resolveSqliteOptions({ path: ':memory:', busyTimeoutMs: -1 })
 * // throws TypeError: Invalid openSqliteStores options:
 * //   - "path" must be an absolute path.
 * //   - "busyTimeoutMs" must be an integer between 0 and 60000.
 * ```
 */
export function resolveSqliteOptions(options: SqliteOptions): SqliteSettings {
  checkOptions('openSqliteStores', options, OPTIONS, (given) => [
    // why: a relative path would follow the working directory, and the name of a database in memory is no path at all
    typeof given['path'] === 'string' && isAbsolute(given['path']) ? null : '"path" must be an absolute path.',
    integerOptionProblem('busyTimeoutMs', given['busyTimeoutMs'], 0, LONGEST_BUSY_MS),
    given['synchronous'] === undefined || given['synchronous'] === 'normal' || given['synchronous'] === 'full'
      ? null
      : '"synchronous" must be "normal" or "full".',
    integerOptionProblem('maxValueBytes', given['maxValueBytes'], 1, LARGEST_VALUE_BYTES),
    integerOptionProblem('maxDocumentBytes', given['maxDocumentBytes'], 1, LARGEST_VALUE_BYTES),
    ...queueOptionProblems(given),
    integerOptionProblem('sweepEveryMs', given['sweepEveryMs'], SHORTEST_INTERVAL_MS, LONGEST_INTERVAL_MS),
    integerOptionProblem('reapEveryMs', given['reapEveryMs'], SHORTEST_INTERVAL_MS, LONGEST_INTERVAL_MS),
    integerOptionProblem('deadRetentionMs', given['deadRetentionMs'], 0, LONGEST_LIFETIME_MS),
  ])
  const {
    path,
    busyTimeoutMs = 500,
    synchronous = 'normal',
    maxValueBytes = 262144,
    maxDocumentBytes = 262144,
    maxPayloadBytes = 65536,
    retry,
    sweepEveryMs = 60000,
    reapEveryMs = 60000,
    deadRetentionMs = 604800000,
  } = options
  return freeze({
    path,
    busyTimeoutMs,
    synchronous,
    maxValueBytes,
    maxDocumentBytes,
    maxPayloadBytes,
    retry: queuePolicy({ retry }),
    sweepEveryMs,
    reapEveryMs,
    deadRetentionMs,
  })
}
