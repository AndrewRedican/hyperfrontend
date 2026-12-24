import type { KeyValueEntry, KeyValueMemoryOptions, KeyValueStore, KeyValueWriteOptions, StoreDeps } from './contract'
import type { ExpiryHeap, ExpiryNode } from './expiry-heap'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions } from '../service/option-checks'
import { refuse } from './built-in-support'
import { expiryHeap } from './expiry-heap'
import { copyBytes, equalBytes, integerOptionProblem, keyProblem, tenantProblem, valueProblem, writeOptionsProblem } from './rules'
import { storeError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['maxValueBytes', 'maxEntries', 'sweepEveryMs'])

/** One entry as the store keeps it. */
interface Held {
  /** The store's own copy of the bytes. */
  readonly value: Uint8Array
  /** The clock's reading at the write. */
  readonly createdAt: number
  /** The clock's reading from which the entry reads as absent, or `null` for none. */
  readonly expiresAt: number | null
}

// note: Every write with a lifetime adds an expiry, and one of an entry since rewritten or removed stays until its instant.
// note: Past twice the entries held and this many more, the expiries are built again from the entries, at a cost each write that added one has paid a share of.
const SPARE_EXPIRIES = 64

/**
 * Builds a key-value store in the memory of this process. It holds no timer and nothing to close.
 * Expired entries are purged on a write, at most once per `sweepEveryMs` of its clock; an entry that expired reads as absent whether or not a purge has run.
 * A write that would add an entry while the store holds `maxEntries` first purges what has expired, and rejects with `store-full` when the store is still at its bound.
 * The store keeps its expiries in order of time, so a purge costs by the entries it removes and a write refused at the bound costs no pass over the store.
 *
 * @param options - The bounds of the store; each one left out takes its default.
 * @param deps - The clock, which is `Date.now` when left out.
 * @returns The store, frozen.
 * @throws {TypeError} `Invalid memoryKeyValueStore options:` and one line per option outside its range and per member that is no option.
 *
 * @example Writing an entry that lives one minute
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 *
 * const store = memoryKeyValueStore()
 * await store.set('acme', 'code/41c2', new TextEncoder().encode('sealed'), { ttlMs: 60000 })
 * const entry = await store.take('acme', 'code/41c2')
 * // entry.value holds the bytes, and a second take resolves null
 * ```
 *
 * @example A claim that only one caller wins
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 *
 * const store = memoryKeyValueStore({ maxEntries: 1000 })
 * const holder = new TextEncoder().encode('worker-a')
 * await store.compareAndSet('acme', 'lease/backup', null, holder, { ttlMs: 30000 }) // true
 * await store.compareAndSet('acme', 'lease/backup', null, holder, { ttlMs: 30000 }) // false
 * ```
 */
export function memoryKeyValueStore(options: KeyValueMemoryOptions = {}, deps: StoreDeps = {}): KeyValueStore {
  checkOptions('memoryKeyValueStore', options, OPTIONS, (given) => [
    integerOptionProblem('maxValueBytes', given['maxValueBytes'], 1, 16777216),
    integerOptionProblem('maxEntries', given['maxEntries'], 1, 10000000),
    integerOptionProblem('sweepEveryMs', given['sweepEveryMs'], 1000, 86400000),
  ])
  const { maxValueBytes = 262144, maxEntries = 100000, sweepEveryMs = 60000 } = options
  return keyValueMemory({ maxValueBytes, maxEntries, sweepEveryMs }, deps.now ?? dateNow, expiryHeap())
}

/**
 * Builds the key-value store in memory from bounds already checked, on a clock and on the heap its expiries are kept in.
 * Every entry with a lifetime has an expiry in the heap at its instant. An expiry whose entry was rewritten with another lifetime, or removed, stays behind:
 * it is told apart when its instant comes, by an entry that is gone or expires at another instant, and is thrown away. So a purge takes out of the heap
 * what has fallen due and nothing else, and never passes over the entries.
 *
 * @param bounds - The three bounds of the store, each inside its range.
 * @param now - Reads the store's clock, in milliseconds.
 * @param expiries - The heap of expiries, empty and the store's alone.
 * @returns The store, frozen.
 *
 * @example A store whose expiries a spec can count
 * ```typescript
 * const expiries = expiryHeap()
 * const store = keyValueMemory({ maxValueBytes: 262144, maxEntries: 100000, sweepEveryMs: 60000 }, Date.now, expiries)
 * await store.set('acme', 'code/41c2', new TextEncoder().encode('sealed'), { ttlMs: 60000 })
 * await store.set('acme', 'settings', new TextEncoder().encode('{}'))
 * expiries.size() // 1: an entry without a lifetime has no expiry
 * ```
 */
export function keyValueMemory(bounds: Required<KeyValueMemoryOptions>, now: () => number, expiries: ExpiryHeap): KeyValueStore {
  const { maxValueBytes, maxEntries, sweepEveryMs } = bounds
  // why: keyed by tenant first, so a tenant and a key are never joined into one string that two pairs could share
  const tenants = createMap<string, Map<string, Held>>()
  let count = 0
  let sweptAt = now()

  const live = (tenant: string, key: string): Held | null => {
    const held = tenants.get(tenant)?.get(key)
    return held !== undefined && (held.expiresAt === null || now() < held.expiresAt) ? held : null
  }
  const drop = (tenant: string, keys: Map<string, Held>, key: string): void => {
    keys.delete(key)
    count -= 1
    if (keys.size === 0) {
      tenants.delete(tenant)
    }
  }
  const purge = (): void => {
    sweptAt = now()
    for (let due = expiries.peek(); due !== undefined && due.at <= sweptAt; due = expiries.peek()) {
      expiries.pop()
      const keys = tenants.get(due.tenant)
      // why: only an entry that expires at this very instant is the one the expiry was added for, or one that has expired all the same
      if (keys !== undefined && keys.get(due.key)?.expiresAt === due.at) {
        drop(due.tenant, keys, due.key)
      }
    }
  }
  const lifetimes = (): ExpiryNode[] => {
    const nodes: ExpiryNode[] = []
    for (const [tenant, keys] of tenants) {
      for (const [key, { expiresAt }] of keys) {
        if (expiresAt !== null) {
          nodes.push({ at: expiresAt, tenant, key })
        }
      }
    }
    return nodes
  }
  const write = (tenant: string, key: string, value: Uint8Array, ttlMs: number | undefined): void => {
    if (now() - sweptAt >= sweepEveryMs) {
      purge()
    }
    // why: a write over a key the store still holds, expired or not, adds nothing and is never refused for the bound
    if (tenants.get(tenant)?.has(key) !== true) {
      if (count >= maxEntries) {
        purge()
      }
      if (count >= maxEntries) {
        throw storeError('store-full')
      }
      count += 1
    }
    const keys = tenants.get(tenant) ?? createMap<string, Held>()
    const createdAt = now()
    const expiresAt = ttlMs === undefined ? null : createdAt + ttlMs
    keys.set(key, { value: copyBytes(value), createdAt, expiresAt })
    tenants.set(tenant, keys)
    if (expiresAt !== null) {
      expiries.push({ at: expiresAt, tenant, key })
      if (expiries.size() > 2 * count + SPARE_EXPIRIES) {
        expiries.rebuild(lifetimes())
      }
    }
  }
  const remove = (tenant: string, key: string): void => drop(tenant, tenants.get(tenant) as Map<string, Held>, key)
  const entryOf = (tenant: string, key: string, held: Held): KeyValueEntry =>
    freeze({ tenant, key, value: copyBytes(held.value), createdAt: held.createdAt, expiresAt: held.expiresAt })

  return freeze({
    get: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      const held = live(tenant, key)
      return held === null ? null : entryOf(tenant, key, held)
    },
    set: async (tenant: string, key: string, value: Uint8Array, writeOptions?: KeyValueWriteOptions) => {
      refuse(tenantProblem(tenant), keyProblem(key), valueProblem(value, maxValueBytes), writeOptionsProblem(writeOptions))
      write(tenant, key, value, writeOptions?.ttlMs)
    },
    delete: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      if (live(tenant, key) === null) {
        return false
      }
      remove(tenant, key)
      return true
    },
    compareAndSet: async (
      tenant: string,
      key: string,
      expected: Uint8Array | null,
      next: Uint8Array | null,
      writeOptions?: KeyValueWriteOptions
    ) => {
      refuse(
        tenantProblem(tenant),
        keyProblem(key),
        expected === null ? null : valueProblem(expected, Infinity),
        next === null ? null : valueProblem(next, maxValueBytes),
        writeOptionsProblem(writeOptions),
        // why: a removal has no lifetime, so a lifetime beside one is a caller's mistake and not something to ignore
        next === null && writeOptions?.ttlMs !== undefined ? 'store-argument-invalid' : null
      )
      const held = live(tenant, key)
      if (expected === null ? held !== null : held === null || !equalBytes(held.value, expected)) {
        return false
      }
      if (next !== null) {
        write(tenant, key, next, writeOptions?.ttlMs)
      } else if (held !== null) {
        remove(tenant, key)
      }
      return true
    },
    take: async (tenant: string, key: string) => {
      refuse(tenantProblem(tenant), keyProblem(key))
      const held = live(tenant, key)
      if (held === null) {
        return null
      }
      remove(tenant, key)
      return entryOf(tenant, key, held)
    },
  })
}
