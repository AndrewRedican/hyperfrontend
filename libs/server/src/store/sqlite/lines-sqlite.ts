import type { ServiceClock } from '../../service/clock'
import type { LineQuery, LineSource, LineStore, LineToStore, LineTrim, StoredLine } from '../line-store'
import type { SqliteModule, SqliteValue } from './driver'
import { isAbsolute } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../../service/clock'
import { checkOptions } from '../../service/option-checks'
import { refuse } from '../built-in-support'
import { LATEST_MS, lineAppendProblem, lineQueryProblem, lineTrimProblem } from '../line-store'
import { integerOptionProblem } from '../rules'
import { kept, openDatabase } from './database'
import { requireEngine } from './driver'
import { LINE_MIGRATIONS, LINES_APPLICATION_ID } from './lines-schema'
import { BATCH_ROWS, inBatches } from './maintenance'

/** What the SQLite store of lines is opened with. Only the path is required. */
export interface SqliteLineOptions {
  /** The database file: an absolute path in a directory that exists, and not the file of `openSqliteStores`. The file is created when it is not there. */
  readonly path: string
  /** How long a statement waits for another process's write lock, during which the event loop is blocked: an integer from 0 to 60000; 500 when omitted. While the file is being opened the wait is never less than 5000. */
  readonly busyTimeoutMs?: number
  /** `normal` can lose the last transactions to a power loss, never to a crash of the process; `full` flushes at every commit. `normal` when omitted. */
  readonly synchronous?: 'normal' | 'full'
}

/** Injectable boundaries of the SQLite store of lines, defaulted for production. */
export interface SqliteLineDeps {
  /** The clock that bounds the wait of the open, and whose timers a long trim yields on. Defaults to the system clock. */
  readonly clock?: ServiceClock
  /** Loads the engine. Defaults to `process.getBuiltinModule('node:sqlite')` where that function exists, else to nothing. */
  readonly load?: () => SqliteModule | undefined
  /** The running version of Node.js. Defaults to `process.versions.node`. */
  readonly nodeVersion?: string
}

/** A store of lines in a SQLite file. Frozen. */
export interface SqliteLineStore extends LineStore {
  /**
   * Closes the file. From the call on every operation rejects with `store-closed`, a trim under way included.
   *
   * @returns A promise that resolves once the file is closed; the second call returns the first one's promise.
   */
  close(): Promise<void>
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['path', 'busyTimeoutMs', 'synchronous'])

const APPEND = 'INSERT INTO lines (at, source, line) VALUES (?1, ?2, ?3)'

const SOURCES = 'SELECT source, COUNT(*) AS lines, MIN(at) AS oldest, MAX(at) AS newest FROM lines GROUP BY source ORDER BY source'

const TRIM_AGE = `DELETE FROM lines WHERE seq IN (SELECT seq FROM lines WHERE at < ?1 ORDER BY at, seq LIMIT ${BATCH_ROWS})`

// how: the newest line of a writer beyond its share. What is as old or older goes, so however many trims run at once, none of them reaches the share
const BEYOND_SHARE = 'SELECT at, seq FROM lines WHERE source = ?1 ORDER BY at DESC, seq DESC LIMIT 1 OFFSET ?2'

const TRIM_SHARE = `DELETE FROM lines WHERE seq IN (SELECT seq FROM lines WHERE source = ?1 AND (at, seq) <= (?2, ?3) ORDER BY at, seq LIMIT ${BATCH_ROWS})`

/** Where a line stands in the order of the store. */
interface LinePlace {
  /** When it was written. */
  readonly at: number
  /** The order of its arrival. */
  readonly seq: number
}

/** A statement and the values bound to it. */
export interface LineStatement {
  /** The statement. */
  readonly sql: string
  /** The values, in the order of its parameters. */
  readonly parameters: readonly SqliteValue[]
}

/**
 * Writes the statement of a query, which reads the newest line first. It names only the conditions that were given, so that the engine takes the
 * index of the writers for a query that names one, the index of the times for a query that does not, and sorts for neither.
 *
 * @param query - The query, already judged.
 * @returns The statement and its values.
 *
 * @example The newest two lines of one writer
 * ```typescript
 * const { sql, parameters } = lineStatement({ source: 'gateway', limit: 2 })
 * database.all<StoredLine>(sql, ...parameters)
 * ```
 */
export function lineStatement(query: LineQuery): LineStatement {
  const { since = 0, until = LATEST_MS + 1, source, contains = '', limit } = query
  const one = source === undefined ? { sql: '', values: [] } : { sql: 'source = ? AND ', values: [source] }
  // why: `instr` compares text as it is, where LIKE would read `%` and `_` as wildcards and fold the case
  const sought = contains === '' ? { sql: '', values: [] } : { sql: ' AND instr(line, ?) > 0', values: [contains] }
  return {
    sql: `SELECT at, source, line FROM lines WHERE ${one.sql}at >= ? AND at < ?${sought.sql} ORDER BY at DESC, seq DESC LIMIT ?`,
    parameters: [...one.values, since, until, ...sought.values, limit],
  }
}

/**
 * Opens a store of lines in a SQLite file of its own, apart from the four stores of `openSqliteStores`: lines come in their tens of thousands, are
 * asked by time and by writer, and are forgotten, so they share neither a write lock nor a backup with records that are kept.
 * Opening is synchronous, so a start function can call it and fail readably. It holds no timer: whoever opened it calls `trim` on a schedule.
 * A trim deletes 500 lines at a time and lets the process serve between two batches; it deletes at most 500000 lines for their age and as many of
 * each writer, and leaves the rest to the next trim. The file does not shrink, its freed pages are used again.
 *
 * @param options - The path of the file, and optionally the busy timeout and the flush setting.
 * @param deps - The clock and the lookup of the engine; the system's own when omitted.
 * @returns The store and its close, frozen.
 * @throws {TypeError} `Invalid openSqliteLineStore options:` and one line per option outside its bounds and per member that is no option.
 * @throws {Error} With the codes of `openSqliteStores`. The file of the four stores is refused as a foreign one, `ERR_STORE_SQLITE_FOREIGN_FILE`.
 *
 * @example Keeping a week of lines, and no more than 400000 of them
 * ```typescript
 * import { openSqliteLineStore } from '@hyperfrontend/server/store/sqlite'
 *
 * const lines = openSqliteLineStore({ path: '/var/lib/logs/lines.db' })
 * await lines.append('gateway', [{ at: Date.now(), line: 'started port=8080' }])
 * await lines.query({ since: Date.now() - 3600000, contains: 'status=5', limit: 200 })
 * await lines.trim({ olderThan: Date.now() - 604800000, most: 400000, share: 80000 })
 * await lines.close()
 * ```
 */
export function openSqliteLineStore(options: SqliteLineOptions, deps: SqliteLineDeps = {}): SqliteLineStore {
  checkOptions('openSqliteLineStore', options, OPTIONS, (given) => [
    typeof given['path'] === 'string' && isAbsolute(given['path']) ? null : '"path" must be an absolute path.',
    integerOptionProblem('busyTimeoutMs', given['busyTimeoutMs'], 0, 60000),
    given['synchronous'] === undefined || given['synchronous'] === 'normal' || given['synchronous'] === 'full'
      ? null
      : '"synchronous" must be "normal" or "full".',
  ])
  const { path, busyTimeoutMs = 500, synchronous = 'normal' } = options
  const { clock = systemClock } = deps
  const settings = { path, busyTimeoutMs, synchronous, applicationId: LINES_APPLICATION_ID }
  const database = openDatabase(requireEngine(deps.load, deps.nodeVersion), settings, () => clock.now(), LINE_MIGRATIONS)
  const ending = new AbortController()
  let closing: Promise<void> | null = null
  const sources = (): LineSource[] => database.all<LineSource>(SOURCES).map((row) => ({ ...row }))
  const end = async (): Promise<void> => {
    ending.abort()
    database.close()
  }

  return freeze({
    append: async (source: string, lines: readonly LineToStore[]) => {
      refuse(lineAppendProblem(source, lines))
      database.transaction(() => {
        for (const { at, line } of lines) {
          database.run(APPEND, at, source, line)
        }
        return kept(undefined)
      })
    },
    query: async (query: LineQuery) => {
      refuse(lineQueryProblem(query))
      const { sql, parameters } = lineStatement(query)
      return database
        .all<StoredLine>(sql, ...parameters)
        .reverse()
        .map((row) => freeze({ ...row }))
    },
    sources: async () => sources(),
    trim: async (trim: LineTrim) => {
      refuse(lineTrimProblem(trim))
      let trimmed = await inBatches(() => database.run(TRIM_AGE, trim.olderThan), ending.signal, clock)
      const held = sources()
      if (held.reduce((sum, { lines }) => sum + lines, 0) > trim.most) {
        // how: every boundary is found in the turn that counted, before the first batch lets another operation in
        const beyond = held
          .filter(({ lines }) => lines > trim.share)
          .map(({ source }) => ({ source, ...(database.get<LinePlace>(BEYOND_SHARE, source, trim.share) as LinePlace) }))
        for (const { source, at, seq } of beyond) {
          trimmed += await inBatches(() => database.run(TRIM_SHARE, source, at, seq), ending.signal, clock)
        }
      }
      return trimmed
    },
    close: () => {
      closing ??= end()
      return closing
    },
  })
}
