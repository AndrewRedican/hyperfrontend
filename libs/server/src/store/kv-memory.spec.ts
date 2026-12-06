import type { KeyValueMemoryOptions } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { keyValueConformance } from './__test-utils__/conformance-kv'
import { leaseConformance } from './__test-utils__/conformance-lease'
import { bytesOf, codeOf, memoryKeyValueHarness, textOf } from './__test-utils__/harness'
import { memoryKeyValueStore } from './kv-memory'

keyValueConformance({ describe, it, expect }, memoryKeyValueHarness())
keyValueConformance({ describe, it, expect }, memoryKeyValueHarness(true))
leaseConformance({ describe, it, expect }, memoryKeyValueHarness())
leaseConformance({ describe, it, expect }, memoryKeyValueHarness(true))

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

describe('memoryKeyValueStore', () => {
  it('ME-1 purges every expired entry on a write once sweepEveryMs has passed', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ sweepEveryMs: 1000 }, { now: clock.now })
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 500 })
    await store.set('acme', 'kept', bytesOf('value'), { ttlMs: 5000 })
    clock.shift(1000)
    await store.set('globex', 'trigger', bytesOf('value'))
    clock.shift(-900)
    const kept = await store.get('acme', 'kept')
    expect({ brief: await store.get('acme', 'brief'), kept: kept === null ? null : textOf(kept.value) }).toEqual({
      brief: null,
      kept: 'value',
    })
  })

  it('only hides an expired entry until sweepEveryMs has passed', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ sweepEveryMs: 1000 }, { now: clock.now })
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 500 })
    clock.shift(999)
    await store.set('acme', 'trigger', bytesOf('value'))
    clock.shift(-900)
    expect(await store.get('acme', 'brief')).not.toBeNull()
  })

  it('ME-3 names each bad option on one line of one TypeError', () => {
    expect(refusedLines(() => memoryKeyValueStore({ maxValueBytes: 0, maxEntries: 1.5, sweepEveryMs: 999 }))).toEqual([
      'Invalid memoryKeyValueStore options:',
      '  - "maxValueBytes" must be an integer between 1 and 16777216.',
      '  - "maxEntries" must be an integer between 1 and 10000000.',
      '  - "sweepEveryMs" must be an integer between 1000 and 86400000.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => memoryKeyValueStore({ maxEntry: 1000 } as KeyValueMemoryOptions))).toEqual([
      'Invalid memoryKeyValueStore options:',
      '  - "maxEntry" is not an option.',
    ])
  })

  it('accepts each option at the edges of its range', () => {
    expect(
      refusedLines(() => [
        memoryKeyValueStore({ maxValueBytes: 1, maxEntries: 1, sweepEveryMs: 1000 }),
        memoryKeyValueStore({ maxValueBytes: 16777216, maxEntries: 10000000, sweepEveryMs: 86400000 }),
      ])
    ).toEqual([])
  })

  it('ME-4 at maxEntries, a write of a new key purges what has expired and succeeds', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: clock.now })
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 })
    await store.set('acme', 'kept', bytesOf('value'))
    clock.shift(10)
    expect(await codeOf(store.set('acme', 'new', bytesOf('value')))).toBe('resolved')
  })

  it('ME-4 at maxEntries with nothing expired, a write of a new key is store-full', async () => {
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: handClock().now })
    await store.set('acme', 'first', bytesOf('value'))
    await store.set('acme', 'second', bytesOf('value'))
    expect(await codeOf(store.compareAndSet('acme', 'third', null, bytesOf('value')))).toBe('store-full')
  })

  it('at maxEntries, a write of a new key succeeds once the earliest expiry a purge left has passed', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: clock.now })
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 })
    await store.set('acme', 'longer', bytesOf('value'), { ttlMs: 20 })
    clock.shift(10)
    await store.set('acme', 'kept', bytesOf('value'))
    clock.shift(10)
    expect(await codeOf(store.set('acme', 'new', bytesOf('value')))).toBe('resolved')
  })

  it('at maxEntries, a write of a new key succeeds once an entry rewritten with a lifetime has expired', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: clock.now })
    await store.set('acme', 'first', bytesOf('value'))
    await store.set('acme', 'second', bytesOf('value'), { ttlMs: 5000 })
    await store.set('acme', 'first', bytesOf('value'), { ttlMs: 10 })
    clock.shift(10)
    expect(await codeOf(store.set('acme', 'new', bytesOf('value')))).toBe('resolved')
  })

  it('ME-4 at maxEntries, a write that replaces an entry succeeds', async () => {
    const store = memoryKeyValueStore({ maxEntries: 2 }, { now: handClock().now })
    await store.set('acme', 'first', bytesOf('value'))
    await store.set('acme', 'second', bytesOf('value'))
    expect(await codeOf(store.set('acme', 'second', bytesOf('other')))).toBe('resolved')
  })

  it('reads as before after a write that was refused for the bound', async () => {
    const store = memoryKeyValueStore({ maxEntries: 1 }, { now: handClock().now })
    await store.set('acme', 'first', bytesOf('value'))
    await codeOf(store.set('globex', 'second', bytesOf('value')))
    expect([await store.get('acme', 'first'), await store.get('globex', 'second')]).toEqual([
      expect.objectContaining({ key: 'first' }),
      null,
    ])
  })

  it('counts a removed entry out of the bound', async () => {
    const store = memoryKeyValueStore({ maxEntries: 1 }, { now: handClock().now })
    await store.set('acme', 'first', bytesOf('value'))
    await store.delete('acme', 'first')
    expect(await codeOf(store.set('acme', 'second', bytesOf('value')))).toBe('resolved')
  })

  it('ME-7 with no dependencies, stamps a write between two readings of Date.now', async () => {
    const before = Date.now()
    const store = memoryKeyValueStore()
    await store.set('acme', 'stamped', bytesOf('value'))
    const createdAt = (await store.get('acme', 'stamped'))?.createdAt ?? 0
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(memoryKeyValueStore())).toBe(true)
  })
})
