import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { KeyValueStore } from './contract'
import type { ExpiryHeap } from './expiry-heap'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { bytesOf, codeOf } from './__test-utils__/harness'
import { expiryHeap } from './expiry-heap'
import { keyValueMemory } from './kv-memory'

/** A store on a hand clock and on a heap whose use is counted. */
interface Bench {
  /** The store under test. */
  readonly store: KeyValueStore
  /** The clock the store reads. */
  readonly clock: HandClock
  /** How many expiries the heap holds. */
  readonly held: () => number
  /** How many expiries the store has taken out of the heap, and how many times it has built the heap again. */
  readonly taken: { pops: number; rebuilds: number }
}

const VALUE = bytesOf('value')

/**
 * Builds a store on a heap that counts what the store asks of it. The store passes over its entries only to build the heap again,
 * so the two counts say what a write cost: the expiries it took out, and whether it passed over the entries.
 *
 * @param maxEntries - The most entries the store holds; 100000 when omitted.
 * @param sweepEveryMs - The least time between two purges; a minute when omitted.
 * @returns The store, its clock and the counts.
 */
const bench = (maxEntries = 100000, sweepEveryMs = 60000): Bench => {
  const clock = handClock()
  const heap = expiryHeap()
  const taken = { pops: 0, rebuilds: 0 }
  const expiries: ExpiryHeap = {
    ...heap,
    pop: () => {
      taken.pops += 1
      return heap.pop()
    },
    rebuild: (nodes) => {
      taken.rebuilds += 1
      heap.rebuild(nodes)
    },
  }
  return { clock, taken, held: heap.size, store: keyValueMemory({ maxValueBytes: 262144, maxEntries, sweepEveryMs }, clock.now, expiries) }
}

describe('memoryKeyValueStore, its expiries', () => {
  it('keeps no expiry for an entry without a lifetime, however it is written', async () => {
    const { store, held } = bench()
    await store.set('acme', 'first', VALUE)
    await store.compareAndSet('acme', 'second', null, VALUE)
    await store.compareAndSet('acme', 'second', VALUE, bytesOf('other'))
    expect(held()).toBe(0)
  })

  it('keeps one expiry for each entry with a lifetime', async () => {
    const { store, held } = bench()
    await store.set('acme', 'first', VALUE, { ttlMs: 1000 })
    await store.compareAndSet('acme', 'second', null, VALUE, { ttlMs: 2000 })
    await store.set('globex', 'first', VALUE)
    expect(held()).toBe(2)
  })

  it('takes one expiry out, and passes over no entry, for each write at the bound that follows one expiry', async () => {
    const { store, clock, held, taken } = bench(1000)
    for (let entry = 0; entry < 1000; entry += 1) {
      clock.shift(1)
      await store.set('acme', `held-${entry}`, VALUE, { ttlMs: 1000 })
    }
    const each: number[] = []
    const codes = new Set<string>()
    for (let write = 0; write < 200; write += 1) {
      clock.shift(1)
      const before = taken.pops
      codes.add(await codeOf(store.set('acme', `new-${write}`, VALUE, { ttlMs: 1000 })))
      each.push(taken.pops - before)
    }
    expect({ codes: [...codes], most: Math.max(...each), least: Math.min(...each), rebuilds: taken.rebuilds, held: held() }).toEqual({
      codes: ['resolved'],
      most: 1,
      least: 1,
      rebuilds: 0,
      held: 1000,
    })
  })

  it('takes out every expiry that fell due since the last write at the bound, and no other', async () => {
    const { store, clock, taken } = bench(100)
    for (let entry = 0; entry < 100; entry += 1) {
      clock.shift(1)
      await store.set('acme', `held-${entry}`, VALUE, { ttlMs: 1000 })
    }
    clock.shift(930)
    await store.set('acme', 'new', VALUE)
    expect(taken).toEqual({ pops: 30, rebuilds: 0 })
  })

  it('refuses a write at the bound without taking an expiry out while none has fallen due', async () => {
    const { store, clock, taken } = bench(2)
    await store.set('acme', 'first', VALUE, { ttlMs: 5000 })
    await store.set('acme', 'second', VALUE)
    clock.shift(4999)
    const codes = await Promise.all(['third', 'fourth', 'fifth'].map((key) => codeOf(store.set('acme', key, VALUE))))
    expect({ codes, taken }).toEqual({ codes: ['store-full', 'store-full', 'store-full'], taken: { pops: 0, rebuilds: 0 } })
  })

  it('takes out on a sweep the expiries that fell due and leaves the others', async () => {
    const { store, clock, held, taken } = bench(100000, 1000)
    await store.set('acme', 'brief', VALUE, { ttlMs: 500 })
    await store.set('acme', 'briefer', VALUE, { ttlMs: 400 })
    await store.set('acme', 'kept', VALUE, { ttlMs: 5000 })
    clock.shift(1000)
    await store.set('acme', 'trigger', VALUE)
    expect({ taken, held: held() }).toEqual({ taken: { pops: 2, rebuilds: 0 }, held: 1 })
  })
})

describe('memoryKeyValueStore, an expiry of an entry since rewritten or removed', () => {
  it('leaves an entry rewritten with a longer lifetime where it is', async () => {
    const { store, clock } = bench(1)
    await store.set('acme', 'kept', VALUE, { ttlMs: 10 })
    await store.set('acme', 'kept', VALUE, { ttlMs: 5000 })
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, kept: await store.get('acme', 'kept') }).toEqual({ code: 'store-full', kept: expect.objectContaining({ key: 'kept' }) })
  })

  it('leaves an entry rewritten without a lifetime where it is', async () => {
    const { store, clock } = bench(1)
    await store.set('acme', 'kept', VALUE, { ttlMs: 10 })
    await store.set('acme', 'kept', VALUE)
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, kept: await store.get('acme', 'kept') }).toEqual({ code: 'store-full', kept: expect.objectContaining({ key: 'kept' }) })
  })

  it('leaves an entry removed and written again with another lifetime where it is', async () => {
    const { store, clock } = bench(1)
    await store.set('acme', 'kept', VALUE, { ttlMs: 10 })
    await store.take('acme', 'kept')
    await store.set('acme', 'kept', VALUE, { ttlMs: 5000 })
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, kept: await store.get('acme', 'kept') }).toEqual({ code: 'store-full', kept: expect.objectContaining({ key: 'kept' }) })
  })

  it('removes an entry rewritten with a shorter lifetime when that one runs out, and not again when the longer one does', async () => {
    const { store, clock } = bench(2)
    await store.set('acme', 'brief', VALUE, { ttlMs: 5000 })
    await store.set('acme', 'brief', VALUE, { ttlMs: 10 })
    await store.set('acme', 'kept', VALUE)
    clock.shift(10)
    const first = await codeOf(store.set('acme', 'new', VALUE))
    clock.shift(4990)
    expect([first, await codeOf(store.set('acme', 'newer', VALUE))]).toEqual(['resolved', 'store-full'])
  })

  it('throws away the expiry of a removed entry whose tenant holds nothing any more', async () => {
    const { store, clock, taken } = bench(1)
    await store.set('acme', 'removed', VALUE, { ttlMs: 10 })
    await store.delete('acme', 'removed')
    await store.set('globex', 'kept', VALUE)
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, pops: taken.pops }).toEqual({ code: 'store-full', pops: 1 })
  })

  it('throws away the expiry of a removed entry whose tenant holds another', async () => {
    const { store, clock, taken } = bench(1)
    await store.set('acme', 'removed', VALUE, { ttlMs: 10 })
    await store.delete('acme', 'removed')
    await store.set('acme', 'kept', VALUE)
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, pops: taken.pops }).toEqual({ code: 'store-full', pops: 1 })
  })

  it('counts an entry written twice at one instant with one lifetime out of the bound once', async () => {
    const { store, clock } = bench(2)
    await store.set('acme', 'brief', VALUE, { ttlMs: 10 })
    await store.set('acme', 'brief', VALUE, { ttlMs: 10 })
    await store.set('acme', 'kept', VALUE)
    clock.shift(10)
    expect([await codeOf(store.set('acme', 'new', VALUE)), await codeOf(store.set('acme', 'newer', VALUE))]).toEqual([
      'resolved',
      'store-full',
    ])
  })
})

describe('memoryKeyValueStore, a key rewritten often', () => {
  it('never holds more than 66 expiries for one entry rewritten a thousand times', async () => {
    const { store, clock, held, taken } = bench()
    let most = 0
    for (let write = 0; write < 1000; write += 1) {
      clock.shift(1)
      await store.set('acme', 'bucket', VALUE, { ttlMs: 60000 })
      most = Math.max(most, held())
    }
    expect({ most, rebuilds: taken.rebuilds, pops: taken.pops }).toEqual({ most: 66, rebuilds: 15, pops: 0 })
  })

  it('never holds more than twice its entries and 64 expiries when one of a hundred entries is rewritten', async () => {
    const { store, clock, held } = bench()
    for (let entry = 0; entry < 99; entry += 1) {
      await store.set('acme', `held-${entry}`, VALUE, { ttlMs: 60000 })
    }
    let most = 0
    for (let write = 0; write < 2000; write += 1) {
      clock.shift(1)
      await store.compareAndSet('acme', 'bucket', null, VALUE, { ttlMs: 1000 })
      await store.compareAndSet('acme', 'bucket', VALUE, VALUE, { ttlMs: 1000 })
      most = Math.max(most, held())
    }
    expect(most).toBe(264)
  })

  it('holds one expiry for each entry with a lifetime once it has built its expiries again', async () => {
    const { store, held, taken } = bench()
    await store.set('acme', 'without', VALUE)
    await store.set('globex', 'with', VALUE, { ttlMs: 60000 })
    for (let write = 0; write < 70; write += 1) {
      await store.set('acme', 'bucket', VALUE, { ttlMs: 60000 })
    }
    expect({ rebuilds: taken.rebuilds, held: held() }).toEqual({ rebuilds: 1, held: 2 })
  })

  it('still removes an entry when its lifetime runs out after the expiries were built again', async () => {
    const { store, clock, taken } = bench(2)
    await store.set('acme', 'kept', VALUE)
    for (let write = 0; write < 100; write += 1) {
      await store.set('acme', 'bucket', VALUE, { ttlMs: 10 })
    }
    clock.shift(10)
    const code = await codeOf(store.set('acme', 'new', VALUE))
    expect({ code, rebuilt: taken.rebuilds > 0, bucket: await store.get('acme', 'bucket') }).toEqual({
      code: 'resolved',
      rebuilt: true,
      bucket: null,
    })
  })
})
