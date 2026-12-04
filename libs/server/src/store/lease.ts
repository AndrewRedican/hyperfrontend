import type { Lease } from '../service/schedule-contract'
import type { KeyValueStore } from './contract'
import { randomUUID } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from './built-in-support'
import { storeProblem, tenantOptionProblem, textBytes } from './helper-support'
import { refuseOptions, routeNameProblem } from './rules'

/** What a lease on a key-value store is built with besides its store and its tenant. */
export interface LeaseDeps {
  /** What this process writes into a lease it holds: 1 to 64 characters of the key alphabet. A random UUID from `node:crypto` when omitted. */
  readonly holder?: string
}

// note: A holder is compared byte for byte and read by an operator, so it takes the alphabet of a key and a bound a log line can carry.
const HOLDER = /^[A-Za-z0-9._:/@+=~-]{1,64}$/

/**
 * Builds a lease on a key-value store: lease `name` is the entry `lease/<name>` of the tenant, and its value is the holder.
 * Acquiring is a compare-and-set from no entry to this holder with a lifetime, renewing one from this holder to itself, and releasing one from this holder to no entry.
 * The store's clock ends the lease of a holder that died, and no process compares its clock with another's.
 *
 * A holder that acquires again while it still holds is answered `true`, and its lease runs from that moment. A release by a holder that woke up late removes nothing of its successor's.
 * A name outside the rule of a route's name rejects with `store-argument-invalid`, and a rejection of the store is passed on as it is.
 *
 * Two services that share a store and a tenant and each run a schedule of one name share its lease, which is right for replicas and wrong otherwise:
 * the tenant is how unrelated services are kept apart.
 *
 * @param store - The store that holds the lease, shared by every process that competes for it.
 * @param tenant - The tenant the entries are kept under: the service's own constant, the same in every replica.
 * @param deps - The holder, when a process wants to name itself.
 * @returns The lease, frozen.
 * @throws {TypeError} `Invalid storeLease options:` and one line per problem: a store without `compareAndSet`, a tenant or a holder outside its rule.
 *
 * @example One turn of a schedule among replicas
 * ```typescript
 * import { startSchedule } from '@hyperfrontend/server'
 * import { memoryKeyValueStore, storeLease, storeMemory } from '@hyperfrontend/server/store'
 *
 * const store = memoryKeyValueStore()
 * const schedule = startSchedule({
 *   name: 'backup',
 *   everyMs: 3600000,
 *   maxTurnMs: 600000,
 *   memory: storeMemory(store, 'my-service'),
 *   lease: storeLease(store, 'my-service'),
 *   turn: async () => undefined,
 * })
 * ```
 *
 * @example Two holders and one lease
 * ```typescript
 * import { memoryKeyValueStore, storeLease } from '@hyperfrontend/server/store'
 *
 * const store = memoryKeyValueStore()
 * const first = storeLease(store, 'my-service', { holder: 'replica-a' })
 * const second = storeLease(store, 'my-service', { holder: 'replica-b' })
 * await first.acquire('backup', 30000) // true
 * await second.acquire('backup', 30000) // false
 * await first.release('backup')
 * await second.acquire('backup', 30000) // true
 * ```
 */
export function storeLease(store: KeyValueStore, tenant: string, deps: LeaseDeps = {}): Lease {
  const { holder = randomUUID() } = deps
  refuseOptions('storeLease', [
    storeProblem(store, ['compareAndSet']),
    tenantOptionProblem(tenant),
    typeof holder === 'string' && HOLDER.test(holder)
      ? null
      : '"holder" must be 1 to 64 characters of A-Z, a-z, 0-9 and ". _ : / @ + = ~ -".',
  ])
  const mine = textBytes(holder)
  const keyOf = (name: string): string => {
    refuse(routeNameProblem(name))
    return `lease/${name}`
  }
  return freeze({
    acquire: async (name: string, ttlMs: number) => {
      const key = keyOf(name)
      if ((await store.compareAndSet(tenant, key, null, mine, { ttlMs })) === true) {
        return true
      }
      // why: a holder that asks again still holds, and its lease runs from this moment as a renewal's does
      return store.compareAndSet(tenant, key, mine, mine, { ttlMs })
    },
    renew: async (name: string, ttlMs: number) => store.compareAndSet(tenant, keyOf(name), mine, mine, { ttlMs }),
    release: async (name: string) => {
      // why: from this holder to no entry, so a holder that woke up after its lease ran out removes nothing of its successor's
      await store.compareAndSet(tenant, keyOf(name), mine, null)
    },
  })
}
