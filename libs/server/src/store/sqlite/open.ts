import type { SqliteDatabase, SqliteModule, SqliteOpenError } from './driver'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSqliteOpenError, sqliteOpenError } from './driver'
import { APPLICATION_ID } from './schema'

/** What the open of a file needs to know of the options. */
export interface OpenSettings {
  /** The database file, as an absolute path. */
  readonly path: string
  /** How long a statement waits for another process's write lock, in milliseconds. */
  readonly busyTimeoutMs: number
  /** How much is flushed at a commit. */
  readonly synchronous: 'normal' | 'full'
  /** What marks the file as the opener's own; the mark of the four stores when omitted. */
  readonly applicationId?: number
}

// note: The engine's result for a database another connection holds, and for a table one holds.
const BUSY = 5
const LOCKED = 6

// note: The engine's results for a damaged file and for a file that is no database.
const CORRUPT = 11
const NOT_A_DATABASE = 26

// why: two processes that open a new file together meet at the check of the file, the journal statement and the migration, where a busy timeout of 0 would fail one of them
// why: the floor is the longest one process waits for the other's migration, which takes a slow or loaded host well past a tenth of a second; it costs nothing unless the file is held
const OPEN_FLOOR_MS = 5000

// note: The most tries of the journal statement, which ends the repeat on a clock that stands still.
const JOURNAL_TRIES = 100000

/**
 * Reads the primary result code of what the engine threw: the low byte of its `errcode`, which is how a busy database reads whatever the engine adds to it.
 *
 * @param error - Whatever a call of the engine threw.
 * @returns The result code, or `null` for a failure that carries none.
 *
 * @example A write lock that did not come free
 * ```typescript
 * resultCode(Object.assign(new Error('database is locked'), { errcode: 261 })) // 5
 * resultCode(new TypeError('not the engine')) // null
 * ```
 */
export function resultCode(error: unknown): number | null {
  const errcode: unknown = (error as Record<string, unknown> | null | undefined)?.['errcode']
  return typeof errcode === 'number' ? errcode % 256 : null
}

/**
 * Words a failure of the open, of a pragma or of the migration as the one error a start function fails with.
 * The engine's result decides the sentence and is appended to it; the engine's own message never is.
 *
 * @param path - The database file.
 * @param error - What the engine threw.
 * @returns The error with the code `ERR_STORE_SQLITE_OPEN_FAILED`.
 *
 * @example A file that is no database
 * ```typescript
 * openFailure('/var/lib/app/notes.txt', Object.assign(new Error('file is not a database'), { errcode: 26 })).message
 * // 'The file is not a database: /var/lib/app/notes.txt. (SQLite result 26)'
 * ```
 */
export function openFailure(path: string, error: unknown): SqliteOpenError {
  const result = resultCode(error)
  const sentence =
    result === NOT_A_DATABASE || result === CORRUPT
      ? 'The file is not a database'
      : result === BUSY || result === LOCKED
        ? 'The database is held by another process'
        : 'The database file could not be opened'
  // why: a failure that carries no result, such as a stand-in's, has nothing to append
  return sqliteOpenError('ERR_STORE_SQLITE_OPEN_FAILED', `${sentence}: ${path}.${result === null ? '' : ` (SQLite result ${result})`}`)
}

/**
 * Tells whether a file is a database another application created: one that holds a table and whose application id is not the opener's own.
 * The tables are read first and the id second, inside the transaction of whoever calls: read the other way round, a process that looked while
 * another's first migration committed between the two would call a new file foreign.
 *
 * @param handle - The handle, inside a transaction.
 * @param applicationId - The id of the opener's files; that of the four stores when left out.
 * @returns `true` for a foreign file; `false` for an empty file and for one of the stores' own.
 *
 * @example Checking a file before anything of it is changed
 * ```typescript
 * handle.exec('BEGIN')
 * const foreign = isForeignFile(handle)
 * handle.exec('COMMIT')
 * ```
 */
export function isForeignFile(handle: SqliteDatabase, applicationId: number = APPLICATION_ID): boolean {
  const hasTables = handle.prepare('SELECT 1 AS present FROM sqlite_schema LIMIT 1').get() !== undefined
  const { application_id: id } = handle.prepare('PRAGMA application_id').get() as Record<string, unknown>
  return hasTables && id !== applicationId
}

/**
 * Builds the refusal of a database another application created.
 *
 * @param path - The database file.
 * @returns The error with the code `ERR_STORE_SQLITE_FOREIGN_FILE`.
 *
 * @example Refusing a foreign file
 * ```typescript
 * if (isForeignFile(handle)) throw foreignFile('/var/lib/app/other.db')
 * ```
 */
export function foreignFile(path: string): SqliteOpenError {
  return sqliteOpenError('ERR_STORE_SQLITE_FOREIGN_FILE', `The file is a database this package did not create: ${path}.`)
}

/**
 * Checks that the file is the stores' own or new, in one read transaction, before anything of it is changed.
 *
 * @param handle - The handle, on which nothing but the busy timeout was set.
 * @param settings - The path and the application id.
 * @throws {SqliteOpenError} `ERR_STORE_SQLITE_FOREIGN_FILE` for a database another application created.
 */
function refuseForeignFile(handle: SqliteDatabase, settings: OpenSettings): void {
  handle.exec('BEGIN')
  const foreign = isForeignFile(handle, settings.applicationId)
  handle.exec('COMMIT')
  if (foreign) {
    throw foreignFile(settings.path)
  }
}

/**
 * Puts the file in write-ahead logging. The statement throws at once, whatever the busy timeout, when two processes open a new file together,
 * so it is repeated while the engine answers that the database is held, for as long as the open waits for another process.
 *
 * @param handle - The handle of a file that is the stores' own or new.
 * @param path - The database file.
 * @param waitMs - How long the open waits for another process, in milliseconds.
 * @param now - The stores' clock.
 * @throws {SqliteOpenError} `ERR_STORE_SQLITE_WAL_UNAVAILABLE` when the volume answers another journal mode.
 */
function enterWriteAheadLogging(handle: SqliteDatabase, path: string, waitMs: number, now: () => number): void {
  const statement = handle.prepare('PRAGMA journal_mode = WAL')
  const until = now() + waitMs
  let answer: unknown
  for (let tries = 1, entered = false; !entered; tries += 1) {
    try {
      answer = statement.get()
      entered = true
    } catch (error) {
      if (resultCode(error) !== BUSY || tries >= JOURNAL_TRIES || now() >= until) {
        throw error
      }
    }
  }
  if ((answer as Record<string, unknown> | undefined)?.['journal_mode'] !== 'wal') {
    throw sqliteOpenError(
      'ERR_STORE_SQLITE_WAL_UNAVAILABLE',
      `The database file is on a volume without write-ahead logging, such as a network share: ${path}.`
    )
  }
}

/**
 * Closes a handle whose open is being refused, so that no `-wal` or `-shm` file is left beside the file.
 *
 * @param handle - The handle, or `null` when the engine never gave one.
 */
function closeBeforeThrow(handle: SqliteDatabase | null): void {
  try {
    handle?.close()
  } catch {
    // why: the failure that refused the open is the one to report, and a handle that will not close has nothing more to say
  }
}

/**
 * Opens a database file as the stores' own, in a fixed order: the handle, the busy timeout, the check that the file is not another application's,
 * write-ahead logging, the flush setting, then the migration it is handed. Whatever step fails, the handle is closed before the error is thrown.
 * While it opens, the handle waits for another process for the busy timeout and never less than five seconds, so that two processes
 * may open a new file together with a busy timeout of 0; the busy timeout as given holds from the moment the open returns.
 *
 * @param engine - The module `node:sqlite`, or a stand-in for it.
 * @param settings - The path, the busy timeout and the flush setting.
 * @param now - The stores' clock, which bounds the repeat of the journal statement.
 * @param migrate - Brings the schema up to date on the open handle; what it throws fails the open.
 * @returns The handle, in write-ahead logging, with its schema current.
 * @throws {SqliteOpenError} `ERR_STORE_SQLITE_FOREIGN_FILE`, `ERR_STORE_SQLITE_WAL_UNAVAILABLE`, whatever error of the open `migrate` threw, or `ERR_STORE_SQLITE_OPEN_FAILED` for any other failure.
 *
 * @example Opening a file with a migration that has nothing to run
 * ```typescript
 * const engine = requireEngine(undefined, undefined)
 * const handle = openFile(engine, { path: '/var/lib/app/store.db', busyTimeoutMs: 500, synchronous: 'normal' }, Date.now, () => undefined)
 * handle.close()
 * ```
 */
export function openFile(
  engine: SqliteModule,
  settings: OpenSettings,
  now: () => number,
  migrate: (handle: SqliteDatabase) => void
): SqliteDatabase {
  const { path, busyTimeoutMs, synchronous } = settings
  const waitMs = max(busyTimeoutMs, OPEN_FLOOR_MS)
  let handle: SqliteDatabase | null = null
  try {
    handle = new engine.DatabaseSync(path)
    handle.exec(`PRAGMA busy_timeout = ${waitMs}`)
    refuseForeignFile(handle, settings)
    enterWriteAheadLogging(handle, path, waitMs, now)
    handle.exec(`PRAGMA synchronous = ${synchronous === 'full' ? 'FULL' : 'NORMAL'}`)
    migrate(handle)
    handle.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`)
    return handle
  } catch (error) {
    closeBeforeThrow(handle)
    throw isSqliteOpenError(error) ? error : openFailure(path, error)
  }
}
