import type { ServiceEvent } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { createTextDecoder, createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil, floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressKey } from '@hyperfrontend/server/shield'

/** What the counts take from the process they run in, so a spec can stand in for each. */
export interface EgressCountDeps {
  /** Where the counts are kept, so that a restart forgives nothing. */
  readonly store: KeyValueStore
  /** The clock the windows are kept on, in milliseconds since the epoch. */
  readonly now: () => number
  /** Where a failed read or write of the store is reported. */
  readonly report: (event: ServiceEvent) => void
}

/** The bytes the service has answered with: those of the last sixty minutes, and each address's of the UTC day. */
export interface EgressCounts {
  /** The bytes the sixty minutes up to a time hold. */
  inWindow(at: number): number
  /** The seconds from a time until enough bytes have left the window for it to hold less than a budget; asked only of a window that holds the budget. */
  secondsUntilUnder(at: number, budget: number): number
  /** The bytes an address was answered with in the UTC day of a time. */
  ofAddress(address: string, at: number): number
  /** Adds the bytes of an answer to the minute of now and to the address's day. */
  charge(address: string, bytes: number): void
  /** Reads the window the store holds, before the service listens. */
  load(): Promise<void>
  /** Writes what changed since the last write: the window, and each address past a mebibyte. */
  flush(): Promise<void>
}

/** One address's count of a day, as the process keeps it. */
interface AddressCount {
  /** The bytes. */
  bytes: number
  /** Whether what the store held of it was added: a restart leaves its earlier bytes there. */
  merged: boolean
}

// note: The window is sixty minutes, kept as one count per minute, so a byte leaves it within a minute of an hour after it was sent.
const MINUTE_MS = 60000
const WINDOW_MINUTES = 60

/** A UTC day, in milliseconds: the window of an address's count. */
export const DAY_MS = 86400000

// note: An address's count is kept in the store only past 1 MiB, and at most 65,536 addresses are held, the longest unseen forgotten first.
const STORED_FROM = 1048576
const MOST_ADDRESSES = 65536

// note: The tenant the counts are kept under, a name of the service's own, and the key of the window.
const SERVICE_TENANT = 'artifact-host'
const WINDOW_KEY = 'egress/window'

/** The code of the failure reported when the store refuses the counts. */
export const EGRESS_STORE_FAILED = 'egress-store-failed'

/**
 * Reads a window as it is written: `minute:bytes` pairs between spaces. A pair that is not two whole numbers is left out, so a value
 * nobody of this service wrote reads as an empty window.
 *
 * @param text - The stored value.
 * @returns The pairs that read.
 *
 * @example Reading two minutes, one of them damaged
 * ```typescript
 * readWindow('29943360:120 29943361:x') // => [[29943360, 120]]
 * ```
 */
export function readWindow(text: string): readonly (readonly [number, number])[] {
  return text
    .split(' ')
    .map((pair) => pair.split(':').map(Number) as [number, number])
    .filter(([minute, bytes]) => isSafeInteger(minute) && isSafeInteger(bytes))
}

/**
 * Builds the counts of answer bytes: the service's over a sliding hour and each address's over a UTC day, counted in the process and kept
 * in the key-value store, so a deploy forgives neither. The window is read once, before the service listens. An address's count reaches
 * the store only past a mebibyte, when what the store already held of that day is added to it, so a scan of many addresses writes nothing.
 * A store that refuses a read or a write is reported once per run of failures, `egress-store-failed`, and the counts go on in the process.
 *
 * @param deps - The store, the clock and the report.
 * @returns The counts, frozen.
 *
 * @example Counting an answer and keeping it
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 *
 * const counts = createEgressCounts({ store: memoryKeyValueStore(), now: Date.now, report: () => undefined })
 * counts.charge('203.0.113.7', 143786)
 * counts.ofAddress('203.0.113.7', Date.now()) // => 143786
 * await counts.flush()
 * ```
 */
export function createEgressCounts(deps: EgressCountDeps): EgressCounts {
  const { store } = deps
  const minutes = createMap<number, number>()
  const addresses = createMap<string, AddressCount>()
  const pending = createMap<string, AddressCount>()
  const encoder = createTextEncoder()
  const decoder = createTextDecoder()
  let windowChanged = false
  let failing = false
  const failed = (error: unknown): void => {
    if (failing) return
    failing = true
    deps.report({
      type: 'failure',
      code: EGRESS_STORE_FAILED,
      name: error instanceof Error ? error.name : 'unknown',
      method: null,
      route: null,
      path: null,
    })
  }
  const markWindow = (): void => {
    windowChanged = true
  }
  const inWindow = (at: number): number => {
    const oldest = floor(at / MINUTE_MS) - WINDOW_MINUTES + 1
    let total = 0
    for (const [minute, bytes] of minutes) {
      if (minute < oldest) minutes.delete(minute)
      else total += bytes
    }
    return total
  }
  const keyOf = (address: string, at: number): string => `egress/address/${floor(at / DAY_MS)}/${addressKey(address)}`
  // how: a count is set again each time it is touched, so the map's first key is the address unseen the longest
  const own = (key: string): AddressCount => {
    const count = addresses.get(key) ?? { bytes: 0, merged: false }
    addresses.delete(key)
    addresses.set(key, count)
    if (addresses.size > MOST_ADDRESSES) {
      const [oldest] = addresses.keys()
      addresses.delete(oldest as string)
    }
    return count
  }
  const writeWindow = async (at: number): Promise<void> => {
    windowChanged = false
    inWindow(at)
    const text = [...minutes].map(([minute, bytes]) => `${minute}:${bytes}`).join(' ')
    await store.set(SERVICE_TENANT, WINDOW_KEY, encoder.encode(text), { ttlMs: 2 * WINDOW_MINUTES * MINUTE_MS })
  }
  const writeAddress = async (key: string, count: AddressCount): Promise<void> => {
    pending.delete(key)
    if (!count.merged) {
      const kept = Number(decoder.decode((await store.get(SERVICE_TENANT, key))?.value))
      count.bytes += isSafeInteger(kept) ? kept : 0
      count.merged = true
    }
    await store.set(SERVICE_TENANT, key, encoder.encode(`${count.bytes}`), { ttlMs: 2 * DAY_MS })
  }
  return freeze({
    inWindow,
    // how: the oldest minutes leave first, so the wait is until the minute whose leaving takes the count under the budget has left
    secondsUntilUnder: (at: number, budget: number) => {
      let left = inWindow(at)
      const leaving = [...minutes.keys()]
        .sort((first, second) => first - second)
        .find((minute) => {
          left -= minutes.get(minute) as number
          return left < budget
        }) as number
      return ceil(((leaving + WINDOW_MINUTES) * MINUTE_MS - at) / 1000)
    },
    ofAddress: (address: string, at: number) => addresses.get(keyOf(address, at))?.bytes ?? 0,
    charge: (address: string, bytes: number) => {
      const at = deps.now()
      const minute = floor(at / MINUTE_MS)
      minutes.set(minute, (minutes.get(minute) ?? 0) + bytes)
      markWindow()
      const key = keyOf(address, at)
      const count = own(key)
      count.bytes += bytes
      if (count.bytes > STORED_FROM) pending.set(key, count)
    },
    load: async () => {
      try {
        const kept = await store.get(SERVICE_TENANT, WINDOW_KEY)
        for (const [minute, bytes] of readWindow(decoder.decode(kept?.value))) minutes.set(minute, bytes)
      } catch (error) {
        failed(error)
      }
    },
    flush: async () => {
      const at = deps.now()
      const writes: (readonly [() => Promise<void>, () => void])[] = [
        ...(windowChanged ? [[() => writeWindow(at), markWindow] as const] : []),
        ...[...pending].map(([key, count]) => [() => writeAddress(key, count), (): void => void pending.set(key, count)] as const),
      ]
      for (const [write, restore] of writes) {
        try {
          await write()
          failing = false
        } catch (error) {
          restore()
          failed(error)
        }
      }
    },
  })
}
