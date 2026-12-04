import type { Lease, ScheduleMemory } from '../../service/schedule-contract'
import type { LeasedJob } from '../contract'
import type { SqliteStores } from './stores'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { pending } from '../../service/__test-utils__/schedule-kit'
import { startSchedule } from '../../service/schedule'
import { bytesOf, codeOf } from '../__test-utils__/harness'
import { isStoreError } from '../store-error'
import { engineError, standInEngine } from './__test-utils__/stand-in-engine'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'
import { openSqliteStores } from './stores'

const directory = useTempDir({ prefix: 'hf-sqlite-close-' })

const JOB: LeasedJob = {
  tenant: 'acme',
  queue: 'webhooks',
  id: '1',
  payload: null,
  createdAt: 1700000000000,
  attempt: 1,
  maxAttempts: 5,
  delivery: 1,
  leaseUntil: 1700000030000,
}

// note: One call of every operation of the four stores and of the backup, each with arguments inside their rules.
const OPERATIONS: [string, (stores: SqliteStores) => Promise<unknown>][] = [
  ['keyValue.get', (stores) => stores.keyValue.get('acme', 'key')],
  ['keyValue.set', (stores) => stores.keyValue.set('acme', 'key', bytesOf('value'))],
  ['keyValue.delete', (stores) => stores.keyValue.delete('acme', 'key')],
  ['keyValue.compareAndSet from absent to a value', (stores) => stores.keyValue.compareAndSet('acme', 'key', null, bytesOf('value'))],
  ['keyValue.compareAndSet from absent to absent', (stores) => stores.keyValue.compareAndSet('acme', 'key', null, null)],
  ['keyValue.compareAndSet from a value to a value', (stores) => stores.keyValue.compareAndSet('acme', 'key', bytesOf('a'), bytesOf('b'))],
  ['keyValue.compareAndSet from a value to absent', (stores) => stores.keyValue.compareAndSet('acme', 'key', bytesOf('a'), null)],
  ['keyValue.take', (stores) => stores.keyValue.take('acme', 'key')],
  ['audit.append', (stores) => stores.audit.append('acme', { action: 'push', actor: null })],
  ['audit.read', (stores) => stores.audit.read('acme')],
  ['metadata.get', (stores) => stores.metadata.get('acme', 'releases', 'clock')],
  ['metadata.put that creates', (stores) => stores.metadata.put('acme', 'releases', 'clock', {}, null)],
  ['metadata.put that replaces', (stores) => stores.metadata.put('acme', 'releases', 'clock', {}, 1)],
  ['metadata.delete', (stores) => stores.metadata.delete('acme', 'releases', 'clock', 1)],
  ['metadata.list', (stores) => stores.metadata.list('acme', 'releases')],
  ['jobs.enqueue', (stores) => stores.jobs.enqueue('acme', 'webhooks', {})],
  ['jobs.lease', (stores) => stores.jobs.lease('webhooks', { leaseMs: 1000 })],
  ['jobs.complete', (stores) => stores.jobs.complete(JOB)],
  ['jobs.retry', (stores) => stores.jobs.retry(JOB)],
  ['backup', (stores) => stores.backup(join(directory.path, 'copy.db'))],
]

/**
 * Collects the rejections nobody handled while a piece of work ran, and for two turns of the event loop after it.
 *
 * @param work - The work under test.
 * @returns What the process reported as unhandled, by code or by message.
 */
const unhandledDuring = async (work: () => Promise<void>): Promise<string[]> => {
  const unhandled: string[] = []
  const listen = (reason: unknown): void => void unhandled.push(isStoreError(reason) ? reason.code : `${reason}`)
  process.on('unhandledRejection', listen)
  try {
    await work()
    for (let turn = 0; turn < 2; turn += 1) {
      await flushPromises()
      await new Promise((resolve) => setImmediate(resolve))
    }
  } finally {
    process.off('unhandledRejection', listen)
  }
  return unhandled
}

/**
 * Writes expired key-value rows straight into a file, in one transaction.
 *
 * @param path - The database file.
 * @param count - How many rows.
 */
const writeExpired = (path: string, count: number): void => {
  withHandle(path, (handle) => {
    const insert = handle.prepare("INSERT INTO kv (tenant, key, value, created_at, expires_at) VALUES ('acme', ?1, x'01', 1, 2)")
    handle.exec('BEGIN')
    for (let index = 0; index < count; index += 1) {
      insert.run(`expired-${index}`)
    }
    handle.exec('COMMIT')
  })
}

describe('close of the SQLite stores', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it.each(OPERATIONS)('SQ-25 rejects %s with store-closed after close()', async (_name, operation) => {
    const { stores } = openTempStores(directory.path)
    await stores.close()
    expect(await codeOf(operation(stores))).toBe('store-closed')
  })

  it.each(OPERATIONS)(
    'SQ-26 rejects %s with store-closed from the call of close() on, before its promise has resolved',
    async (_name, operation) => {
      const { stores } = openTempStores(directory.path)
      const closing = stores.close()
      const code = await codeOf(operation(stores))
      await closing
      expect(code).toBe('store-closed')
    }
  )

  it('still judges the arguments of an operation first once the stores are closed', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.close()
    expect(await codeOf(stores.keyValue.get('', 'key'))).toBe('store-argument-invalid')
  })

  it('SQ-27 returns the promise of the first call at a second close()', async () => {
    const { stores } = openTempStores(directory.path)
    const first = stores.close()
    const second = stores.close()
    await first
    expect(second).toBe(first)
  })

  it('SQ-28 leaves the timer of neither schedule on the clock when it closes before their first turn', async () => {
    const { stores, clock } = openTempStores(directory.path)
    await stores.close()
    expect(clock.pending()).toEqual([])
  })

  it('SQ-28 leaves the timer of neither schedule on the clock when it closes between two turns', async () => {
    const { stores, clock } = openTempStores(directory.path)
    await clock.run(0)
    await stores.close()
    expect(clock.pending()).toEqual([])
  })

  it('SQ-29 resolves during a sweep turn once the statement of the turn has run, and lets the turn run no further batch', async () => {
    const clock = handClock()
    const path = join(directory.path, 'store.db')
    let closing: Promise<void> | null = null
    const stores = openSqliteStores(
      { path },
      {
        now: clock.now,
        clock: {
          ...clock,
          setTimeout: (callback, ms) => {
            const handle = clock.setTimeout(callback, ms)
            // how: the timer a sweep sets after its first batch is the moment a service's stop meets a turn in flight
            if (closing === null && withHandle(path, (plain) => plain.prepare('SELECT count(*) AS rows FROM kv').get()?.['rows']) === 700) {
              closing = stores.close()
            }
            return handle
          },
        },
      }
    )
    writeExpired(path, 1200)
    await clock.run(0)
    await closing
    expect({
      closedDuringTheTurn: closing !== null,
      left: withHandle(path, (plain) => plain.prepare('SELECT count(*) AS rows FROM kv').get()),
      pending: clock.pending(),
    }).toEqual({ closedDuringTheTurn: true, left: { rows: 700 }, pending: [] })
  })

  it('SQ-29 reports nothing for a sweep turn that a close cut short', async () => {
    const { stores, clock, events, path } = openTempStores(directory.path)
    writeExpired(path, 1200)
    clock.advance(0)
    await flushPromises()
    await stores.close()
    expect({ events, left: withHandle(path, (plain) => plain.prepare('SELECT count(*) AS rows FROM kv').get()) }).toEqual({
      events: [],
      left: { rows: 700 },
    })
  })

  it('stops the sweep and the reaper before the file closes: from the call of close() on, the handle sees its close and no statement', async () => {
    const seen: string[] = []
    const { stores, clock, path } = openTempStores(
      directory.path,
      {},
      {
        load: () => standInEngine((sql, phase) => void (phase === 'prepare' ? undefined : seen.push(sql))),
      }
    )
    writeExpired(path, 1200)
    await stores.jobs.enqueue('acme', 'webhooks', {})
    await stores.jobs.lease('webhooks', { leaseMs: 1 })
    clock.advance(0)
    await flushPromises()
    const ranBefore = seen.filter(
      (sql) => sql.startsWith('DELETE FROM kv WHERE (tenant, key) IN') || sql.startsWith("UPDATE jobs SET state = 'dead'")
    )
    const mark = seen.length
    await stores.close()
    expect({ turnsInFlight: ranBefore.length, afterTheCall: seen.slice(mark) }).toEqual({ turnsInFlight: 2, afterTheCall: ['close'] })
  })

  it('SQ-31 leaves no -wal and no -shm file once close() has resolved', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'written', bytesOf('value'))
    const while_open = readdirSync(directory.path).sort()
    await stores.close()
    expect({ while_open, after: readdirSync(directory.path) }).toEqual({
      while_open: ['store.db', 'store.db-shm', 'store.db-wal'],
      after: ['store.db'],
    })
  })

  it('SQ-31 lets the directory be removed by one rmSync right after close() has resolved', async () => {
    const root = join(directory.path, 'data')
    mkdirSync(root)
    const { stores } = openTempStores(root)
    await stores.keyValue.set('acme', 'written', bytesOf('value'))
    await stores.audit.append('acme', { action: 'push', actor: null })
    await stores.close()
    rmSync(root, { recursive: true })
    expect(existsSync(root)).toBe(false)
  })

  it('rejects with store-failed when the handle will not close, and gives a second call that same rejection', async () => {
    const { stores } = openTempStores(
      directory.path,
      {},
      {
        load: () =>
          standInEngine((_sql, phase) => {
            if (phase === 'close') {
              throw engineError(5)
            }
          }),
      }
    )
    const first = stores.close()
    const second = stores.close()
    expect({ code: await codeOf(first), same: second === first }).toEqual({ code: 'store-failed', same: true })
  })
})

describe('a store-closed rejection after close() (amendment N6)', () => {
  it('is no unhandled rejection when a close meets a sweep turn in flight', async () => {
    const { stores, clock, path } = openTempStores(directory.path)
    writeExpired(path, 1200)
    const unhandled = await unhandledDuring(async () => {
      clock.advance(0)
      await flushPromises()
      await stores.close()
    })
    expect(unhandled).toEqual([])
  })

  it('is no unhandled rejection when a schedule releases a lease on these stores after they closed, with nobody waiting', async () => {
    const { stores, clock } = openTempStores(directory.path)
    const holder = bytesOf('worker-a')
    const acquired = pending<void>()
    const released = pending<void>()
    const seen: string[] = []
    const lease: Lease = {
      acquire: async (name, ttlMs) => {
        await acquired.promise
        return stores.keyValue.compareAndSet('service', `lease/${name}`, null, holder, { ttlMs })
      },
      renew: (name, ttlMs) => stores.keyValue.compareAndSet('service', `lease/${name}`, holder, holder, { ttlMs }),
      release: async (name) => {
        await released.promise
        seen.push(await codeOf(stores.keyValue.compareAndSet('service', `lease/${name}`, holder, null)))
        await stores.keyValue.compareAndSet('service', `lease/${name}`, holder, null)
      },
    }
    const memory: ScheduleMemory = { read: async () => null, write: async () => undefined }
    const schedule = startSchedule(
      { name: 'work', everyMs: 60000, maxTurnMs: 1000, turn: () => undefined, memory, lease },
      { clock, now: clock.now }
    )
    const unhandled = await unhandledDuring(async () => {
      await clock.run(0)
      const ended = schedule.close()
      await clock.run(2000)
      await ended
      acquired.resolve()
      await flushPromises()
      await stores.close()
      released.resolve()
    })
    expect({ seen, unhandled }).toEqual({ seen: ['store-closed'], unhandled: [] })
  })

  it('is no unhandled rejection when the late answer of a call a schedule gave up arrives after the stores closed', async () => {
    const { stores, clock } = openTempStores(directory.path)
    const read = pending<void>()
    const seen: string[] = []
    const memory: ScheduleMemory = {
      read: async (name) => {
        await read.promise
        seen.push(await codeOf(stores.keyValue.get('service', `schedule/${name}`)))
        await stores.keyValue.get('service', `schedule/${name}`)
        return null
      },
      write: async () => undefined,
    }
    const schedule = startSchedule({ name: 'work', everyMs: 60000, turn: () => undefined, memory }, { clock, now: clock.now })
    const unhandled = await unhandledDuring(async () => {
      await clock.run(0)
      const ended = schedule.close()
      await clock.run(2000)
      await ended
      await stores.close()
      read.resolve()
    })
    expect({ seen, unhandled }).toEqual({ seen: ['store-closed'], unhandled: [] })
  })
})
