import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * The part of `node:sqlite` the entry uses, so that a spec can stand in for it. It mirrors the engine and may gain a member in a minor release:
 * a stand-in wraps the real module and replaces what it needs, so that a new member reaches it untouched.
 */
export interface SqliteModule {
  /** Opens the database file at a path, creating it when it is not there. */
  readonly DatabaseSync: new (path: string) => SqliteDatabase
}

/** One open handle on a database file, as the engine gives it. */
export interface SqliteDatabase {
  /** Runs one or more statements that take no parameter and return no row. */
  exec(sql: string): void
  /** Compiles one statement for repeated use. */
  prepare(sql: string): SqliteStatement
  /** Closes the handle. A second call throws. */
  close(): void
}

/** One compiled statement, as the engine gives it. */
export interface SqliteStatement {
  /** Runs the statement and reports how many rows it changed. */
  run(...parameters: readonly SqliteValue[]): SqliteChanges
  /** Runs the statement and returns its first row, or `undefined` when it has none. */
  get(...parameters: readonly SqliteValue[]): unknown
  /** Runs the statement and returns every row. */
  all(...parameters: readonly SqliteValue[]): unknown[]
}

/** What running a statement reports. */
export interface SqliteChanges {
  /** How many rows the statement inserted, updated or deleted. */
  readonly changes: number | bigint
}

/** A value bound to a parameter of a statement. */
export type SqliteValue = string | number | Uint8Array | null

/** Every code `openSqliteStores` throws with, beside the `TypeError` of an option outside its bounds. */
export type SqliteOpenErrorCode =
  | 'ERR_STORE_SQLITE_UNAVAILABLE'
  | 'ERR_STORE_SQLITE_FOREIGN_FILE'
  | 'ERR_STORE_SQLITE_WAL_UNAVAILABLE'
  | 'ERR_STORE_SQLITE_SCHEMA_NEWER'
  | 'ERR_STORE_SQLITE_OPEN_FAILED'

/** What `openSqliteStores` throws when the file cannot be opened as the stores' own: a sentence written to be read, and a code. */
export interface SqliteOpenError extends Error {
  /** Which refusal or failure of the open it is. */
  readonly code: SqliteOpenErrorCode
}

/** The part of the `process` object the default lookup of the engine reads. */
export interface BuiltinHost {
  /** Returns a built-in module by its name, or `undefined` for one this runtime does not have. Absent on a runtime older than the function. */
  readonly getBuiltinModule?: (id: string) => unknown
}

// note: The first major version of Node.js the entry runs on; no leg runs its specs on an earlier one, where the engine is absent or experimental.
const FLOOR_MAJOR = 24

/**
 * Builds an error of the open: an `Error` with an upper-case code and a sentence written to be read ahead of a service's started line.
 *
 * @param code - Which refusal or failure it is.
 * @param message - The sentence, which may name the path of the file and never holds anything of its content.
 * @returns The error, ready to throw.
 *
 * @example The refusal of a database another application created
 * ```typescript
 * const error = sqliteOpenError('ERR_STORE_SQLITE_FOREIGN_FILE', 'The file is a database this package did not create: /var/lib/app/other.db.')
 * error.code // 'ERR_STORE_SQLITE_FOREIGN_FILE'
 * ```
 */
export function sqliteOpenError(code: SqliteOpenErrorCode, message: string): SqliteOpenError {
  return assign(createError(message), { code })
}

/**
 * Tells whether a thrown value is one of the errors of the open, which is passed on as it is where an engine's failure would be reworded.
 *
 * @param value - Whatever a step of the open threw.
 * @returns `true` for an `Error` whose code is one of the entry's own.
 *
 * @example Telling a refusal of the entry from a failure of the engine
 * ```typescript
 * isSqliteOpenError(sqliteOpenError('ERR_STORE_SQLITE_OPEN_FAILED', 'The database file could not be opened: /var/lib/app/store.db.')) // true
 * isSqliteOpenError(new Error('unable to open database file')) // false
 * ```
 */
export function isSqliteOpenError(value: unknown): value is SqliteOpenError {
  const code: unknown = (value as SqliteOpenError | null | undefined)?.code
  return typeof code === 'string' && code.startsWith('ERR_STORE_SQLITE_')
}

/**
 * Looks the engine up on a process object, without an import a runtime that lacks the module would fail on while it loads the entry.
 *
 * @param host - The process object, or a stand-in for one.
 * @returns The module `node:sqlite`, or `undefined` where the process has no lookup of built-in modules or the lookup knows no such module.
 *
 * @example The lookup on the running process and on one that predates it
 * ```typescript
 * defaultLoad(process) // the module on Node.js 24, undefined on Node.js 18
 * defaultLoad({}) // undefined
 * ```
 */
export function defaultLoad(host: BuiltinHost): SqliteModule | undefined {
  return typeof host.getBuiltinModule === 'function' ? (host.getBuiltinModule('node:sqlite') as SqliteModule | undefined) : undefined
}

/**
 * Obtains the engine, or says in one readable sentence why this runtime has none. The floor is judged by the version's major as well as by the module,
 * since no leg runs the entry on a version where the module exists and is still experimental.
 *
 * @param load - Looks the engine up; the lookup on the running process when left out.
 * @param nodeVersion - The running version of Node.js; the process's own when left out.
 * @returns The module `node:sqlite`, or whatever the lookup stood in for it.
 * @throws {SqliteOpenError} `ERR_STORE_SQLITE_UNAVAILABLE` when the version's major is below 24 or is no number, or the lookup returns nothing.
 *
 * @example A runtime below the floor
 * ```typescript
 * requireEngine(undefined, '18.0.0')
 * // throws Error: @hyperfrontend/server/store/sqlite needs node:sqlite, which Node.js 18.0.0 does not provide. It runs on Node.js 24 or later; ...
 * ```
 */
export function requireEngine(load: (() => SqliteModule | undefined) | undefined, nodeVersion: string | undefined): SqliteModule {
  const version = nodeVersion ?? process.versions.node
  // why: a version that is no number compares as false, so it is refused as one below the floor is
  const engine = parseInt(version, 10) >= FLOOR_MAJOR ? (load ?? (() => defaultLoad(process)))() : undefined
  if (typeof engine?.DatabaseSync !== 'function') {
    throw sqliteOpenError(
      'ERR_STORE_SQLITE_UNAVAILABLE',
      `@hyperfrontend/server/store/sqlite needs node:sqlite, which Node.js ${version} does not provide. It runs on Node.js 24 or later; on earlier versions use the memory and file built-ins of @hyperfrontend/server/store.`
    )
  }
  return engine
}
