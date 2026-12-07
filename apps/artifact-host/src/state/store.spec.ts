import type { MetadataStore } from '@hyperfrontend/server/store'
import type { ReleaseSummary } from './documents'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryBlobStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { sha256 } from '../__test-utils__/shell'
import { pathId, releaseStore } from './store'

// note: The tenant of these specs.
const TENANT = 'acme'

/**
 * Writes the summary of a version.
 *
 * @param version - The release's version, from which its digests are made.
 * @returns A public summary of the clock at that version.
 */
function summaryOf(version: string): ReleaseSummary {
  return {
    schema: 1,
    version,
    package: '@acme/clock-shell',
    release: sha256(version),
    tarball: sha256(`${version}.tgz`),
    visibility: 'public',
    files: 1,
    bytes: 1,
    manifestSize: 1,
    tarballSize: 1,
    receivedAt: 0,
  }
}

/**
 * Plants summaries of a name, one a patch version.
 *
 * @param metadata - The store.
 * @param count - How many.
 * @returns The tenant's documents.
 */
async function planted(metadata: MetadataStore, count: number): Promise<ReturnType<typeof releaseStore>> {
  const store = releaseStore(metadata, TENANT)
  for (const index of from({ length: count }, (_, at) => at)) {
    await store.createSummary(summaryOf(`1.0.${index}`), 'clock')
  }
  return store
}

/**
 * Wraps a metadata store so that every write of the count is lost to another write.
 *
 * @param base - The store.
 * @returns The store whose count can never be written.
 */
function contended(base: MetadataStore): MetadataStore {
  return {
    ...base,
    put: (tenant, collection, id, value, expected) =>
      collection === 'usage' ? promiseResolve(null) : base.put(tenant, collection, id, value, expected),
  }
}

describe('pathId', () => {
  it('names a path by the release and the SHA-256 of its UTF-8 bytes', () => {
    expect(pathId('r'.repeat(64), 'é.js')).toBe(`${'r'.repeat(64)}/${sha256(Buffer.from('é.js', 'utf8'))}`)
  })
})

describe('releaseStore', () => {
  it('reads every summary of a name over more than one page', async () => {
    const store = await planted(memoryMetadataStore(), 450)
    expect((await store.summaries('clock')).length).toBe(450)
  })

  it('reads at most five pages of a name', async () => {
    const store = await planted(memoryMetadataStore(), 1001)
    expect((await store.summaries('clock')).length).toBe(1000)
  })

  it('never reads the summaries of a name that begins with another', async () => {
    const metadata = memoryMetadataStore()
    await releaseStore(metadata, TENANT).createSummary(summaryOf('1.0.0'), 'clock-x')
    expect(await (await planted(metadata, 1)).summaries('clock')).toEqual([summaryOf('1.0.0')])
  })

  it('creates a summary once', async () => {
    const store = await planted(memoryMetadataStore(), 1)
    expect(await store.createSummary(summaryOf('1.0.0'), 'clock')).toBe(false)
  })

  it('leaves a path document that is there', async () => {
    const store = releaseStore(memoryMetadataStore(), TENANT)
    await store.createPath('r'.repeat(64), { schema: 1, path: 'a.js', size: 1, sha256: 'a'.repeat(64) })
    await store.createPath('r'.repeat(64), { schema: 1, path: 'a.js', size: 2, sha256: 'b'.repeat(64) })
    expect(await store.pathDocument('r'.repeat(64), 'a.js')).toEqual({ schema: 1, path: 'a.js', size: 1, sha256: 'a'.repeat(64) })
  })

  it('reads no path document where none is', async () => {
    expect(await releaseStore(memoryMetadataStore(), TENANT).pathDocument('r'.repeat(64), 'a.js')).toBeNull()
  })

  it('writes a pointer only against the version read', async () => {
    const store = releaseStore(memoryMetadataStore(), TENANT)
    const created = await store.putPointer('r'.repeat(64), { schema: 1, name: 'clock', version: '1.0.0' }, null)
    const stale = await store.putPointer('r'.repeat(64), { schema: 1, name: 'gauge', version: '1.0.0' }, null)
    const replaced = await store.putPointer('r'.repeat(64), { schema: 1, name: 'gauge', version: '1.0.0' }, 1)
    expect({ created, stale, replaced, held: (await store.pointer('r'.repeat(64)))?.value.name }).toEqual({
      created: true,
      stale: false,
      replaced: true,
      held: 'gauge',
    })
  })

  it('counts no bytes before the first publish', async () => {
    expect(await releaseStore(memoryMetadataStore(), TENANT).usage()).toBe(0)
  })

  it('adds bytes to the count', async () => {
    const store = releaseStore(memoryMetadataStore(), TENANT)
    await store.addUsage(5)
    await store.addUsage(7)
    expect(await store.usage()).toBe(12)
  })

  it('gives up an addition after five writes another write came first to', async () => {
    await expect(releaseStore(contended(memoryMetadataStore()), TENANT).addUsage(5)).rejects.toThrow(
      'was changed by another write on every try'
    )
  })

  it('recounts the bytes of every blob over more than one page and makes that the count', async () => {
    const blobs = memoryBlobStore()
    for (const index of from({ length: 250 }, (_, at) => at)) {
      const bytes = Buffer.from(`blob ${index}`)
      await blobs.put(TENANT, sha256(bytes), bytes)
    }
    const store = releaseStore(memoryMetadataStore(), TENANT)
    await store.addUsage(1)
    const sum = await store.recount(blobs)
    expect({ sum, count: await store.usage() }).toEqual({ sum: 1890, count: 1890 })
  })

  it('recounts a tenant that holds no count yet', async () => {
    const blobs = memoryBlobStore()
    await blobs.put(TENANT, sha256('one'), Buffer.from('one'))
    const store = releaseStore(memoryMetadataStore(), TENANT)
    await store.recount(blobs)
    expect(await store.usage()).toBe(3)
  })
})
