import type { MetadataMemoryOptions } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { metadataConformance } from './__test-utils__/conformance-metadata'
import { codeOf, memoryMetadataHarness } from './__test-utils__/harness'
import { memoryMetadataStore } from './metadata-memory'

metadataConformance({ describe, it, expect }, memoryMetadataHarness())
metadataConformance({ describe, it, expect }, memoryMetadataHarness(true))

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('memoryMetadataStore', () => {
  it('ME-3 names each bad option on one line of one TypeError', () => {
    expect(refusedLines(() => memoryMetadataStore({ maxDocumentBytes: 16777217, maxDocuments: 0 }))).toEqual([
      'Invalid memoryMetadataStore options:',
      '  - "maxDocumentBytes" must be an integer between 1 and 16777216.',
      '  - "maxDocuments" must be an integer between 1 and 10000000.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => memoryMetadataStore({ maxDocumentsBytes: 1024 } as MetadataMemoryOptions))).toEqual([
      'Invalid memoryMetadataStore options:',
      '  - "maxDocumentsBytes" is not an option.',
    ])
  })

  it('accepts each option at the edges of its range', () => {
    expect(
      refusedLines(() => [
        memoryMetadataStore({ maxDocumentBytes: 1, maxDocuments: 1 }),
        memoryMetadataStore({ maxDocumentBytes: 16777216, maxDocuments: 10000000 }),
      ])
    ).toEqual([])
  })

  it('ME-5 at maxDocuments, a creating put is store-full', async () => {
    const store = memoryMetadataStore({ maxDocuments: 2 }, { now: handClock().now })
    await store.put('acme', 'releases', 'a', {}, null)
    await store.put('globex', 'runs', 'b', {}, null)
    expect(await codeOf(store.put('acme', 'releases', 'c', {}, null))).toBe('store-full')
  })

  it('ME-5 reads as before after a put that was refused for the bound', async () => {
    const store = memoryMetadataStore({ maxDocuments: 1 }, { now: handClock().now })
    const first = await store.put('acme', 'releases', 'a', { step: 1 }, null)
    await codeOf(store.put('acme', 'releases', 'b', {}, null))
    expect([(await store.list('acme', 'releases')).data, await store.get('acme', 'releases', 'b')]).toEqual([[first], null])
  })

  it('spends no version on a put that was refused for the bound', async () => {
    const store = memoryMetadataStore({ maxDocuments: 1 }, { now: handClock().now })
    const first = await store.put('acme', 'releases', 'a', {}, null)
    await codeOf(store.put('acme', 'releases', 'b', {}, null))
    expect(((await store.put('acme', 'releases', 'a', {}, first?.version ?? 0))?.version ?? 0) - (first?.version ?? 0)).toBe(1)
  })

  it('at maxDocuments, a replacing put succeeds', async () => {
    const store = memoryMetadataStore({ maxDocuments: 1 }, { now: handClock().now })
    const first = await store.put('acme', 'releases', 'a', { step: 1 }, null)
    expect((await store.put('acme', 'releases', 'a', { step: 2 }, first?.version ?? 0))?.value).toEqual({ step: 2 })
  })

  it('counts a deleted document out of the bound', async () => {
    const store = memoryMetadataStore({ maxDocuments: 1 }, { now: handClock().now })
    const first = await store.put('acme', 'releases', 'a', {}, null)
    await store.delete('acme', 'releases', 'a', first?.version ?? 0)
    expect(await codeOf(store.put('acme', 'releases', 'b', {}, null))).toBe('resolved')
  })

  it('draws the versions of one tenant from one counter over its collections', async () => {
    const store = memoryMetadataStore({}, { now: handClock().now })
    const versions = [
      await store.put('acme', 'releases', 'a', {}, null),
      await store.put('acme', 'runs', 'a', {}, null),
      await store.put('globex', 'runs', 'a', {}, null),
    ].map((document) => document?.version)
    expect(versions).toEqual([1, 2, 1])
  })

  it('lists a collection that holds nothing as empty', async () => {
    expect(await memoryMetadataStore().list('acme', 'releases')).toEqual({ data: [] })
  })

  it('ME-7 with no dependencies, stamps a document between two readings of Date.now', async () => {
    const before = Date.now()
    const createdAt = (await memoryMetadataStore().put('acme', 'releases', 'a', {}, null))?.createdAt ?? 0
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(memoryMetadataStore())).toBe(true)
  })
})
