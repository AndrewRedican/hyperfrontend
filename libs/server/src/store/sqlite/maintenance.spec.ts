import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { FailureEvent, TurnEvent } from '../../service/events'
import type { TurnContext } from '../../service/schedule-options'
import type { Database } from './database'
import type { SqliteModule } from './driver'
import { join } from 'node:path'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { bytesOf, codeOf } from '../__test-utils__/harness'
import { queuePolicy } from '../jobs-job'
import { engineError, standInEngine } from './__test-utils__/stand-in-engine'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'
import { openDatabase } from './database'
import { sqliteJobQueue } from './jobs-sqlite'
import { inBatches, maintenanceReport, reaperTurn, sweepTurn } from './maintenance'

const directory = useTempDir({ prefix: 'hf-sqlite-maintenance-' })

/** A turn's context that records what the turn annotated. */
interface RecordingContext {
  /** The context handed to the turn. */
  readonly context: TurnContext
  /** What the turn annotated, by name. */
  readonly annotations: Record<string, unknown>
  /** Aborts the turn's signal. */
  abort(): void
}

/**
 * Names the database file of the running test.
 *
 * @returns The path below the test's directory.
 */
const file = (): string => join(directory.path, 'store.db')

/**
 * Opens the database of the running test on a clock.
 *
 * @param clock - The stores' clock.
 * @returns The database.
 */
const opened = (clock: HandClock): Database =>
  openDatabase(engine() as unknown as SqliteModule, { path: file(), busyTimeoutMs: 500, synchronous: 'normal' }, clock.now)

/**
 * Builds the context of a turn a spec runs by hand.
 *
 * @returns The context, what it recorded and the way to abort it.
 */
const recordingContext = (): RecordingContext => {
  const controller = new AbortController()
  const annotations: Record<string, unknown> = {}
  return {
    context: { signal: controller.signal, annotate: (name, value) => void (annotations[name] = value) },
    annotations,
    abort: () => controller.abort(),
  }
}

/**
 * Writes key-value rows straight into the file, in one transaction.
 *
 * @param count - How many rows.
 * @param expiresAt - Their expiry, or `null` for none.
 * @param prefix - What their keys start with.
 */
const writeEntries = (count: number, expiresAt: number | null, prefix: string): void => {
  withHandle(file(), (handle) => {
    const insert = handle.prepare("INSERT INTO kv (tenant, key, value, created_at, expires_at) VALUES ('acme', ?1, x'01', 1, ?2)")
    handle.exec('BEGIN')
    for (let index = 0; index < count; index += 1) {
      insert.run(`${prefix}${index}`, expiresAt)
    }
    handle.exec('COMMIT')
  })
}

/**
 * Counts the key-value rows of the file through a plain handle.
 *
 * @returns How many rows the table holds, expired ones included.
 */
const entryRows = (): number => withHandle(file(), (handle) => handle.prepare('SELECT count(*) AS rows FROM kv').get()?.['rows'] as number)

/**
 * Builds a turn event as a schedule emits one.
 *
 * @param schedule - The schedule's name.
 * @param outcome - How the turn ended.
 * @param annotations - What the turn annotated.
 * @returns What a schedule would hand to its sink for such a turn.
 */
const turnEvent = (schedule: string, outcome: TurnEvent['outcome'], annotations: TurnEvent['annotations'] = {}): TurnEvent => ({
  type: 'turn',
  schedule,
  outcome,
  durationMs: 0,
  failures: 0,
  sinceCompletionMs: null,
  annotations,
})

describe('the sweep of the SQLite stores', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-16 deletes at its first turn the rows that expired while the file was closed', async () => {
    const first = openTempStores(directory.path)
    await first.stores.keyValue.set('acme', 'brief', bytesOf('value'), { ttlMs: 1000 })
    await first.stores.keyValue.set('acme', 'short', bytesOf('value'), { ttlMs: 2000 })
    await first.stores.keyValue.set('acme', 'lasting', bytesOf('value'))
    await first.stores.close()
    const { stores, clock } = openTempStores(directory.path)
    clock.shift(2000)
    await clock.run(0)
    const rows = withHandle(file(), (handle) => handle.prepare('SELECT key FROM kv').all())
    await stores.close()
    expect(rows).toEqual([{ key: 'lasting' }])
  })

  it('SQ-17 sweeps 1200 expired rows in three batches and leaves every other row', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(1200, clock.now(), 'expired-')
    writeEntries(3, clock.now() + 1, 'live-')
    writeEntries(2, null, 'lasting-')
    const run = jest.fn(database.run)
    const recording = recordingContext()
    const turn = sweepTurn({ ...database, run }, clock)(recording.context)
    await clock.run(0)
    await turn
    database.close()
    expect({ annotations: recording.annotations, left: entryRows(), batches: run.mock.calls.length }).toEqual({
      annotations: { swept: 1200 },
      left: 5,
      batches: 3,
    })
  })

  it('SQ-17 waits one timer of 0 ms on the injected clock between two batches', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(1200, clock.now(), 'expired-')
    const turn = sweepTurn(database, clock)(recordingContext().context)
    const afterFirst = { left: entryRows(), pending: clock.pending() }
    await clock.run(0)
    await turn
    database.close()
    expect(afterFirst).toEqual({ left: 700, pending: [0] })
  })

  it('SQ-17 sets a timer after each full batch and none after the last', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(1200, clock.now(), 'expired-')
    const leftAtTimer: number[] = []
    const counting = {
      ...clock,
      setTimeout: (callback: () => void, ms: number) => {
        leftAtTimer.push(entryRows())
        return clock.setTimeout(callback, ms)
      },
    }
    const turn = sweepTurn(database, counting)(recordingContext().context)
    await clock.run(0)
    await turn
    database.close()
    expect(leftAtTimer).toEqual([700, 200])
  })

  it('runs a second batch after one that was exactly full, and stops when it deletes nothing', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(500, clock.now(), 'expired-')
    const recording = recordingContext()
    const turn = sweepTurn(database, clock)(recording.context)
    await clock.run(0)
    await turn
    database.close()
    expect({ annotations: recording.annotations, left: entryRows() }).toEqual({ annotations: { swept: 500 }, left: 0 })
  })

  it('stops between two batches when the signal of its turn aborts, and leaves no timer on the clock', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(1200, clock.now(), 'expired-')
    const recording = recordingContext()
    const turn = sweepTurn(database, clock)(recording.context)
    recording.abort()
    await turn
    database.close()
    expect({ annotations: recording.annotations, left: entryRows(), pending: clock.pending() }).toEqual({
      annotations: { swept: 500 },
      left: 700,
      pending: [],
    })
  })

  it('reads the clock once for a whole turn', async () => {
    const clock = handClock()
    const database = opened(clock)
    writeEntries(600, clock.now(), 'expired-')
    const now = jest.fn(() => clock.now())
    const turn = sweepTurn({ ...database, now }, clock)(recordingContext().context)
    await clock.run(0)
    await turn
    database.close()
    expect(now).toHaveBeenCalledTimes(1)
  })

  it('SQ-41 reads the injected clock and never the system clock: an entry that is live by a clock years behind is still there after a sweep', async () => {
    const { stores, clock } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'live', bytesOf('value'), { ttlMs: 86400000 })
    await clock.run(0)
    const read = await stores.keyValue.get('acme', 'live')
    const behind = Date.now() - clock.now() > 86400000
    await stores.close()
    expect({ behind, rows: entryRows(), expiresAt: read?.expiresAt }).toEqual({ behind: true, rows: 1, expiresAt: 1700086400000 })
  })
})

describe('inBatches', () => {
  it('stops after 1000 batches of one turn, however many rows are left', async () => {
    const clock = handClock()
    const deleteBatch = jest.fn(() => 500)
    const turn = inBatches(deleteBatch, new AbortController().signal, clock)
    await clock.run(0)
    expect({ deleted: await turn, batches: deleteBatch.mock.calls.length, pending: clock.pending() }).toEqual({
      deleted: 500000,
      batches: 1000,
      pending: [],
    })
  })

  it('runs one batch and sets no timer when the batch is not full', async () => {
    const clock = handClock()
    expect({ deleted: await inBatches(() => 499, new AbortController().signal, clock), pending: clock.pending() }).toEqual({
      deleted: 499,
      pending: [],
    })
  })

  it('rejects with what a batch threw', async () => {
    const failure = new Error('the batch failed')
    const outcome = await inBatches(
      () => {
        throw failure
      },
      new AbortController().signal,
      handClock()
    ).catch((error: unknown) => error)
    expect(outcome).toBe(failure)
  })

  it('stops listening to the signal once its timer has fired', async () => {
    const clock = handClock()
    const controller = new AbortController()
    const remove = jest.spyOn(controller.signal, 'removeEventListener')
    const batches = [500, 500, 1]
    const turn = inBatches(() => batches.shift() as number, controller.signal, clock)
    await clock.run(0)
    await turn
    expect(remove.mock.calls.map(([type]) => type)).toEqual(['abort', 'abort'])
  })
})

describe('the reaper of the SQLite stores', () => {
  it('marks dead, hands back and purges in one turn, and annotates the three counts', async () => {
    const clock = handClock()
    const database = opened(clock)
    const jobs = sqliteJobQueue(database, { maxPayloadBytes: 1024, retry: queuePolicy({}), random: () => 0 })
    await jobs.enqueue('acme', 'webhooks', { name: 'old-dead' }, { retry: { attempts: 1 } })
    await jobs.retry((await jobs.lease('webhooks', { leaseMs: 1000 }))[0])
    clock.shift(5000)
    await jobs.enqueue('acme', 'webhooks', { name: 'new-dead' }, { retry: { attempts: 1 } })
    await jobs.retry((await jobs.lease('webhooks', { leaseMs: 1000 }))[0])
    await jobs.enqueue('acme', 'webhooks', { name: 'spent' }, { retry: { attempts: 1 } })
    await jobs.enqueue('acme', 'webhooks', { name: 'run-out' })
    await jobs.lease('webhooks', { leaseMs: 1000, limit: 2 })
    await jobs.enqueue('acme', 'webhooks', { name: 'held' })
    await jobs.lease('webhooks', { leaseMs: 5000 })
    clock.shift(1000)
    const recording = recordingContext()
    await reaperTurn(database, clock, 6000)(recording.context)
    const rows = database.all('SELECT payload, state, run_at, lease_until, ended_at FROM jobs ORDER BY seq')
    database.close()
    expect({ annotations: recording.annotations, rows }).toEqual({
      annotations: { dead: 1, released: 1, purged: 1 },
      rows: [
        { payload: '{"name":"new-dead"}', state: 'dead', run_at: 1700000005000, lease_until: null, ended_at: 1700000005000 },
        { payload: '{"name":"spent"}', state: 'dead', run_at: 1700000005000, lease_until: null, ended_at: 1700000006000 },
        { payload: '{"name":"run-out"}', state: 'ready', run_at: 1700000006000, lease_until: null, ended_at: null },
        { payload: '{"name":"held"}', state: 'leased', run_at: 1700000005000, lease_until: 1700000010000, ended_at: null },
      ],
    })
  })

  it('SQ-18 hands back a lease that ran out with no lease call, and marks a spent one dead', async () => {
    const { stores, clock, events } = openTempStores(directory.path, { reapEveryMs: 60000 })
    await stores.jobs.enqueue('acme', 'webhooks', { name: 'run-out' })
    await stores.jobs.enqueue('acme', 'webhooks', { name: 'spent' }, { retry: { attempts: 1 } })
    await stores.jobs.lease('webhooks', { leaseMs: 1000, limit: 2 })
    await clock.run(60000)
    const rows = withHandle(file(), (handle) => handle.prepare('SELECT payload, state FROM jobs ORDER BY seq').all())
    await stores.close()
    expect({ rows, reported: events.map((event) => (event.type === 'turn' ? event.annotations : event.code)) }).toEqual({
      rows: [
        { payload: '{"name":"run-out"}', state: 'ready' },
        { payload: '{"name":"spent"}', state: 'dead' },
      ],
      reported: [{ dead: 1, released: 1, purged: 0 }],
    })
  })

  it('undoes the marks of a turn whose hand-back failed', async () => {
    let failing = false
    const { stores, clock } = openTempStores(
      directory.path,
      { reapEveryMs: 60000 },
      {
        load: () =>
          standInEngine((sql, phase) => {
            if (failing && phase === 'run' && sql.startsWith("UPDATE jobs SET state = 'ready', run_at = lease_until")) {
              throw engineError(13)
            }
          }),
      }
    )
    await stores.jobs.enqueue('acme', 'webhooks', { name: 'spent' }, { retry: { attempts: 1 } })
    await stores.jobs.lease('webhooks', { leaseMs: 1000 })
    await clock.run(0)
    failing = true
    await clock.run(60000)
    failing = false
    const rows = withHandle(file(), (handle) => handle.prepare('SELECT state FROM jobs').all())
    await stores.close()
    expect(rows).toEqual([{ state: 'leased' }])
  })
})

describe('what the maintenance of the SQLite stores reports', () => {
  it('SQ-20 reports nothing for a sweep and a reaper that completed with no job dead', async () => {
    const { stores, clock, events } = openTempStores(directory.path, { sweepEveryMs: 1000, reapEveryMs: 1000 })
    await clock.run(3000)
    await stores.close()
    expect(events).toEqual([])
  })

  it('SQ-20 reports a sweep that met a held database as a failed turn with the code of the store, and tries again at the next turn', async () => {
    let busy = true
    const { stores, clock, events } = openTempStores(
      directory.path,
      { sweepEveryMs: 1000 },
      {
        load: () =>
          standInEngine((sql, phase) => {
            if (busy && phase === 'run' && sql.startsWith('DELETE FROM kv WHERE (tenant, key) IN')) {
              throw engineError(5)
            }
          }),
      }
    )
    await stores.keyValue.set('acme', 'brief', bytesOf('value'), { ttlMs: 1 })
    clock.shift(1)
    await clock.run(0)
    busy = false
    await clock.run(1000)
    await stores.close()
    expect({
      reported: events.map((event) => (event.type === 'turn' ? [event.schedule, event.outcome, event.annotations] : event.code)),
      left: entryRows(),
    }).toEqual({ reported: [['store-sweep', 'failed', { failure: 'store-busy' }]], left: 0 })
  })

  it('SQ-20 reports a reaper that could not take the write lock as a failed turn with the code of the store', async () => {
    let busy = false
    const { stores, clock, events } = openTempStores(
      directory.path,
      {},
      {
        load: () =>
          standInEngine((sql, phase) => {
            if (busy && phase === 'exec' && sql === 'BEGIN IMMEDIATE') {
              throw engineError(5)
            }
          }),
      }
    )
    busy = true
    await clock.run(0)
    busy = false
    await stores.close()
    expect(events.map((event) => (event.type === 'turn' ? [event.schedule, event.outcome, event.annotations] : event.code))).toEqual([
      ['store-reaper', 'failed', { failure: 'store-busy' }],
    ])
  })

  it('reports nothing when the stores were given no sink', async () => {
    const { stores, clock } = openTempStores(directory.path, { retry: { attempts: 1 } }, { report: undefined })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.lease('webhooks', { leaseMs: 1 })
    clock.shift(1)
    await clock.run(0)
    expect(await codeOf(stores.close())).toBe('resolved')
  })
})

// note: What the filter of the maintenance schedules lets through, and what it drops.
const NEWS: [string, TurnEvent | FailureEvent][] = [
  ['a failure event', { type: 'failure', code: 'schedule-turn-failed', name: 'Error', method: null, route: null, path: null }],
  ['a failed turn of the sweep', turnEvent('store-sweep', 'failed', { failure: 'store-busy' })],
  ['a stopped turn of the sweep', turnEvent('store-sweep', 'stopped')],
  ['a failed turn of the reaper', turnEvent('store-reaper', 'failed')],
  ['a completed turn of the reaper that marked a job dead', turnEvent('store-reaper', 'completed', { dead: 2, released: 0, purged: 0 })],
]

const NOT_NEWS: [string, TurnEvent][] = [
  ['a completed turn of the sweep', turnEvent('store-sweep', 'completed', { swept: 1200 })],
  ['a completed turn of the reaper that marked none dead', turnEvent('store-reaper', 'completed', { dead: 0, released: 3, purged: 9 })],
  ["a completed turn of the sweep that happens to carry the reaper's field", turnEvent('store-sweep', 'completed', { dead: 1 })],
]

describe('maintenanceReport', () => {
  it('is no sink at all when the service gave none', () => {
    expect(maintenanceReport(undefined)).toBeUndefined()
  })

  it.each(NEWS)('passes on %s', (_name, event) => {
    const report = jest.fn()
    maintenanceReport(report)?.(event)
    expect(report.mock.calls).toEqual([[event]])
  })

  it.each(NOT_NEWS)('drops %s', (_name, event) => {
    const report = jest.fn()
    maintenanceReport(report)?.(event)
    expect(report).not.toHaveBeenCalled()
  })
})
