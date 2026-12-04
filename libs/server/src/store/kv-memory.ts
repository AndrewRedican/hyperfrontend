import type { KeyValueEntry, KeyValueMemoryOptions, KeyValueStore, KeyValueWriteOptions, StoreDeps } from './contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from './built-in-support'
import { copyBytes, equalBytes, integerOptionProblem, keyProblem, refuseOptions, tenantProblem, ttlProblem, valueProblem } from './rules'
import { storeError } from './store-error'

/** One entry as the store keeps it. */
interface Held {
  /** The store's own copy of the bytes. */
  readonly value: Uint8Array
  /** The clock's reading at the write. */
  readonly createdAt: number
  /** The clock's reading from which the entry reads as absent, or `null` for none. */
  readonly expiresAt: number | null
}

/**
 * Builds a key-value store in the memory of this process. It holds no timer and nothing to close.
 * Expired entries are purged on a write, at most once per `sweepEveryMs` of its clock; an entry that expired reads as absent whether or not a purge has run.
 * A write that would add an entry while the store holds `maxEntries` first purges what has expired, and rejects with `store-full` when the store is still at its bound.
 *
 * @param options - The bounds of the store; each one left out takes its default.
 * @param deps - The clock, which is `Date.now` when left out.
 * @returns The store, frozen.
 * @throws {TypeError} `Invalid memoryKeyValueStore options:` and one line per option outside its range.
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
  const { maxValueBytes = 262144, maxEntries = 100000, sweepEveryMs = 60000 } = options
  refuseOptions('memoryKeyValueStore', [
    integerOptionProblem('maxValueBytes', maxValueBytes, 1, 16777216),
    integerOptionProblem('maxEntries', maxEntries, 1, 10000000),
    integerOptionProblem('sweepEveryMs', sweepEveryMs, 1000, 86400000),
  ])
  const now = deps.now ?? dateNow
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
    for (const [tenant, keys] of [...tenants]) {
      for (const [key, held] of [...keys]) {
        if (held.expiresAt !== null && held.expiresAt <= sweptAt) {
          drop(tenant, keys, key)
        }
      }
    }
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
    keys.set(key, { value: copyBytes(value), createdAt, expiresAt: ttlMs === undefined ? null : createdAt + ttlMs })
    tenants.set(tenant, keys)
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
      refuse(tenantProblem(tenant), keyProblem(key), valueProblem(value, maxValueBytes), ttlProblem(writeOptions?.ttlMs))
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
        ttlProblem(writeOptions?.ttlMs),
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
