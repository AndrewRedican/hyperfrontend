import type { ServiceClock } from '../../service/clock'
import type { FailureEvent, TurnEvent } from '../../service/events'
import type { AuditLog, JobQueue, KeyValueStore, MetadataStore } from '../contract'
import type { SqliteModule } from './driver'
import type { SqliteOptions } from './options'
import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { random as mathRandom } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { systemClock } from '../../service/clock'
import { startSchedule } from '../../service/schedule'
import { refuse } from '../built-in-support'
import { sqliteAuditLog } from './audit-sqlite'
import { openDatabase } from './database'
import { requireEngine } from './driver'
import { sqliteJobQueue } from './jobs-sqlite'
import { sqliteKeyValueStore } from './kv-sqlite'
import { maintenanceReport, REAPER_SCHEDULE, reaperTurn, SWEEP_SCHEDULE, sweepTurn } from './maintenance'
import { sqliteMetadataStore } from './metadata-sqlite'
import { resolveSqliteOptions } from './options'

/** Injectable boundaries of the SQLite stores, defaulted for production. */
export interface SqliteDeps {
  /** The stores' clock: wall time in milliseconds. Defaults to `Date.now`. */
  readonly now?: () => number
  /** The timers of the sweep and the reaper. Defaults to the system clock. */
  readonly clock?: ServiceClock
  /** A number from 0 up to 1, for the jitter of a backoff. Defaults to `Math.random`. */
  readonly random?: () => number
  /** Receives what the sweep and the reaper report (a failure, a turn that did not complete, a reaper's turn that marked a job dead) and one failure with the code `store-corrupt` for each job a lease found unreadable and ended. Nothing is reported when omitted. */
  readonly report?: (event: TurnEvent | FailureEvent) => void
  /** Loads the engine. Defaults to `process.getBuiltinModule('node:sqlite')` where that function exists, else to nothing. */
  readonly load?: () => SqliteModule | undefined
  /** The running version of Node.js. Defaults to `process.versions.node`. */
  readonly nodeVersion?: string
}

/** The four stores of one SQLite file. Frozen. */
export interface SqliteStores {
  /** The key-value store. */
  readonly keyValue: KeyValueStore
  /** The audit log. */
  readonly audit: AuditLog
  /** The metadata store. */
  readonly metadata: MetadataStore
  /** The job queue. */
  readonly jobs: JobQueue
  /**
   * Writes a complete, compacted copy of the database, consistent as of one moment, to a new file. Blocks the event loop while it runs.
   * The copy holds every tenant, so it is an operator's operation. Blobs and audit files are not in it: those directories are copied by a file tool.
   *
   * @param target - An absolute path in a directory that exists, at which no file is yet.
   * @returns A promise that resolves once the copy is written; it rejects with `store-argument-invalid` for a path that is not absolute or a file that exists.
   */
  backup(target: string): Promise<void>
  /**
   * Ends the sweep and the reaper, then closes the file. From the call on every operation of the stores rejects with `store-closed`.
   *
   * @returns A promise that resolves once the file is closed; the second call returns the first one's promise.
   */
  close(): Promise<void>
}

/**
 * Opens the four stores that live in one SQLite file: brings the file's schema up to date and starts the two maintenance schedules,
 * the sweep of expired entries and the reaper of run-out leases. It is synchronous, so a start function can call it and fail readably.
 * It needs `node:sqlite`, which Node.js provides from version 24: on an earlier version the entry still loads, and this function throws the sentence that says so.
 * Every statement runs on the calling thread, so a write waits for another process's write lock with the event loop blocked, for at most `busyTimeoutMs`.
 *
 * @param options - The path of the file, and optionally the busy timeout, the flush setting, the bounds, the retry policy and the maintenance intervals.
 * @param deps - The clock, the timers, the random source, the sink of the maintenance schedules and the lookup of the engine; the system's own when omitted.
 * @returns The stores, a backup and one close, frozen.
 * @throws {TypeError} `Invalid openSqliteStores options:` and one line per option outside its bounds and per member that is no option.
 * @throws {Error} With the code `ERR_STORE_SQLITE_UNAVAILABLE` where the runtime has no engine, `ERR_STORE_SQLITE_FOREIGN_FILE` for a database another application created,
 * `ERR_STORE_SQLITE_WAL_UNAVAILABLE` for a volume without write-ahead logging, `ERR_STORE_SQLITE_SCHEMA_NEWER` for a file a newer release changed in a way this one cannot read,
 * and `ERR_STORE_SQLITE_OPEN_FAILED` for any other failure of the open, such as a file that is no database, a database another process holds or a path that cannot be opened,
 * each with a sentence of its own. The handle is closed before any of them is thrown.
 *
 * @example Opening the stores in a service and closing them last
 * ```typescript
 * import { defineService, jsonResponse, startService } from '@hyperfrontend/server'
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 * import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
 *
 * export const service = defineService({
 *   environment: defineEnvironment({}),
 *   start: async (values, context) => {
 *     const stores = openSqliteStores({ path: '/var/lib/app/store.db' }, { report: context.report })
 *     const steps = [() => jsonResponse(200, { ready: true })]
 *     const handle = await startService({ port: 8080, steps }, { report: context.report }).catch(async (error: unknown) => {
 *       await stores.close()
 *       throw error
 *     })
 *     return {
 *       port: handle.port,
 *       close: async () => {
 *         await handle.close()
 *         await stores.close()
 *       },
 *     }
 *   },
 * })
 * ```
 *
 * @example A store that holds single-use entries flushes at every commit
 * ```typescript
 * import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
 *
 * const stores = openSqliteStores({ path: '/var/lib/app/store.db', synchronous: 'full' })
 * await stores.keyValue.set('acme', 'code/41c2', new TextEncoder().encode('sealed'), { ttlMs: 300000 })
 * const entry = await stores.keyValue.take('acme', 'code/41c2') // of two processes on the file, one gets it
 * await stores.close()
 * ```
 *
 * @example A backup to a new file
 * ```typescript
 * import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
 *
 * const stores = openSqliteStores({ path: '/var/lib/app/store.db' })
 * await stores.backup('/var/backups/app/store-2026-12-04.db') // rejects with `store-argument-invalid` when the file exists
 * await stores.close()
 * ```
 */
export function openSqliteStores(options: SqliteOptions, deps: SqliteDeps = {}): SqliteStores {
  const settings = resolveSqliteOptions(options)
  const { now = dateNow, clock = systemClock, random = mathRandom } = deps
  const database = openDatabase(requireEngine(deps.load, deps.nodeVersion), settings, now)
  const boundaries = { clock, now, random, report: maintenanceReport(deps.report) }
  const sweep = startSchedule({ name: SWEEP_SCHEDULE, everyMs: settings.sweepEveryMs, turn: sweepTurn(database, clock) }, boundaries)
  const reaper = startSchedule(
    { name: REAPER_SCHEDULE, everyMs: settings.reapEveryMs, turn: reaperTurn(database, clock, settings.deadRetentionMs) },
    boundaries
  )
  let closing: Promise<void> | null = null
  const end = async (): Promise<void> => {
    // why: the flag is raised before anything is awaited, so no operation started after this call reaches the file
    database.end()
    await promiseAll([sweep.close(), reaper.close()])
    database.close()
  }

  return freeze({
    keyValue: sqliteKeyValueStore(database, settings.maxValueBytes),
    audit: sqliteAuditLog(database),
    metadata: sqliteMetadataStore(database, settings.maxDocumentBytes),
    jobs: sqliteJobQueue(database, { maxPayloadBytes: settings.maxPayloadBytes, retry: settings.retry, random, report: deps.report }),
    backup: async (target: string) => {
      // why: the engine refuses a file that exists with a result that says nothing, so the target is tested before the statement runs
      refuse(typeof target === 'string' && isAbsolute(target) && !existsSync(target) ? null : 'store-argument-invalid')
      database.run('VACUUM INTO ?1', target)
    },
    close: () => {
      closing ??= end()
      return closing
    },
  })
}
