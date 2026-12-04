import type { DatabaseSync } from 'node:sqlite'
import type { HandClock } from '../../../service/__test-utils__/hand-clock'
import type { FailureEvent, TurnEvent } from '../../../service/events'
import type { Harness, JobsHarness, KeyValueHarness, MetadataHarness, Opened } from '../../__test-utils__/conformance-api'
import type { AuditLog } from '../../contract'
import type { SqliteOptions } from '../options'
import type { SqliteDeps, SqliteStores } from '../stores'
import { join } from 'node:path'
import { handClock } from '../../../service/__test-utils__/hand-clock'
import { openSqliteStores } from '../stores'

/** The module `node:sqlite` as the platform types it, which the specs reach without an import a runtime that lacks it would fail on. */
export type Engine = typeof import('node:sqlite')

/** The stores of one file in a temporary directory, on a hand clock, with what a spec reads beside them. */
export interface TempStores {
  /** The clock the stores read and their two schedules set their timers on. */
  readonly clock: HandClock
  /** The stores under test. */
  readonly stores: SqliteStores
  /** The database file. */
  readonly path: string
  /** Every event the sweep and the reaper reported, in order. */
  readonly events: (TurnEvent | FailureEvent)[]
}

// note: The bounds every harness opens its stores with, small enough for a case to pass them with a few bytes.
const BOUND_BYTES = 1024

// note: How many files the harnesses have opened, which names the next one.
let files = 0

/**
 * Looks the engine up as the entry does, so that a spec file loads on a runtime without it and fails by name.
 *
 * @returns The module `node:sqlite`, or `undefined` where the runtime has none.
 *
 * @example The first test of every spec of the entry
 * ```typescript
 * expect(engine()).toBeDefined()
 * ```
 */
export function engine(): Engine {
  return process.getBuiltinModule('node:sqlite')
}

/**
 * Opens a plain handle of the engine on a file, beside the stores: a second connection that reads and changes the file behind their back.
 *
 * @param path - The database file.
 * @returns The handle, which the spec closes.
 *
 * @example Counting the rows a sweep left
 * ```typescript
 * const handle = plainHandle(opened.path)
 * const rows = handle.prepare('SELECT count(*) AS rows FROM kv').get()
 * handle.close()
 * ```
 */
export function plainHandle(path: string): DatabaseSync {
  const { DatabaseSync: Database } = engine()
  return new Database(path)
}

/**
 * Runs one piece of work on a plain handle and closes the handle whatever the work did.
 *
 * @param path - The database file.
 * @param work - The reads or the changes made through the handle.
 * @returns What the work returned.
 *
 * @example Reading a pragma of a file
 * ```typescript
 * const version = withHandle(path, (handle) => handle.prepare('PRAGMA user_version').get())
 * ```
 */
export function withHandle<Result>(path: string, work: (handle: DatabaseSync) => Result): Result {
  const handle = plainHandle(path)
  try {
    return work(handle)
  } finally {
    handle.close()
  }
}

/**
 * Opens the stores on a file in a directory, on a hand clock of their own unless one is handed in.
 *
 * @param root - The directory of the running test.
 * @param options - Options beside the path; a path given here replaces the file `store.db` of the directory.
 * @param deps - Boundaries that replace the hand clock's, such as a stand-in engine.
 * @returns The stores, their clock, the path of the file and the events their schedules reported.
 *
 * @example Stores whose sweep a spec drives
 * ```typescript
 * const opened = openTempStores(directory.path, { sweepEveryMs: 1000 })
 * await opened.clock.run(0)
 * await opened.stores.close()
 * ```
 */
export function openTempStores(root: string, options: Partial<SqliteOptions> = {}, deps: SqliteDeps = {}): TempStores {
  const clock = handClock()
  const events: (TurnEvent | FailureEvent)[] = []
  const path = options.path ?? join(root, 'store.db')
  const stores = openSqliteStores(
    { ...options, path },
    { now: clock.now, clock, random: () => 0, report: (event) => void events.push(event), ...deps }
  )
  return { clock, stores, path, events }
}

/**
 * Opens fresh stores for one conformance case and picks one of them.
 *
 * @param root - Answers the directory of the running test.
 * @param pick - Picks the store under test.
 * @returns The store, with `pass` shifting its clock and `close` closing the file.
 */
function openedOf<Store>(root: () => string, pick: (stores: SqliteStores) => Store): Opened<Store> {
  // why: a case may open a second store beside its own, and each must be empty
  files += 1
  const { clock, stores } = openTempStores(root(), {
    path: join(root(), `case-${files}.db`),
    maxValueBytes: BOUND_BYTES,
    maxDocumentBytes: BOUND_BYTES,
    maxPayloadBytes: BOUND_BYTES,
  })
  return { store: pick(stores), pass: async (ms) => clock.shift(ms), close: () => stores.close() }
}

/**
 * Builds the common members of a harness of one SQLite store.
 *
 * @param root - Answers the directory of the running test.
 * @param pick - Picks the store under test.
 * @returns The harness, exact to the millisecond on the hand clock.
 */
function harnessOf<Store>(root: () => string, pick: (stores: SqliteStores) => Store): Harness<Store> {
  return { label: 'sqlite', unitMs: 1, exact: true, open: async () => openedOf(root, pick) }
}

/**
 * Builds the harness of the SQLite key-value store. Every case opens a new file in the directory current at that moment.
 *
 * @param root - Answers the directory of the running test.
 * @returns The harness, whose stores accept values of 1024 bytes.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * keyValueConformance({ describe, it, expect }, sqliteKeyValueHarness(() => directory.path))
 * ```
 */
export function sqliteKeyValueHarness(root: () => string): KeyValueHarness {
  return { ...harnessOf(root, (stores) => stores.keyValue), maxValueBytes: BOUND_BYTES }
}

/**
 * Builds the harness of the SQLite audit log. Every case opens a new file in the directory current at that moment.
 *
 * @param root - Answers the directory of the running test.
 * @returns What `auditConformance` needs to open a fresh log for each case.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * auditConformance({ describe, it, expect }, sqliteAuditHarness(() => directory.path))
 * ```
 */
export function sqliteAuditHarness(root: () => string): Harness<AuditLog> {
  return harnessOf(root, (stores) => stores.audit)
}

/**
 * Builds the harness of the SQLite metadata store. Every case opens a new file in the directory current at that moment.
 *
 * @param root - Answers the directory of the running test.
 * @returns The harness, whose stores accept documents of 1024 bytes of JSON text.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * metadataConformance({ describe, it, expect }, sqliteMetadataHarness(() => directory.path))
 * ```
 */
export function sqliteMetadataHarness(root: () => string): MetadataHarness {
  return { ...harnessOf(root, (stores) => stores.metadata), maxDocumentBytes: BOUND_BYTES }
}

/**
 * Builds the harness of the SQLite job queue. The queue is opened with a `random` that returns 0, so a backoff is its largest value exactly,
 * and without a retry policy of its own. Every case opens a new file in the directory current at that moment.
 *
 * @param root - Answers the directory of the running test.
 * @returns The harness, whose queues accept payloads of 1024 bytes of JSON text.
 *
 * @example Registering the run on a temporary directory
 * ```typescript
 * const directory = useTempDir()
 * jobsConformance({ describe, it, expect }, sqliteJobsHarness(() => directory.path))
 * ```
 */
export function sqliteJobsHarness(root: () => string): JobsHarness {
  return { ...harnessOf(root, (stores) => stores.jobs), maxPayloadBytes: BOUND_BYTES }
}
