import type { LineQuery, LineStore } from '../line-store'
import type { SqliteLineDeps, SqliteLineOptions, SqliteLineStore } from './lines-sqlite'
import { join } from 'node:path'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { lineConformance } from '../__test-utils__/conformance-lines'
import { codeOf } from '../__test-utils__/harness'
import { engineError, standInEngine, thrownBy } from './__test-utils__/stand-in-engine'
import { openTempStores, withHandle } from './__test-utils__/temp-stores'
import { lineStatement, openSqliteLineStore } from './lines-sqlite'

const directory = useTempDir({ prefix: 'hf-sqlite-lines-' })

// note: How many files the spec has opened, which names the next one.
let files = 0

/**
 * Opens a store on a new file of the running test.
 *
 * @param options - Options beside the path.
 * @param deps - The boundaries of the store.
 * @returns The store.
 */
const opened = (options: Partial<SqliteLineOptions> = {}, deps: SqliteLineDeps = {}): SqliteLineStore => {
  files += 1
  return openSqliteLineStore({ path: join(directory.path, `lines-${files}.db`), ...options }, deps)
}

/**
 * Writes many lines of one writer, one a millisecond.
 *
 * @param store - The store under test.
 * @param source - The writer.
 * @param count - How many.
 * @returns What the append answers.
 */
const flood = (store: LineStore, source: string, count: number): Promise<void> =>
  store.append(
    source,
    Array.from({ length: count }, (_, at) => ({ at, line: `line ${at}` }))
  )

/**
 * Asks the engine how it would run the statement of a query.
 *
 * @param query - What is asked for.
 * @returns The plan, one line per step.
 */
const planOf = async (query: LineQuery): Promise<string[]> => {
  const path = join(directory.path, 'plan.db')
  await openSqliteLineStore({ path }).close()
  const { sql, parameters } = lineStatement(query)
  const plan = withHandle(path, (handle) => handle.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters))
  return plan.map((step) => `${step['detail']}`)
}

lineConformance(
  { describe, it, expect },
  {
    label: 'sqlite',
    unitMs: 1,
    exact: true,
    open: async () => {
      const store = opened()
      return { store, pass: async () => undefined, close: () => store.close() }
    },
  }
)

describe('openSqliteLineStore', () => {
  it('lists every option outside its bounds', () => {
    const options = { path: 'lines.db', busyTimeoutMs: 60001, synchronous: 'off', maxLines: 3 } as unknown as SqliteLineOptions
    expect(thrownBy(() => openSqliteLineStore(options))?.message).toBe(
      [
        'Invalid openSqliteLineStore options:',
        '  - "path" must be an absolute path.',
        '  - "busyTimeoutMs" must be an integer between 0 and 60000.',
        '  - "synchronous" must be "normal" or "full".',
        '  - "maxLines" is not an option.',
      ].join('\n')
    )
  })

  it('says which runtime it needs on one without the engine', () => {
    expect(thrownBy(() => opened({}, { nodeVersion: '22.24.0' }))?.code).toBe('ERR_STORE_SQLITE_UNAVAILABLE')
  })

  it('refuses the file of the four stores', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.close()
    expect(thrownBy(() => openSqliteLineStore({ path }))?.code).toBe('ERR_STORE_SQLITE_FOREIGN_FILE')
  })

  it('leaves a file the four stores refuse', async () => {
    const path = join(directory.path, 'store.db')
    await openSqliteLineStore({ path }).close()
    expect(thrownBy(() => openTempStores(directory.path))?.code).toBe('ERR_STORE_SQLITE_FOREIGN_FILE')
  })

  it.each(['normal', 'full'] as const)('keeps its lines across a restart with synchronous %s', async (synchronous) => {
    const path = join(directory.path, 'kept.db')
    const first = openSqliteLineStore({ path, synchronous })
    await first.append('gateway', [{ at: 7, line: 'started' }])
    await first.close()
    const second = openSqliteLineStore({ path })
    const found = await second.query({ limit: 1 })
    await second.close()
    expect(found).toEqual([{ at: 7, source: 'gateway', line: 'started' }])
  })

  it('puts its file in write-ahead logging', async () => {
    const path = join(directory.path, 'wal.db')
    await openSqliteLineStore({ path }).close()
    expect(withHandle(path, (handle) => handle.prepare('PRAGMA journal_mode').get())).toEqual({ journal_mode: 'wal' })
  })

  it('answers store-busy while another process holds the write lock', async () => {
    const path = join(directory.path, 'busy.db')
    const store = openSqliteLineStore({ path, busyTimeoutMs: 0 })
    const code = await withHandle(path, (handle) => {
      handle.exec('BEGIN IMMEDIATE')
      // why: the statement of an append runs before its promise exists, so the lock is held for all of it
      return codeOf(store.append('gateway', [{ at: 7, line: 'started' }]))
    })
    await store.close()
    expect(code).toBe('store-busy')
  })

  it('keeps no line of a batch the engine failed within', async () => {
    let inserts = 0
    const load = (): ReturnType<typeof standInEngine> =>
      standInEngine((sql, phase) => {
        inserts += phase === 'run' && sql.startsWith('INSERT INTO lines') ? 1 : 0
        if (inserts === 2) {
          inserts += 1
          throw engineError(13)
        }
      })
    const store = opened({}, { load })
    const code = await codeOf(
      store.append('gateway', [
        { at: 1, line: 'a' },
        { at: 2, line: 'b' },
      ])
    )
    const held = await store.sources()
    await store.close()
    expect({ code, held }).toEqual({ code: 'store-full', held: [] })
  })

  it('refuses every operation from the close on', async () => {
    const store = opened()
    const closing = store.close()
    const codes = await Promise.all([
      codeOf(store.append('gateway', [])),
      codeOf(store.query({ limit: 1 })),
      codeOf(store.sources()),
      codeOf(store.trim({ olderThan: 0, most: 1, share: 1 })),
    ])
    await closing
    expect(codes).toEqual(Array.from({ length: 4 }, () => 'store-closed'))
  })

  it('answers a second close with the first one', async () => {
    const store = opened()
    const first = store.close()
    expect(store.close()).toBe(first)
  })
})

describe('a trim of a SQLite store of lines', () => {
  it('yields between two batches and counts them together', async () => {
    const clock = handClock()
    const store = opened({}, { clock })
    await flood(store, 'gateway', 1200)
    const trimming = store.trim({ olderThan: 1100, most: 1200, share: 0 })
    await flushPromises()
    const [source] = await store.sources()
    await clock.run(0)
    const trimmed = await trimming
    await store.close()
    expect({ midway: source.lines, trimmed }).toEqual({ midway: 700, trimmed: 1100 })
  })

  it('takes a writer down to its share in batches', async () => {
    const clock = handClock()
    const store = opened({}, { clock })
    await flood(store, 'gateway', 1200)
    const trimming = store.trim({ olderThan: 0, most: 1000, share: 200 })
    await clock.run(0)
    const trimmed = await trimming
    const [source] = await store.sources()
    await store.close()
    expect({ trimmed, source }).toEqual({ trimmed: 1000, source: { source: 'gateway', lines: 200, oldest: 1000, newest: 1199 } })
  })

  it('ends with store-closed when the store closes under it', async () => {
    const clock = handClock()
    const store = opened({}, { clock })
    await flood(store, 'gateway', 1200)
    const trimming = codeOf(store.trim({ olderThan: 1100, most: 1200, share: 0 }))
    await flushPromises()
    await store.close()
    expect({ code: await trimming, timers: clock.pending() }).toEqual({ code: 'store-closed', timers: [] })
  })
})

describe('lineStatement', () => {
  it.each([
    ['the times without a writer', { since: 5, contains: 'a', limit: 3 }, ['SEARCH lines USING INDEX lines_time (at>? AND at<?)']],
    ['the writers with one', { source: 'gateway', limit: 3 }, ['SEARCH lines USING INDEX lines_source (source=? AND at>? AND at<?)']],
  ] as [string, LineQuery, string[]][])('reads by the index of %s and sorts nothing', async (_name, query, plan) => {
    expect(await planOf(query)).toEqual(plan)
  })
})
