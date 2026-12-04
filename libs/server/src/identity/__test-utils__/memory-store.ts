import type { ServiceClock } from '../../service/clock'
import type { IdentityStore, StoreWrite } from '../types'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One write a memory store took. */
export interface StoreWriteRecord {
  /** The key written. */
  readonly key: string
  /** The value written; `null` for a removal. */
  readonly value: string | null
  /** The lifetime the write asked for, in milliseconds. */
  readonly ttlMs: number
}

/** An `IdentityStore` in memory, for specs: it keeps time on a clock a spec moves, records its writes and rejects on demand. */
export interface MemoryStore extends IdentityStore {
  /** Every write that was applied, in order, with the lifetime it asked for. */
  readonly writes: StoreWriteRecord[]
  /** Makes every operation reject with the error given, or with one of its own, until `heal` is called: a store that cannot be reached. */
  fail(error?: unknown): void
  /** Ends what `fail` began. */
  heal(): void
  /** The keys that hold a value that has not expired, in the order they were first written. */
  keys(): readonly string[]
}

/** A value and the reading of the clock at which it expires. */
interface Entry {
  /** The text under the key. */
  readonly value: string
  /** The clock's reading from which the entry reads as absent. */
  readonly expiresAt: number
}

/**
 * Builds an `IdentityStore` that lives in memory and expires its entries on the clock it is given, which in a spec is the hand clock.
 * An expired entry reads as absent. It is not the store entry's memory store: it rejects on demand, which a real store does not.
 *
 * @param clock - The clock lifetimes are counted on.
 * @returns The store, with its record of writes and the switch that makes it reject.
 *
 * @example Playing a store that cannot be reached
 * ```typescript
 * const clock = handClock()
 * const store = memoryStore(clock)
 * await store.set('identity:sid:abc', '1', { ttlMs: 60000 })
 * clock.shift(60000)
 * await store.get('identity:sid:abc') // null: expired
 * store.fail(new Error('down'))
 * await store.get('identity:sid:abc') // rejects with that error
 * ```
 */
export function memoryStore(clock: ServiceClock): MemoryStore {
  const entries = createMap<string, Entry>()
  const writes: StoreWriteRecord[] = []
  let failure: readonly [unknown] | null = null
  const live = (key: string): string | null => {
    const entry = entries.get(key)
    return entry !== undefined && clock.now() < entry.expiresAt ? entry.value : null
  }
  const write = (key: string, value: string | null, options: StoreWrite): void => {
    writes.push(freeze({ key, value, ttlMs: options.ttlMs }))
    if (value === null) {
      entries.delete(key)
    } else {
      entries.set(key, { value, expiresAt: clock.now() + options.ttlMs })
    }
  }
  const guarded = async <Result>(operation: () => Result): Promise<Result> => {
    if (failure !== null) {
      throw failure[0]
    }
    return operation()
  }
  return freeze({
    get: (key: string) => guarded(() => live(key)),
    set: (key: string, value: string, options: StoreWrite) => guarded(() => write(key, value, options)),
    compareAndSet: (key: string, expected: string | null, next: string | null, options: StoreWrite) =>
      guarded(() => {
        if (live(key) !== expected) {
          return false
        }
        write(key, next, options)
        return true
      }),
    writes,
    fail: (error: unknown = createError('memory store: the store cannot be reached')) => {
      failure = [error]
    },
    heal: () => {
      failure = null
    },
    keys: () => freeze([...entries.keys()].filter((key) => live(key) !== null)),
  })
}
