import type { ScheduleMemory } from '../service/schedule-contract'
import type { WatchedStore } from './__test-utils__/rate-limit-kit'
import type { KeyValueStore } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { bytesOf, codeOf, textOf } from './__test-utils__/harness'
import { watchedStore } from './__test-utils__/rate-limit-kit'
import { memoryKeyValueStore } from './kv-memory'
import { storeMemory } from './schedule-memory'
import { storeError } from './store-error'

const SIGNAL = new AbortController().signal
const EARLIER = 1700000000000
const LATER = 1700000060000

/** A schedule's memory on a memory store whose calls are recorded. */
interface Bench {
  /** The memory under test, bound to the tenant `acme`. */
  readonly memory: ScheduleMemory
  /** The store behind it, with every call it was given. */
  readonly watched: WatchedStore
}

/**
 * Builds a memory on a watched memory store.
 *
 * @param members - Members that stand in for the store's own.
 * @returns The memory and the watched store.
 */
const bench = (members: Partial<KeyValueStore> = {}): Bench => {
  const watched = watchedStore({ ...memoryKeyValueStore({}, { now: handClock().now }), ...members })
  return { memory: storeMemory(watched.store, 'acme'), watched }
}

/**
 * Reads the record of the schedule `collect` as the store holds it.
 *
 * @param store - The store behind a memory.
 * @returns The entry's text, or `null` for no entry.
 */
const recordOf = async (store: KeyValueStore): Promise<string | null> => {
  const entry = await store.get('acme', 'schedule/collect')
  return entry === null ? null : textOf(entry.value)
}

/**
 * Lists the lines of the error the factory throws for its arguments.
 *
 * @param store - What is handed over as the store.
 * @param tenant - What is handed over as the tenant.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (store: unknown, tenant: unknown): string[] => {
  try {
    storeMemory(store as KeyValueStore, tenant as string)
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('storeMemory, its construction', () => {
  it('throws one TypeError that names every problem', () => {
    expect(refusedLines({ get: async () => null }, '')).toEqual([
      'Invalid storeMemory options:',
      '  - "store" must be a key-value store with "get", "compareAndSet".',
      '  - "tenant" must be 1 to 128 characters from "!" to "~".',
    ])
  })

  it('refuses a tenant outside its rule alone', () => {
    expect(refusedLines(memoryKeyValueStore(), 'my service')).toEqual([
      'Invalid storeMemory options:',
      '  - "tenant" must be 1 to 128 characters from "!" to "~".',
    ])
  })

  it('needs no more of a store than its read and its compare-and-set', async () => {
    const { get, compareAndSet } = memoryKeyValueStore()
    const memory = storeMemory({ get, compareAndSet } as KeyValueStore, 'acme')
    await memory.write('collect', EARLIER, null)
    expect(await memory.read('collect', SIGNAL)).toBe(EARLIER)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(storeMemory(memoryKeyValueStore(), 'acme'))).toBe(true)
  })
})

describe('storeMemory, read', () => {
  it('answers null when the schedule has no record', async () => {
    expect(await bench().memory.read('collect', SIGNAL)).toBeNull()
  })

  it('answers the time that was recorded, as a number', async () => {
    const { memory } = bench()
    await memory.write('collect', EARLIER, null)
    expect(await memory.read('collect', SIGNAL)).toBe(EARLIER)
  })

  it('reads the entry schedule/<name> of its tenant, once', async () => {
    const { memory, watched } = bench()
    await memory.read('collect', SIGNAL)
    expect(watched.calls).toEqual([['get', 'acme', 'schedule/collect']])
  })

  it('reads a record of zero', async () => {
    const { memory, watched } = bench()
    await watched.store.set('acme', 'schedule/collect', bytesOf('0'))
    expect(await memory.read('collect', SIGNAL)).toBe(0)
  })

  it('reads a record of sixteen digits', async () => {
    const { memory, watched } = bench()
    await watched.store.set('acme', 'schedule/collect', bytesOf('9007199254740991'))
    expect(await memory.read('collect', SIGNAL)).toBe(9007199254740991)
  })

  for (const stored of ['', 'yesterday', '-1', '01', '1700000000000.5', '1e12', ' 1700000000000', '17000000000000000', '１７']) {
    it(`rejects with store-value-invalid for a stored value of ${JSON.stringify(stored)}`, async () => {
      const { memory, watched } = bench()
      await watched.store.set('acme', 'schedule/collect', bytesOf(stored))
      expect(await codeOf(memory.read('collect', SIGNAL))).toBe('store-value-invalid')
    })
  }

  it('rejects with store-value-invalid for bytes that are no text', async () => {
    const { memory, watched } = bench()
    await watched.store.set('acme', 'schedule/collect', new Uint8Array([0xff, 0x31]))
    expect(await codeOf(memory.read('collect', SIGNAL))).toBe('store-value-invalid')
  })

  it('reads whatever its signal says, since an operation of a store takes none', async () => {
    const controller = new AbortController()
    controller.abort()
    const { memory } = bench()
    await memory.write('collect', EARLIER, null)
    expect(await memory.read('collect', controller.signal)).toBe(EARLIER)
  })

  it('keeps the records of two schedules apart', async () => {
    const { memory } = bench()
    await memory.write('collect', EARLIER, null)
    await memory.write('report', LATER, null)
    expect([await memory.read('collect', SIGNAL), await memory.read('report', SIGNAL)]).toEqual([EARLIER, LATER])
  })

  it('keeps the records of one schedule in two tenants apart', async () => {
    const store = memoryKeyValueStore()
    await storeMemory(store, 'acme').write('collect', EARLIER, null)
    expect(await storeMemory(store, 'globex').read('collect', SIGNAL)).toBeNull()
  })

  it('passes a rejection of the store on as it is', async () => {
    const failure = storeError('store-unavailable')
    const { memory } = bench({ get: () => Promise.reject(failure) })
    expect(await memory.read('collect', SIGNAL).catch((error: unknown) => error)).toBe(failure)
  })
})

describe('storeMemory, write', () => {
  it('records the first start with one compare-and-set from no entry', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    expect({ calls: [...watched.calls], record: await recordOf(watched.store) }).toEqual({
      calls: [['compareAndSet', 'acme', 'schedule/collect']],
      record: `${EARLIER}`,
    })
  })

  it('gives the entry no expiry', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    expect((await watched.store.get('acme', 'schedule/collect'))?.expiresAt).toBeNull()
  })

  it('writes a later start over the record it was told it replaces, with one compare-and-set', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    await memory.write('collect', LATER, EARLIER)
    expect({ calls: watched.calls.length, record: await recordOf(watched.store) }).toEqual({ calls: 2, record: `${LATER}` })
  })

  it('writes an earlier start over the record it was told it replaces: how a record of a wrong clock is corrected', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', LATER, null)
    await memory.write('collect', EARLIER, LATER)
    expect(await recordOf(watched.store)).toBe(`${EARLIER}`)
  })

  it('leaves a later record another process wrote: a straggler does not move the record back', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    await memory.write('collect', LATER, EARLIER)
    await memory.write('collect', EARLIER + 1, EARLIER)
    expect({ calls: watched.calls.slice(2).map(([member]) => member), record: await recordOf(watched.store) }).toEqual({
      calls: ['compareAndSet', 'get'],
      record: `${LATER}`,
    })
  })

  it('leaves a later record when it knew of none', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', LATER, null)
    await memory.write('collect', EARLIER, null)
    expect(await recordOf(watched.store)).toBe(`${LATER}`)
  })

  it('replaces an earlier record another process wrote, from the bytes it just read', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    await memory.write('collect', LATER, EARLIER - 1)
    expect({ calls: watched.calls.slice(1).map(([member]) => member), record: await recordOf(watched.store) }).toEqual({
      calls: ['compareAndSet', 'get', 'compareAndSet'],
      record: `${LATER}`,
    })
  })

  it('replaces a stored value that is no time', async () => {
    const { memory, watched } = bench()
    await watched.store.set('acme', 'schedule/collect', bytesOf('yesterday'))
    await memory.write('collect', EARLIER, null)
    expect(await recordOf(watched.store)).toBe(`${EARLIER}`)
  })

  it('writes when the record it was told it replaces is gone', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', LATER, EARLIER)
    expect({ calls: watched.calls.map(([member]) => member), record: await recordOf(watched.store) }).toEqual({
      calls: ['compareAndSet', 'get', 'compareAndSet'],
      record: `${LATER}`,
    })
  })

  it('writes the same start again without harm', async () => {
    const { memory, watched } = bench()
    await memory.write('collect', EARLIER, null)
    await memory.write('collect', EARLIER, null)
    expect(await recordOf(watched.store)).toBe(`${EARLIER}`)
  })

  it('resolves when its second compare-and-set is lost too, and leaves what the winner wrote', async () => {
    const inner = memoryKeyValueStore()
    const { memory, watched } = bench({
      get: inner.get,
      set: inner.set,
      compareAndSet: async () => false,
    })
    await inner.set('acme', 'schedule/collect', bytesOf(`${EARLIER}`))
    const settled = await memory.write('collect', LATER, null)
    expect({ settled, calls: watched.calls.map(([member]) => member), record: await recordOf(inner) }).toEqual({
      settled: undefined,
      calls: ['compareAndSet', 'get', 'compareAndSet'],
      record: `${EARLIER}`,
    })
  })

  for (const startedAt of [-1, 1700000000000.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '1700000000000', null]) {
    it(`rejects a start of ${String(startedAt)} with store-argument-invalid and writes nothing`, async () => {
      const { memory, watched } = bench()
      expect({ code: await codeOf(memory.write('collect', startedAt as number, null)), calls: watched.calls }).toEqual({
        code: 'store-argument-invalid',
        calls: [],
      })
    })
  }

  it('passes a rejection of the first compare-and-set on as it is', async () => {
    const { memory } = bench({ compareAndSet: () => Promise.reject(storeError('store-busy')) })
    expect(await codeOf(memory.write('collect', EARLIER, null))).toBe('store-busy')
  })

  it('passes a rejection of the read on as it is', async () => {
    const { memory } = bench({ compareAndSet: async () => false, get: () => Promise.reject(storeError('store-closed')) })
    expect(await codeOf(memory.write('collect', EARLIER, null))).toBe('store-closed')
  })
})

describe('storeMemory, a name outside its rule', () => {
  for (const name of ['', 'nightly backup', 'a/b', 'n'.repeat(65)]) {
    it(`rejects ${JSON.stringify(name).slice(0, 20)} with store-argument-invalid from both members, before the store is asked`, async () => {
      const { memory, watched } = bench()
      expect({
        codes: [await codeOf(memory.read(name, SIGNAL)), await codeOf(memory.write(name, EARLIER, null))],
        calls: watched.calls,
      }).toEqual({ codes: ['store-argument-invalid', 'store-argument-invalid'], calls: [] })
    })
  }
})
