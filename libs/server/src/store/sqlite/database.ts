import type { StoreError } from '../store-error'
import type { SqliteDatabase, SqliteModule, SqliteStatement, SqliteValue } from './driver'
import type { OpenSettings } from './open'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isStoreError, storeError } from '../store-error'
import { sqliteOpenError } from './driver'
import { foreignFile, isForeignFile, openFile, resultCode } from './open'
import { MIGRATIONS } from './schema'

/** How a transaction ends, and what it answers. */
export interface Verdict<Result> {
  /** Whether what the transaction wrote is kept. */
  readonly commit: boolean
  /** What the operation answers. */
  readonly result: Result
}

/** What the counter statement returns. */
interface CounterRow {
  /** The counter's new value. */
  readonly value: number
}

/** One open database file as the four stores and the maintenance turns use it: statements prepared once, failures mapped once. */
export interface Database {
  /**
   * Reads the stores' clock.
   *
   * @returns The time in whole milliseconds, floored.
   */
  now(): number
  /**
   * Runs a statement that returns no row.
   *
   * @param sql - The statement, which is prepared once per handle and reused.
   * @param parameters - The values bound to it, in order.
   * @returns How many rows it changed.
   */
  run(sql: string, ...parameters: readonly SqliteValue[]): number
  /**
   * Runs a statement and reads its first row.
   *
   * @param sql - The statement, which is prepared once per handle and reused.
   * @param parameters - The values bound to it, in order.
   * @returns The row, or `undefined` when there is none.
   */
  get<Row>(sql: string, ...parameters: readonly SqliteValue[]): Row | undefined
  /**
   * Runs a statement and reads every row.
   *
   * @param sql - The statement, which is prepared once per handle and reused.
   * @param parameters - The values bound to it, in order.
   * @returns The rows, in the order the engine gave them.
   */
  all<Row>(sql: string, ...parameters: readonly SqliteValue[]): Row[]
  /**
   * Runs a body inside `BEGIN IMMEDIATE`, then commits or rolls back as its verdict says. A body that throws is rolled back before its failure is passed on.
   *
   * @param body - The statements of one store operation, run to their end without an `await`.
   * @returns The verdict's result.
   */
  transaction<Result>(body: () => Verdict<Result>): Result
  /** Refuses every later access with `store-closed`, while the handle stays open. */
  end(): void
  /** Closes the handle. A failure of the engine is `store-failed`. */
  close(): void
}

// note: The engine's results for a database or a table another connection holds, a full volume, a damaged file and a file that is no database.
const BUSY: readonly (number | null)[] = /*#__PURE__*/ freeze([5, 6])
const FULL = 13
const CORRUPT: readonly (number | null)[] = /*#__PURE__*/ freeze([11, 26])

const NEXT_OF_COUNTER =
  'INSERT INTO counters (tenant, name, value) VALUES (?1, ?2, 1) ON CONFLICT (tenant, name) DO UPDATE SET value = value + 1 RETURNING value'

/**
 * Ends a transaction by keeping what it wrote.
 *
 * @param result - What the operation answers.
 * @returns The verdict that commits.
 *
 * @example A transaction that keeps the value it drew from a counter
 * ```typescript
 * const sequence = database.transaction(() => kept(nextOfCounter(database, 'acme', 'audit')))
 * ```
 */
export function kept<Result>(result: Result): Verdict<Result> {
  return { commit: true, result }
}

/**
 * Ends a transaction by undoing what it wrote, a counter it drew from included.
 *
 * @param result - What the operation answers.
 * @returns The verdict that rolls back.
 *
 * @example A write whose expectation did not hold gives its version back
 * ```typescript
 * const written = database.transaction(() => {
 *   const version = nextOfCounter(database, 'acme', 'metadata')
 *   const changed = database.run('UPDATE documents SET version = ?1 WHERE tenant = ?2 AND id = ?3 AND version = ?4', version, 'acme', 'clock', 7)
 *   return changed === 1 ? kept(true) : undone(false)
 * })
 * ```
 */
export function undone<Result>(result: Result): Verdict<Result> {
  return { commit: false, result }
}

/**
 * Turns whatever the engine threw into the failure a store rejects with. The engine's own message never leaves this function.
 *
 * @param error - What a call of the engine, or a stand-in for it, threw.
 * @returns The failure: a store's own is passed on; a busy database is `store-busy`, a full volume `store-full`, a damaged file `store-corrupt`,
 * a closed handle `store-closed`, and anything else `store-failed`.
 *
 * @example A write lock that did not come free within the busy timeout
 * ```typescript
 * engineFailure(Object.assign(new Error('database is locked'), { code: 'ERR_SQLITE_ERROR', errcode: 5 })).code // 'store-busy'
 * engineFailure(new Error('anything else')).code // 'store-failed'
 * ```
 */
export function engineFailure(error: unknown): StoreError {
  if (isStoreError(error)) {
    return error
  }
  if ((error as Record<string, unknown> | null | undefined)?.['code'] === 'ERR_INVALID_STATE') {
    return storeError('store-closed')
  }
  const result = resultCode(error)
  if (BUSY.includes(result)) {
    return storeError('store-busy')
  }
  if (result === FULL) {
    return storeError('store-full')
  }
  return storeError(CORRUPT.includes(result) ? 'store-corrupt' : 'store-failed')
}

/**
 * Parses JSON text a store wrote: a document, a payload, a retry policy or the detail of an audit record.
 *
 * @param text - The text as the file holds it.
 * @returns The value.
 * @throws {StoreError} `store-corrupt` for text that does not parse, which is not what the store wrote.
 *
 * @example Text the store wrote, and text something else left
 * ```typescript
 * storedJson('{"hook":"deploy"}') // { hook: 'deploy' }
 * storedJson('{"hook":') // throws the `store-corrupt` failure
 * ```
 */
export function storedJson(text: string): unknown {
  try {
    return parse(text)
  } catch {
    throw storeError('store-corrupt')
  }
}

/**
 * Draws the next value of one of a tenant's counters: the place of an audit record, the version of a document, the id of a job.
 * Each tenant counts for itself, so a value never tells how much another tenant wrote. It runs inside its caller's transaction,
 * and a transaction that is rolled back gives the value back.
 *
 * @param database - The open database, inside a transaction.
 * @param tenant - The tenant that counts.
 * @param name - Which counter: `audit`, `metadata` or `jobs`.
 * @returns The value, from 1.
 *
 * @example The place of a tenant's next audit record
 * ```typescript
 * const sequence = database.transaction(() => kept(nextOfCounter(database, 'acme', 'audit')))
 * ```
 */
export function nextOfCounter(database: Database, tenant: string, name: 'audit' | 'metadata' | 'jobs'): number {
  const row = database.get<CounterRow>(NEXT_OF_COUNTER, tenant, name)
  return (row as CounterRow).value
}

/**
 * Brings the schema of an open file up to date, in one `BEGIN IMMEDIATE`: the versions and the application id are read again inside it,
 * so that of two processes that open a new file together one runs the first script and the other finds it applied. A file with a higher
 * `user_version` runs no script and is used as it is, as long as its `readable_from` is not above this release's schema number.
 * A failure leaves the transaction to the close of the handle, which undoes it.
 *
 * @param handle - The handle, in write-ahead logging.
 * @param path - The database file, for the sentence of a refusal.
 * @param migrations - The scripts of this release, in order; its schema number is their count.
 * @param applicationId - The id of the opener's files; that of the four stores when left out.
 * @throws {SqliteOpenError} `ERR_STORE_SQLITE_FOREIGN_FILE` for a database another application created, `ERR_STORE_SQLITE_SCHEMA_NEWER` for a file a newer release changed in a way this one cannot read.
 *
 * @example Migrating a file as the open does
 * ```typescript
 * const handle = openFile(engine, settings, Date.now, (opened) => migrate(opened, settings.path, MIGRATIONS))
 * ```
 */
export function migrate(handle: SqliteDatabase, path: string, migrations: readonly string[], applicationId?: number): void {
  handle.exec('BEGIN IMMEDIATE')
  if (isForeignFile(handle, applicationId)) {
    throw foreignFile(path)
  }
  const { user_version: version } = handle.prepare('PRAGMA user_version').get() as Record<string, number>
  const hasMeta = handle.prepare("SELECT 1 AS present FROM sqlite_schema WHERE type = 'table' AND name = 'meta'").get() !== undefined
  const readableFrom = hasMeta
    ? (handle.prepare("SELECT value FROM meta WHERE name = 'readable_from'").get() as Record<string, number> | undefined)?.['value']
    : undefined
  if (readableFrom !== undefined && readableFrom > migrations.length) {
    throw sqliteOpenError(
      'ERR_STORE_SQLITE_SCHEMA_NEWER',
      `The database was changed by a newer release in a way this one cannot read (readable from schema ${readableFrom}, this release is schema ${migrations.length}): ${path}.`
    )
  }
  for (let script = version + 1; script <= migrations.length; script += 1) {
    handle.exec(migrations[script - 1])
    handle.exec(`PRAGMA user_version = ${script}`)
  }
  handle.exec('COMMIT')
}

/**
 * Opens a database file and wraps its handle for the stores: every statement is prepared once and reused, every failure of the engine is mapped to a store's,
 * and once the database is ended every access rejects with `store-closed`.
 *
 * @param engine - The module `node:sqlite`, or a stand-in for it.
 * @param settings - The path, the busy timeout and the flush setting.
 * @param clock - The stores' clock, in milliseconds.
 * @param migrations - The scripts of the schema; this release's own when left out.
 * @returns The database, frozen.
 * @throws {SqliteOpenError} Whatever the open or the migration refused the file with.
 *
 * @example Opening a database and running one statement on it
 * ```typescript
 * const database = openDatabase(requireEngine(undefined, undefined), { path: '/var/lib/app/store.db', busyTimeoutMs: 500, synchronous: 'normal' }, Date.now)
 * database.get<{ value: number }>("SELECT value FROM meta WHERE name = 'readable_from'") // { value: 1 }
 * database.close()
 * ```
 */
export function openDatabase(
  engine: SqliteModule,
  settings: OpenSettings,
  clock: () => number,
  migrations: readonly string[] = MIGRATIONS
): Database {
  const handle = openFile(engine, settings, clock, (opened) => migrate(opened, settings.path, migrations, settings.applicationId))
  const statements = createMap<string, SqliteStatement>()
  let ended = false

  const guarded = <Result>(access: () => Result): Result => {
    if (ended) {
      throw storeError('store-closed')
    }
    try {
      return access()
    } catch (error) {
      throw engineFailure(error)
    }
  }
  const statement = (sql: string): SqliteStatement => {
    const known = statements.get(sql)
    if (known !== undefined) {
      return known
    }
    const prepared = handle.prepare(sql)
    statements.set(sql, prepared)
    return prepared
  }

  return freeze({
    now: () => floor(clock()),
    // why: the engine counts in a big integer only for a statement told to read them, and no statement of the stores is
    run: (sql: string, ...parameters: readonly SqliteValue[]) => guarded(() => statement(sql).run(...parameters).changes as number),
    get: <Row>(sql: string, ...parameters: readonly SqliteValue[]) => guarded(() => statement(sql).get(...parameters) as Row | undefined),
    all: <Row>(sql: string, ...parameters: readonly SqliteValue[]) => guarded(() => statement(sql).all(...parameters) as Row[]),
    transaction: <Result>(body: () => Verdict<Result>) =>
      guarded(() => {
        handle.exec('BEGIN IMMEDIATE')
        try {
          const verdict = body()
          handle.exec(verdict.commit ? 'COMMIT' : 'ROLLBACK')
          return verdict.result
        } catch (error) {
          try {
            handle.exec('ROLLBACK')
          } catch {
            // why: the transaction is over either way, and the failure that ended it is the one to pass on
          }
          throw error
        }
      }),
    end: () => {
      ended = true
    },
    close: () => {
      ended = true
      try {
        handle.close()
      } catch {
        throw storeError('store-failed')
      }
    },
  })
}
