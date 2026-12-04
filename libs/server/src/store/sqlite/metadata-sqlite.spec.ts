import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { metadataConformance } from '../__test-utils__/conformance-metadata'
import { codeOf } from '../__test-utils__/harness'
import { engine, openTempStores, sqliteMetadataHarness, withHandle } from './__test-utils__/temp-stores'

const directory = useTempDir({ prefix: 'hf-sqlite-metadata-' })

describe('the SQLite metadata store', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-8 keeps its documents, their versions and their times across a reopen', async () => {
    const first = openTempStores(directory.path)
    await first.stores.metadata.put('acme', 'releases', 'clock@1.4.0', { visibility: 'private' }, null)
    first.clock.shift(250)
    await first.stores.metadata.put('acme', 'releases', 'clock@1.4.0', { visibility: 'public' }, 1)
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const read = await stores.metadata.get('acme', 'releases', 'clock@1.4.0')
    await stores.close()
    expect(read).toEqual({
      tenant: 'acme',
      collection: 'releases',
      id: 'clock@1.4.0',
      version: 2,
      createdAt: 1700000000000,
      updatedAt: 1700000000250,
      value: { visibility: 'public' },
    })
  })

  it('SQ-8 goes on counting the versions of a tenant where it stopped before the reopen', async () => {
    const first = openTempStores(directory.path)
    await first.stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    await first.stores.metadata.put('acme', 'runs', 'run-1', {}, null)
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const created = await stores.metadata.put('acme', 'releases', 'koi@2.0.0', {}, null)
    await stores.close()
    expect(created?.version).toBe(3)
  })

  it('gives the counter its value back when a replacing put finds another version', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, 7)
    await stores.metadata.put('acme', 'releases', 'missing@1.0.0', {}, 1)
    const counter = withHandle(path, (handle) =>
      handle.prepare("SELECT value FROM counters WHERE tenant = 'acme' AND name = 'metadata'").get()
    )
    await stores.close()
    expect(counter).toEqual({ value: 1 })
  })

  it('draws nothing from the counter when a creating put finds the document', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    const counter = withHandle(path, (handle) =>
      handle.prepare("SELECT value FROM counters WHERE tenant = 'acme' AND name = 'metadata'").get()
    )
    await stores.close()
    expect(counter).toEqual({ value: 1 })
  })

  it('stores the JSON text of a document', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', { name: 'clock', size: Number.NaN, gone: undefined }, null)
    const row = withHandle(path, (handle) => handle.prepare('SELECT typeof(value) AS type, value FROM documents').get())
    await stores.close()
    expect(row).toEqual({ type: 'text', value: '{"name":"clock","size":null}' })
  })

  it('SQ-39 rejects the read of a document whose text does not parse with store-corrupt', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    withHandle(path, (handle) => handle.exec('UPDATE documents SET value = \'{"cut":\''))
    const code = await codeOf(stores.metadata.get('acme', 'releases', 'clock@1.4.0'))
    await stores.close()
    expect(code).toBe('store-corrupt')
  })

  it('SQ-39 rejects a list that meets a document whose text does not parse with store-corrupt', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.metadata.put('acme', 'releases', 'clock@1.4.0', {}, null)
    withHandle(path, (handle) => handle.exec("UPDATE documents SET value = 'not json'"))
    const code = await codeOf(stores.metadata.list('acme', 'releases'))
    await stores.close()
    expect(code).toBe('store-corrupt')
  })

  it('lists by a range and not by a pattern: an underscore in a prefix matches itself alone, and a letter only in its own case', async () => {
    const { stores } = openTempStores(directory.path)
    for (const id of ['a_1', 'ab1', 'aB1', 'a/1']) {
      await stores.metadata.put('acme', 'releases', id, {}, null)
    }
    const pages = [
      await stores.metadata.list('acme', 'releases', { prefix: 'a_' }),
      await stores.metadata.list('acme', 'releases', { prefix: 'ab' }),
    ]
    await stores.close()
    expect(pages.map((page) => page.data.map((document) => document.id))).toEqual([['a_1'], ['ab1']])
  })
})

metadataConformance(
  { describe, it, expect },
  sqliteMetadataHarness(() => directory.path)
)
