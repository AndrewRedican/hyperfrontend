import type { JsonValue } from '../service/run-contract'
import type { MetadataStore } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { codeOf } from './__test-utils__/harness'
import { typedCollection } from './metadata-collection'
import { memoryMetadataStore } from './metadata-memory'
import { storeError } from './store-error'

type Release = { readonly name: string; readonly manifest: string }

const isRelease = (value: JsonValue): value is Release =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as Record<string, unknown>)['name'] === 'string' &&
  typeof (value as Record<string, unknown>)['manifest'] === 'string'

const CLOCK: Release = { name: 'clock', manifest: 'ab12' }

/**
 * Builds a store that rejects every call, as one that cannot be reached does.
 *
 * @returns The store.
 */
const unreachable = (): MetadataStore => {
  const reject = (): Promise<never> => Promise.reject(storeError('store-unavailable'))
  return { get: reject, put: reject, delete: reject, list: reject }
}

/**
 * Lists the lines of the error the factory throws for its arguments.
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

describe('typedCollection', () => {
  it('writes a value the guard accepts and reads it back', async () => {
    const releases = typedCollection(memoryMetadataStore({}, { now: handClock().now }), 'releases', isRelease)
    const written = await releases.put('acme', 'clock@1.4.0', CLOCK, null)
    expect([written?.value, await releases.get('acme', 'clock@1.4.0')]).toEqual([CLOCK, written])
  })

  it('writes into the collection it was bound to', async () => {
    const store = memoryMetadataStore({}, { now: handClock().now })
    await typedCollection(store, 'releases', isRelease).put('acme', 'clock@1.4.0', CLOCK, null)
    expect((await store.get('acme', 'releases', 'clock@1.4.0'))?.value).toEqual(CLOCK)
  })

  it('answers null for a document that is not there', async () => {
    expect(await typedCollection(memoryMetadataStore(), 'releases', isRelease).get('acme', 'missing')).toBeNull()
  })

  it('answers null for a put whose expectation did not hold', async () => {
    const releases = typedCollection(memoryMetadataStore(), 'releases', isRelease)
    await releases.put('acme', 'clock@1.4.0', CLOCK, null)
    expect(await releases.put('acme', 'clock@1.4.0', CLOCK, null)).toBeNull()
  })

  it('replaces and deletes against the version that was read', async () => {
    const releases = typedCollection(memoryMetadataStore(), 'releases', isRelease)
    const first = await releases.put('acme', 'clock@1.4.0', CLOCK, null)
    const second = await releases.put('acme', 'clock@1.4.0', { ...CLOCK, manifest: 'cd34' }, first?.version ?? 0)
    expect([
      await releases.delete('acme', 'clock@1.4.0', first?.version ?? 0),
      await releases.delete('acme', 'clock@1.4.0', second?.version ?? 0),
      await releases.get('acme', 'clock@1.4.0'),
    ]).toEqual([false, true, null])
  })

  it('lists the documents of its collection with the cursor of the store', async () => {
    const releases = typedCollection(memoryMetadataStore(), 'releases', isRelease)
    for (const id of ['a', 'b', 'c']) {
      await releases.put('acme', id, CLOCK, null)
    }
    const page = await releases.list('acme', { limit: 2 })
    expect({ ids: page.data.map((document) => document.id), after: page.after }).toEqual({ ids: ['a', 'b'], after: 'b' })
  })

  it('freezes the page it returns', async () => {
    const page = await typedCollection(memoryMetadataStore(), 'releases', isRelease).list('acme')
    expect([Object.isFrozen(page), Object.isFrozen(page.data)]).toEqual([true, true])
  })

  it('rejects a get of a stored document the guard refuses with store-value-invalid', async () => {
    const store = memoryMetadataStore()
    await store.put('acme', 'releases', 'old', { title: 'written by an older release' }, null)
    expect(await codeOf(typedCollection(store, 'releases', isRelease).get('acme', 'old'))).toBe('store-value-invalid')
  })

  it('rejects a list that meets a stored document the guard refuses with store-value-invalid', async () => {
    const store = memoryMetadataStore()
    await store.put('acme', 'releases', 'a', CLOCK, null)
    await store.put('acme', 'releases', 'b', { title: 'written by an older release' }, null)
    expect(await codeOf(typedCollection(store, 'releases', isRelease).list('acme'))).toBe('store-value-invalid')
  })

  it('rejects a put of a value the guard refuses with store-argument-invalid', async () => {
    const releases = typedCollection(memoryMetadataStore(), 'releases', isRelease)
    expect(await codeOf(releases.put('acme', 'clock@1.4.0', { name: 'clock' } as unknown as Release, null))).toBe('store-argument-invalid')
  })

  it('never writes a value the guard refuses', async () => {
    const store = memoryMetadataStore()
    await codeOf(typedCollection(store, 'releases', isRelease).put('acme', 'clock@1.4.0', { name: 'clock' } as unknown as Release, null))
    expect(await store.get('acme', 'releases', 'clock@1.4.0')).toBeNull()
  })

  it('passes a rejection of the store on as it is, from each member', async () => {
    const releases = typedCollection(unreachable(), 'releases', isRelease)
    expect([
      await codeOf(releases.get('acme', 'a')),
      await codeOf(releases.put('acme', 'a', CLOCK, null)),
      await codeOf(releases.delete('acme', 'a', 1)),
      await codeOf(releases.list('acme')),
    ]).toEqual(['store-unavailable', 'store-unavailable', 'store-unavailable', 'store-unavailable'])
  })

  it('throws one TypeError for a collection name outside its rule and a guard that is no function', () => {
    expect(refusedLines(() => typedCollection(memoryMetadataStore(), 'Releases', 'isRelease' as unknown as typeof isRelease))).toEqual([
      'Invalid typedCollection options:',
      '  - "collection" must be a lower-case letter followed by up to 62 of a-z, 0-9 and "-".',
      '  - "accepts" must be a function.',
    ])
  })

  it('throws for a collection name outside its rule alone', () => {
    expect(refusedLines(() => typedCollection(memoryMetadataStore(), '', isRelease))).toEqual([
      'Invalid typedCollection options:',
      '  - "collection" must be a lower-case letter followed by up to 62 of a-z, 0-9 and "-".',
    ])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(typedCollection(memoryMetadataStore(), 'releases', isRelease))).toBe(true)
  })
})
