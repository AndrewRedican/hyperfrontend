import type { ScheduleMemory } from '../service/schedule-contract'
import type { KeyValueEntry, KeyValueStore } from './contract'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isIntegerBetween, refuseOptions } from '../service/option-checks'
import { refuse } from './built-in-support'
import { bytesText, storeProblem, tenantOptionProblem, textBytes } from './helper-support'
import { routeNameProblem } from './rules'

// note: A recorded time is the decimal text of milliseconds since the epoch, with no sign, no fraction and no leading zero.
const TIME_TEXT = /^(0|[1-9][0-9]{0,15})$/

/**
 * Reads an entry as the time a schedule recorded.
 *
 * @param entry - What the store holds under a schedule's key, or `null` for no entry.
 * @returns The time for the decimal text of one; `null` for no entry and for a value that is no such text.
 */
function recordedTime(entry: KeyValueEntry | null): number | null {
  if (entry === null) {
    return null
  }
  const text = bytesText(entry.value)
  return TIME_TEXT.test(text) ? Number(text) : null
}

/**
 * Builds a schedule's memory on a key-value store: the record of schedule `name` is the entry `schedule/<name>` of the tenant,
 * the decimal text of the time its last completed turn started, with no expiry. A read ignores its signal, since an operation of a store takes none.
 *
 * A write is a compare-and-set over the value the schedule says it replaces, so a write sent by a turn whose lease was then lost cannot land over its successor's record and move it back.
 * When that comparison fails the entry is read: a record of a later start is left as it is, and anything else, an earlier record or a value that is no time, is replaced once.
 * The record the schedule was told it replaces is overwritten even when it is later than the new start, which is how a record written by a wrong clock is ever corrected.
 *
 * A stored value that is no time rejects a read with `store-value-invalid`. A name outside the rule of a route's name, and a start that is no whole number of milliseconds,
 * reject with `store-argument-invalid`. A rejection of the store is passed on as it is.
 *
 * @param store - The store that holds the record, shared by every replica of the service.
 * @param tenant - The tenant the entries are kept under: the service's own constant, the same in every replica. Two services that share a store and a tenant and each run a schedule of one name share its record.
 * @returns The memory, frozen.
 * @throws {TypeError} `Invalid storeMemory options:` and one line per problem: a store without `get` and `compareAndSet`, a tenant outside its rule.
 *
 * @example An interval that survives a restart
 * ```typescript
 * import { startSchedule } from '@hyperfrontend/server'
 * import { memoryKeyValueStore, storeMemory } from '@hyperfrontend/server/store'
 *
 * const store = memoryKeyValueStore()
 * const schedule = startSchedule({
 *   name: 'collect',
 *   everyMs: 86400000,
 *   memory: storeMemory(store, 'my-service'),
 *   turn: async () => undefined,
 * })
 * // a process that starts an hour after a completed turn waits the other 23 before its first
 * ```
 *
 * @example A straggler's write does not move the record back
 * ```typescript
 * import { memoryKeyValueStore, storeMemory } from '@hyperfrontend/server/store'
 *
 * const memory = storeMemory(memoryKeyValueStore(), 'my-service')
 * await memory.write('collect', 1700000060000, null)
 * await memory.write('collect', 1700000000000, null) // believed there was no record: the later start is left
 * await memory.read('collect', new AbortController().signal) // 1700000060000
 * ```
 */
export function storeMemory(store: KeyValueStore, tenant: string): ScheduleMemory {
  refuseOptions('storeMemory', [storeProblem(store, ['get', 'compareAndSet']), tenantOptionProblem(tenant)])
  const keyOf = (name: string): string => {
    refuse(routeNameProblem(name))
    return `schedule/${name}`
  }
  return freeze({
    read: async (name: string) => {
      const entry = await store.get(tenant, keyOf(name))
      const time = recordedTime(entry)
      refuse(entry !== null && time === null ? 'store-value-invalid' : null)
      return time
    },
    write: async (name: string, startedAt: number, replaces: number | null) => {
      const key = keyOf(name)
      // why: text that is no time would reject every later read, so a start that has none is refused before anything is written
      refuse(isIntegerBetween(startedAt, 0, MAX_SAFE_INTEGER) ? null : 'store-argument-invalid')
      const next = textBytes(String(startedAt))
      if ((await store.compareAndSet(tenant, key, replaces === null ? null : textBytes(String(replaces)), next)) === true) {
        return
      }
      const entry = await store.get(tenant, key)
      // why: another process recorded a later start, and a completion never moves the record backwards
      if ((recordedTime(entry) ?? -1) > startedAt) {
        return
      }
      // why: one more comparison and no loop, since whoever wins it wrote a completion of this interval too
      await store.compareAndSet(tenant, key, entry === null ? null : entry.value, next)
    },
  })
}
