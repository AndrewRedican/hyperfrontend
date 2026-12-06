import type { KeyValueStore } from './contract'
import type { LeaseDeps } from './lease'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { codeOf, textOf } from './__test-utils__/harness'
import { watchedStore } from './__test-utils__/rate-limit-kit'
import { memoryKeyValueStore } from './kv-memory'
import { storeLease } from './lease'
import { storeError } from './store-error'

/**
 * Builds a store whose compare-and-set rejects, as that of a store that cannot be reached does.
 *
 * @param error - What the store rejects with.
 * @returns The store.
 */
const unreachable = (error: unknown): KeyValueStore => ({ ...memoryKeyValueStore(), compareAndSet: () => Promise.reject(error) })

/**
 * Lists the lines of the error the factory throws for its arguments.
 *
 * @param store - What is handed over as the store.
 * @param tenant - What is handed over as the tenant.
 * @param deps - What is handed over as the holder.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (store: unknown, tenant: unknown, deps?: unknown): string[] => {
  try {
    storeLease(store as KeyValueStore, tenant as string, deps as LeaseDeps)
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('storeLease, its construction', () => {
  it('throws one TypeError that names every problem', () => {
    expect(refusedLines({ get: async () => null }, 'my service', { holder: 'replica a' })).toEqual([
      'Invalid storeLease options:',
      '  - "store" must be a key-value store with "compareAndSet".',
      '  - "tenant" must be 1 to 128 characters from "!" to "~".',
      '  - "holder" must be 1 to 64 characters of A-Z, a-z, 0-9 and ". _ : / @ + = ~ -".',
    ])
  })

  for (const holder of ['', 'h'.repeat(65), 'replica#1', 7, null]) {
    it(`refuses the holder ${JSON.stringify(holder)?.slice(0, 20)}`, () => {
      expect(refusedLines(memoryKeyValueStore(), 'acme', { holder })).toEqual([
        'Invalid storeLease options:',
        '  - "holder" must be 1 to 64 characters of A-Z, a-z, 0-9 and ". _ : / @ + = ~ -".',
      ])
    })
  }

  it('refuses a member of its third argument that is not the holder, by its name', () => {
    expect(refusedLines(memoryKeyValueStore(), 'acme', { holder: 'replica-a', Holder: 'replica-a' })).toEqual([
      'Invalid storeLease options:',
      '  - "Holder" is not an option.',
    ])
  })

  it('refuses a third argument that is no object', () => {
    expect(refusedLines(memoryKeyValueStore(), 'acme', 'replica-a')).toEqual([
      'Invalid storeLease options:',
      '  - "options" must be an object.',
    ])
  })

  it('accepts a holder of 64 characters of the key alphabet, and a tenant of any visible character', () => {
    expect(refusedLines(memoryKeyValueStore(), 'acme|eu#12', { holder: `host-1.example:8080/@+=~_${'A'.repeat(39)}` })).toEqual([])
  })

  it('needs no more of a store than its compare-and-set', async () => {
    const { compareAndSet } = memoryKeyValueStore()
    expect(await storeLease({ compareAndSet } as KeyValueStore, 'acme').acquire('backup', 30000)).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(storeLease(memoryKeyValueStore(), 'acme'))).toBe(true)
  })
})

describe('storeLease, the holder', () => {
  it('writes a random UUID into a lease when no holder is given', async () => {
    const store = memoryKeyValueStore()
    await storeLease(store, 'acme').acquire('backup', 30000)
    const entry = await store.get('acme', 'lease/backup')
    expect(entry === null ? null : textOf(entry.value)).toEqual(
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    )
  })

  it('gives two leases built without a holder two holders, so one keeps the other out', async () => {
    const store = memoryKeyValueStore()
    const [first, second] = [storeLease(store, 'acme'), storeLease(store, 'acme')]
    expect([await first.acquire('backup', 30000), await second.acquire('backup', 30000)]).toEqual([true, false])
  })

  it('lets two leases that share a holder act as one process', async () => {
    const store = memoryKeyValueStore()
    const [first, second] = [storeLease(store, 'acme', { holder: 'replica-a' }), storeLease(store, 'acme', { holder: 'replica-a' })]
    expect([await first.acquire('backup', 30000), await second.renew('backup', 30000)]).toEqual([true, true])
  })
})

describe('storeLease, the operations it sends', () => {
  it('acquires a free lease with one compare-and-set', async () => {
    const watched = watchedStore(memoryKeyValueStore())
    await storeLease(watched.store, 'acme', { holder: 'replica-a' }).acquire('backup', 30000)
    expect({ calls: watched.calls, written: watched.written }).toEqual({
      calls: [['compareAndSet', 'acme', 'lease/backup']],
      written: ['replica-a'],
    })
  })

  it('asks a second time, from itself to itself, when the lease is not free', async () => {
    const watched = watchedStore(memoryKeyValueStore())
    const lease = storeLease(watched.store, 'acme', { holder: 'replica-a' })
    await lease.acquire('backup', 30000)
    await lease.acquire('backup', 30000)
    expect(watched.calls.length).toBe(3)
  })

  it('takes the lease for the time it is given, on the clock of the store', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({}, { now: clock.now })
    await storeLease(store, 'acme').acquire('backup', 45000)
    const entry = await store.get('acme', 'lease/backup')
    expect((entry?.expiresAt ?? 0) - clock.now()).toBe(45000)
  })

  it('renews for the time it is given, counted from the renewal', async () => {
    const clock = handClock()
    const store = memoryKeyValueStore({}, { now: clock.now })
    const lease = storeLease(store, 'acme')
    await lease.acquire('backup', 45000)
    clock.shift(15000)
    await lease.renew('backup', 30000)
    const entry = await store.get('acme', 'lease/backup')
    expect((entry?.expiresAt ?? 0) - clock.now()).toBe(30000)
  })

  it('removes the entry when the holder releases', async () => {
    const store = memoryKeyValueStore()
    const lease = storeLease(store, 'acme')
    await lease.acquire('backup', 30000)
    await lease.release('backup')
    expect(await store.get('acme', 'lease/backup')).toBeNull()
  })
})

describe('storeLease, a name outside its rule', () => {
  for (const name of ['', 'nightly backup', 'a/b', '.hidden', 'n'.repeat(65)]) {
    it(`rejects ${JSON.stringify(name).slice(0, 20)} with store-argument-invalid from each member, before the store is asked`, async () => {
      const watched = watchedStore(memoryKeyValueStore())
      const lease = storeLease(watched.store, 'acme')
      expect({
        codes: [await codeOf(lease.acquire(name, 30000)), await codeOf(lease.renew(name, 30000)), await codeOf(lease.release(name))],
        calls: watched.calls,
      }).toEqual({ codes: ['store-argument-invalid', 'store-argument-invalid', 'store-argument-invalid'], calls: [] })
    })
  }

  it('passes the refusal of a lifetime outside its rule on from the store', async () => {
    expect(await codeOf(storeLease(memoryKeyValueStore(), 'acme').acquire('backup', 0))).toBe('store-argument-invalid')
  })
})

describe('storeLease, a store that cannot be reached', () => {
  it('rejects each member with the error the store rejected with', async () => {
    const failure = storeError('store-unavailable')
    const lease = storeLease(unreachable(failure), 'acme')
    const caught = [
      await lease.acquire('backup', 30000).catch((error: unknown) => error),
      await lease.renew('backup', 30000).catch((error: unknown) => error),
      await lease.release('backup').catch((error: unknown) => error),
    ]
    expect(caught.map((error) => error === failure)).toEqual([true, true, true])
  })

  it('rejects an acquire whose second question fails, with that error', async () => {
    const inner = memoryKeyValueStore()
    let asked = 0
    const store: KeyValueStore = {
      ...inner,
      compareAndSet: (...call) => {
        asked += 1
        return asked === 2 ? Promise.reject(storeError('store-busy')) : inner.compareAndSet(...call)
      },
    }
    await storeLease(inner, 'acme', { holder: 'replica-b' }).acquire('backup', 30000)
    expect(await codeOf(storeLease(store, 'acme', { holder: 'replica-a' }).acquire('backup', 30000))).toBe('store-busy')
  })

  it('passes on a rejection that is no store error as it is', async () => {
    const failure = new Error('socket hang up')
    expect(
      await storeLease(unreachable(failure), 'acme')
        .renew('backup', 30000)
        .catch((error: unknown) => error)
    ).toBe(failure)
  })

  it('leaves no unhandled rejection behind a release whose caller drops the rejection', async () => {
    const lease = storeLease(unreachable(storeError('store-closed')), 'acme')
    lease.release('backup').then(undefined, () => undefined)
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })

  it('leaves no unhandled rejection behind an acquire and a renewal whose caller drops the rejection', async () => {
    const lease = storeLease(unreachable(storeError('store-closed')), 'acme')
    lease.acquire('backup', 30000).then(undefined, () => undefined)
    lease.renew('backup', 30000).then(undefined, () => undefined)
    // why: the runner fails this file on an unhandled rejection, so reaching the assertion is the proof
    expect(await flushPromises()).toBeUndefined()
  })
})
