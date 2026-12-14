/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceEvent } from '@hyperfrontend/server'
import type { Shield } from '@hyperfrontend/server/shield'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createTextDecoder, createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'

/** The three budgets, each a count of bytes, or `null` for off. */
export interface Budgets {
  /** Bytes one address may receive anonymously in a UTC day. */
  readonly address: number | null
  /** Bytes about one repository served anonymously in a UTC hour. */
  readonly repository: number | null
  /** Bytes the instance serves anonymously in a UTC hour. */
  readonly instance: number | null
}

/** What a request is counted against: its address key, and the repository it is about, if any. */
export interface EgressSubject {
  /** The kernel's address key of the client. */
  readonly address: string
  /** The client's address as the kernel gives it, which a report to the shield names. */
  readonly client: string
  /** The repository's id, or `null` for a page about none. */
  readonly repository: string | null
  /** The request's method and path, for a report. */
  readonly method: string
  /** The request's canonical path. */
  readonly path: string
}

/** The anonymous egress of an instance. */
export interface Egress {
  /** Refuses a new anonymous answer when any budget is spent: 429 for the address, 503 for the repository and the instance. */
  check(subject: EgressSubject): Promise<void>
  /** Counts bytes served anonymously. */
  charge(subject: EgressSubject, bytes: number): Promise<void>
  /** Writes the changed counts to the store. */
  flush(): Promise<void>
  /** This hour's and today's counts against each budget, for the owner's status. */
  status(): unknown
}

/** What the budgets work with. */
export interface EgressDeps {
  /** The key-value store. */
  readonly store: KeyValueStore
  /** The instance's tenant. */
  readonly tenant: string
  /** The budgets. */
  readonly budgets: Budgets
  /** Wall time in milliseconds. */
  readonly now: () => number
  /** The shield the address budget's refusal is reported to, or `null`. */
  readonly shield: Shield | null
  /** Where a failed write is reported. */
  readonly report: (event: ServiceEvent) => void
}

/** The store keys of the three counts a request touches. */
interface CountKeys {
  /** The address's count of the day. */
  readonly address: string
  /** The repository's count of the hour, or `null`. */
  readonly repository: string | null
  /** The instance's count of the hour. */
  readonly instance: string
}

/** One count, as the process keeps it. */
interface Count {
  /** The bytes. */
  bytes: number
  /** Whether it changed since it was last written. */
  dirty: boolean
  /** Whether it is kept in the store: always for a repository and the instance, for an address once it passed 1 MiB. */
  stored: boolean
  /** How long its entry lives, in milliseconds. */
  readonly ttlMs: number
}

// note: An hour and a day, the windows; an address's count is kept in the store only past 1 MiB, and at most 65,536 addresses are held.
const HOUR_MS = 3600000
const DAY_MS = 86400000
const STORED_FROM = 1048576
const MOST_ADDRESSES = 65536

/**
 * Builds the three budgets of anonymous egress, counted in the process and written to the store at most once a second.
 *
 * @param deps - The store, the tenant, the budgets, the clock, the shield and the report.
 * @returns The budgets.
 */
export function createEgress(deps: EgressDeps): Egress {
  const { store, tenant, budgets } = deps
  const counts = createMap<string, Count>()
  const addresses = createMap<string, true>()
  const failedWindows = createMap<string, true>()
  const encoder = createTextEncoder()
  const decoder = createTextDecoder()
  const windowOf = (ms: number, hours: boolean): string =>
    createDate(ms)
      .toISOString()
      .slice(0, hours ? 13 : 10)
      .replace(/[-T]/g, '')
  const keys = (subject: EgressSubject): CountKeys => {
    const at = deps.now()
    return {
      address: `egress:address:${windowOf(at, false)}:${subject.address}`,
      repository: subject.repository === null ? null : `egress:repository:${windowOf(at, true)}:${subject.repository}`,
      instance: `egress:instance:${windowOf(at, true)}`,
    }
  }
  const reading = createMap<string, Promise<Count>>()
  const stored = async (key: string, ttlMs: number): Promise<Count> => {
    const known = counts.get(key)
    if (known !== undefined) return known
    // why: two answers that open a window at once wait on one read, so neither count replaces the other and loses its bytes
    const pending =
      reading.get(key) ??
      store
        .get(tenant, key)
        .catch(() => null)
        .then((entry) => {
          const count = { bytes: entry === null ? 0 : Number(decoder.decode(entry.value)), dirty: false, stored: true, ttlMs }
          counts.set(key, count)
          reading.delete(key)
          return count
        })
    reading.set(key, pending)
    return pending
  }
  const address = (key: string): Count => {
    const known = counts.get(key)
    addresses.delete(key)
    addresses.set(key, true)
    if (known !== undefined) return known
    const count = { bytes: 0, dirty: false, stored: false, ttlMs: 2 * DAY_MS }
    counts.set(key, count)
    if (addresses.size > MOST_ADDRESSES) {
      const [oldest] = addresses.keys()
      addresses.delete(oldest as string)
      counts.delete(oldest as string)
    }
    return count
  }
  const write = async (key: string, count: Count): Promise<void> => {
    count.dirty = false
    await store.set(tenant, key, encoder.encode(`${count.bytes}`), { ttlMs: count.ttlMs }).catch((error: unknown) => {
      count.dirty = true
      const window = key.split(':')[2] as string
      if (failedWindows.has(window)) return
      failedWindows.set(window, true)
      deps.report({
        type: 'failure',
        code: 'egress-store-failed',
        name: error instanceof Error ? error.name : 'unknown',
        method: null,
        route: null,
        path: null,
      })
    })
  }
  const retryAfter = (windowMs: number): string => `${ceil((windowMs - (deps.now() % windowMs)) / 1000)}`
  return freeze({
    check: async (subject: EgressSubject) => {
      const named = keys(subject)
      if (budgets.address !== null && address(named.address).bytes >= budgets.address) {
        deps.shield?.report({ address: subject.client, code: 'rate.exceeded', method: subject.method, path: subject.path })
        throw httpError(429, 'bandwidth-exhausted', { 'Retry-After': retryAfter(DAY_MS) })
      }
      if (
        budgets.repository !== null &&
        named.repository !== null &&
        (await stored(named.repository, 2 * HOUR_MS)).bytes >= budgets.repository
      ) {
        throw httpError(503, 'repository-egress-budget', { 'Retry-After': retryAfter(HOUR_MS) })
      }
      if (budgets.instance !== null && (await stored(named.instance, 2 * HOUR_MS)).bytes >= budgets.instance) {
        throw httpError(503, 'egress-budget', { 'Retry-After': retryAfter(HOUR_MS) })
      }
    },
    charge: async (subject: EgressSubject, bytes: number) => {
      const named = keys(subject)
      const own = address(named.address)
      if (!own.stored && own.bytes + bytes > STORED_FROM) {
        own.stored = true
        const entry = await store.get(tenant, named.address).catch(() => null)
        own.bytes += entry === null ? 0 : Number(decoder.decode(entry.value))
      }
      own.bytes += bytes
      own.dirty = own.stored
      for (const key of [named.repository, named.instance]) {
        if (key === null) continue
        const count = await stored(key, 2 * HOUR_MS)
        count.bytes += bytes
        count.dirty = true
      }
    },
    flush: async () => {
      const hour = windowOf(deps.now(), true)
      for (const [key, count] of counts) {
        if (count.dirty) await write(key, count)
        // why: a repository's or the instance's count of an hour gone by is read no more, so once written it leaves memory; an address's day leaves among the 65,536 kept
        if (!count.dirty && !key.startsWith('egress:address:') && key.split(':')[2] !== hour) counts.delete(key)
      }
    },
    status: () => {
      const named = keys({ address: '', client: '', repository: null, method: '', path: '' })
      return {
        instance: { bytes: counts.get(named.instance)?.bytes ?? 0, budget: budgets.instance },
        repository: { budget: budgets.repository },
        address: { budget: budgets.address },
      }
    },
  })
}
