import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { keyValueConformance } from '../__test-utils__/conformance-kv'
import { leaseConformance } from '../__test-utils__/conformance-lease'
import { bytesOf, textOf } from '../__test-utils__/harness'
import { engine, openTempStores, sqliteKeyValueHarness, withHandle } from './__test-utils__/temp-stores'

const directory = useTempDir({ prefix: 'hf-sqlite-kv-' })

describe('the SQLite key-value store', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-8 keeps its entries and their expiries across a reopen', async () => {
    const first = openTempStores(directory.path)
    await first.stores.keyValue.set('acme', 'lasting', bytesOf('kept'))
    await first.stores.keyValue.set('acme', 'brief', bytesOf('also kept'), { ttlMs: 5000 })
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const read = [await stores.keyValue.get('acme', 'lasting'), await stores.keyValue.get('acme', 'brief')]
    await stores.close()
    expect(read.map((entry) => (entry === null ? null : { ...entry, value: textOf(entry.value) }))).toEqual([
      { tenant: 'acme', key: 'lasting', value: 'kept', createdAt: 1700000000000, expiresAt: null },
      { tenant: 'acme', key: 'brief', value: 'also kept', createdAt: 1700000000000, expiresAt: 1700000005000 },
    ])
  })

  it('SQ-8 reads an entry that expired while the file was closed as absent', async () => {
    const first = openTempStores(directory.path)
    await first.stores.keyValue.set('acme', 'brief', bytesOf('value'), { ttlMs: 5000 })
    await first.stores.close()
    const { stores, clock } = openTempStores(directory.path)
    clock.shift(5000)
    const read = await stores.keyValue.get('acme', 'brief')
    await stores.close()
    expect(read).toBeNull()
  })

  it('reads an expired entry as absent while its row is still in the file', async () => {
    const { stores, clock, path } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 })
    clock.shift(10)
    const read = await stores.keyValue.get('acme', 'brief')
    const rows = withHandle(path, (handle) => handle.prepare('SELECT count(*) AS rows FROM kv').get())
    await stores.close()
    expect({ read, rows }).toEqual({ read: null, rows: { rows: 1 } })
  })

  it('writes from absent over an expired row that no sweep has removed, in the one row', async () => {
    const { stores, clock, path } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'claim', bytesOf('first'), { ttlMs: 10 })
    clock.shift(10)
    const claimed = await stores.keyValue.compareAndSet('acme', 'claim', null, bytesOf('second'))
    const rows = withHandle(path, (handle) => handle.prepare('SELECT count(*) AS rows FROM kv').get())
    const read = await stores.keyValue.get('acme', 'claim')
    await stores.close()
    expect({ claimed, rows, value: read === null ? null : textOf(read.value), expiresAt: read?.expiresAt }).toEqual({
      claimed: true,
      rows: { rows: 1 },
      value: 'second',
      expiresAt: null,
    })
  })

  it('stores a value as a blob of its own bytes', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.keyValue.set('acme', 'bytes', new Uint8Array([0, 255, 16]))
    const row = withHandle(path, (handle) => handle.prepare('SELECT typeof(value) AS type, hex(value) AS bytes FROM kv').get())
    await stores.close()
    expect(row).toEqual({ type: 'blob', bytes: '00FF10' })
  })

  it('floors a clock that reads a fraction of a millisecond', async () => {
    const { stores } = openTempStores(directory.path, {}, { now: () => 1700000000000.75 })
    await stores.keyValue.set('acme', 'stamped', bytesOf('value'), { ttlMs: 10 })
    const read = await stores.keyValue.get('acme', 'stamped')
    await stores.close()
    expect({ createdAt: read?.createdAt, expiresAt: read?.expiresAt }).toEqual({ createdAt: 1700000000000, expiresAt: 1700000000010 })
  })
})

keyValueConformance(
  { describe, it, expect },
  sqliteKeyValueHarness(() => directory.path)
)
leaseConformance(
  { describe, it, expect },
  sqliteKeyValueHarness(() => directory.path)
)
