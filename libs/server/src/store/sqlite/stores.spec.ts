import type { SqliteOptions } from './options'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { bytesOf, codeOf, textOf } from '../__test-utils__/harness'
import { thrownBy } from './__test-utils__/stand-in-engine'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'
import { openSqliteStores } from './stores'

const directory = useTempDir({ prefix: 'hf-sqlite-stores-' })

// note: The first wait of the default retry policy before its jitter, which takes at most half of it away.
const FIRST_WAIT_MS = 1000

const UNAVAILABLE =
  '@hyperfrontend/server/store/sqlite needs node:sqlite, which Node.js 18.0.0 does not provide. It runs on Node.js 24 or later; on earlier versions use the memory and file built-ins of @hyperfrontend/server/store.'

/**
 * Names a file of the running test.
 *
 * @param name - What the file is called inside the directory.
 * @returns The path below the test's directory.
 */
const file = (name = 'store.db'): string => join(directory.path, name)

describe('openSqliteStores', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('exports the two functions of the entry', async () => {
    expect(Object.keys(await import('./index'))).toEqual(['openSqliteLineStore', 'openSqliteStores'])
  })

  it('SQ-1 throws the written sentence on a Node.js below the floor, and touches no file', () => {
    expect({ failure: thrownBy(() => openSqliteStores({ path: file() }, { nodeVersion: '18.0.0' })), created: existsSync(file()) }).toEqual(
      {
        failure: { code: 'ERR_STORE_SQLITE_UNAVAILABLE', message: UNAVAILABLE },
        created: false,
      }
    )
  })

  it('SQ-1 throws the same error where the lookup of the engine finds nothing', () => {
    expect(thrownBy(() => openSqliteStores({ path: file() }, { load: () => undefined, nodeVersion: '24.18.0' }))?.code).toBe(
      'ERR_STORE_SQLITE_UNAVAILABLE'
    )
  })

  it('SQ-2 throws one TypeError for its options before it looks for the engine', () => {
    let thrown: unknown = null
    try {
      openSqliteStores({ path: 'store.db', busyTimeoutMs: -1 }, { nodeVersion: '18.0.0' })
    } catch (error) {
      thrown = error
    }
    expect({ isTypeError: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      isTypeError: true,
      message:
        'Invalid openSqliteStores options:\n  - "path" must be an absolute path.\n  - "busyTimeoutMs" must be an integer between 0 and 60000.',
    })
  })

  it('refuses an option it does not know by its name before it looks for the engine', () => {
    let thrown: unknown = null
    try {
      openSqliteStores({ path: file(), syncronous: 'full' } as SqliteOptions, { nodeVersion: '18.0.0' })
    } catch (error) {
      thrown = error
    }
    expect({ isTypeError: thrown instanceof TypeError, message: (thrown as Error).message }).toEqual({
      isTypeError: true,
      message: 'Invalid openSqliteStores options:\n  - "syncronous" is not an option.',
    })
  })

  it('returns the four stores, a backup and a close, frozen', async () => {
    const { stores } = openTempStores(directory.path)
    const shape = { members: Object.keys(stores), frozen: Object.isFrozen(stores) }
    await stores.close()
    expect(shape).toEqual({ members: ['keyValue', 'audit', 'metadata', 'jobs', 'backup', 'close'], frozen: true })
  })

  it('starts its two schedules on the injected clock, each with a first turn at start', async () => {
    const { stores, clock } = openTempStores(directory.path)
    const pending = clock.pending()
    await stores.close()
    expect(pending).toEqual([0, 0])
  })

  it('runs the sweep and the reaper at the intervals it was given', async () => {
    const { stores, clock } = openTempStores(directory.path, { sweepEveryMs: 7000, reapEveryMs: 9000 })
    await clock.run(0)
    const pending = clock.pending()
    await stores.close()
    expect(pending).toEqual([7000, 9000])
  })

  it('reads the system clock when it is given none', async () => {
    const before = Date.now()
    const stores = openSqliteStores({ path: file() })
    await stores.keyValue.set('acme', 'stamped', bytesOf('value'))
    const createdAt = (await stores.keyValue.get('acme', 'stamped'))?.createdAt ?? 0
    await stores.close()
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('draws the jitter of a backoff from the platform when it is given no random source', async () => {
    const stores = openSqliteStores({ path: file() })
    await stores.jobs.enqueue('acme', 'webhooks', {})
    const [job] = await stores.jobs.lease('webhooks', { leaseMs: 30000 })
    const before = Date.now()
    await stores.jobs.retry(job)
    const after = Date.now()
    const runAt = withHandle(file(), (handle) => handle.prepare('SELECT run_at FROM jobs').get()?.['run_at'] as number)
    await stores.close()
    // how: the first wait of the default policy is a second less at most half of it, counted from a clock read between the two readings here
    expect(runAt - before >= FIRST_WAIT_MS / 2 && runAt - after <= FIRST_WAIT_MS).toBe(true)
  })

  it('SQ-9 lets two opens of one file in one process see what the other wrote', async () => {
    const first = openTempStores(directory.path)
    const second = openTempStores(directory.path)
    await first.stores.keyValue.set('acme', 'from-first', bytesOf('one'))
    await second.stores.audit.append('acme', { action: 'push', actor: null, target: 'from-second' })
    const seen = {
      bySecond: textOf((await second.stores.keyValue.get('acme', 'from-first'))?.value ?? bytesOf('')),
      byFirst: (await first.stores.audit.read('acme')).data.map((record) => record.target),
    }
    await first.stores.close()
    await second.stores.close()
    expect(seen).toEqual({ bySecond: 'one', byFirst: ['from-second'] })
  })

  it('SQ-9 gives two opens of one file one sequence of ids', async () => {
    const first = openTempStores(directory.path)
    const second = openTempStores(directory.path)
    const ids = [
      (await first.stores.audit.append('acme', { action: 'push', actor: null })).id,
      (await second.stores.audit.append('acme', { action: 'push', actor: null })).id,
      (await first.stores.audit.append('acme', { action: 'push', actor: null })).id,
    ]
    await first.stores.close()
    await second.stores.close()
    expect(ids).toEqual(['1', '2', '3'])
  })
})

describe('backup', () => {
  it('SQ-23 writes a file the stores open, which holds every entry, record, document and job', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'entry', bytesOf('kept'))
    await stores.audit.append('acme', { action: 'push', actor: null, target: 'kept' })
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', { kept: true }, null)
    await stores.jobs.enqueue('acme', 'webhooks', { kept: true })
    await stores.backup(file('copy.db'))
    await stores.close()
    const copy = openTempStores(directory.path, { path: file('copy.db') })
    const held = {
      entry: textOf((await copy.stores.keyValue.get('acme', 'entry'))?.value ?? bytesOf('')),
      records: (await copy.stores.audit.read('acme')).data.map((record) => record.target),
      document: (await copy.stores.metadata.get('acme', 'releases', 'clock@1.4.0'))?.value,
      jobs: (await copy.stores.jobs.lease('webhooks', { leaseMs: 1000 })).map((job) => job.payload),
    }
    await copy.stores.close()
    expect(held).toEqual({ entry: 'kept', records: ['kept'], document: { kept: true }, jobs: [{ kept: true }] })
  })

  it('SQ-23 writes a copy that keeps the marks of the file and is in no write-ahead logging until the stores open it', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.backup(file('copy.db'))
    await stores.close()
    const marks = withHandle(file('copy.db'), (handle) => ({
      ...handle.prepare('PRAGMA journal_mode').get(),
      ...handle.prepare('PRAGMA application_id').get(),
      ...handle.prepare('PRAGMA user_version').get(),
      ...handle.prepare("SELECT value AS readable_from FROM meta WHERE name = 'readable_from'").get(),
    }))
    expect(marks).toEqual({ journal_mode: 'delete', application_id: 1751544625, user_version: 1, readable_from: 1 })
  })

  it('writes a copy that includes what is still in the write-ahead log', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'recent', bytesOf('in the log'))
    const logged = existsSync(`${file()}-wal`)
    await stores.backup(file('copy.db'))
    const rows = withHandle(file('copy.db'), (handle) => handle.prepare('SELECT key FROM kv').all())
    await stores.close()
    expect({ logged, rows }).toEqual({ logged: true, rows: [{ key: 'recent' }] })
  })

  it('SQ-24 rejects a target that exists with store-argument-invalid, and leaves that file as it was', async () => {
    const { stores } = openTempStores(directory.path)
    writeFileSync(file('taken.db'), 'something else')
    const code = await codeOf(stores.backup(file('taken.db')))
    await stores.close()
    expect({ code, left: readFileSync(file('taken.db'), 'utf8') }).toEqual({ code: 'store-argument-invalid', left: 'something else' })
  })

  it.each([
    ['a relative path', 'copy.db'],
    ['an empty path', ''],
    ['a target that is no text', 42],
    ['no target', undefined],
  ])('SQ-24 rejects %s with store-argument-invalid', async (_name, target) => {
    const { stores } = openTempStores(directory.path)
    const code = await codeOf(stores.backup(target as string))
    await stores.close()
    expect({ code, files: readdirSync(directory.path).filter((name) => name.includes('copy')) }).toEqual({
      code: 'store-argument-invalid',
      files: [],
    })
  })

  it('rejects a target in a directory that is not there with store-failed', async () => {
    const { stores } = openTempStores(directory.path)
    const code = await codeOf(stores.backup(join(directory.path, 'missing', 'copy.db')))
    await stores.close()
    expect(code).toBe('store-failed')
  })

  it('can be taken twice, to two files', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.backup(file('copy-1.db'))
    await stores.backup(file('copy-2.db'))
    await stores.close()
    expect(readdirSync(directory.path).sort()).toEqual(['copy-1.db', 'copy-2.db', 'store.db'])
  })
})
