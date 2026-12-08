import type { Step } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { rateLimit } from '@hyperfrontend/server/store'
import { TENANT } from './state/documents'

/** What the read limits are built from. */
export interface ReadLimitOptions {
  /** Where the counts are kept. */
  readonly store: KeyValueStore
  /** How many reads of a JSON route one address may make a minute. */
  readonly readsPerMinute: number
  /** The clock the counts are kept on. */
  readonly now: () => number
}

// note: the JSON routes a read limit counts: the history, the package list and a package's size list
const COUNTED = /^\/v1\/(?:downloads|packages|sizes\/[^/]+\/[^/]+)$/

/**
 * Names what a read is counted against: an IPv4 address as it is, and an IPv6 address by its first 64 bits, since the rest of one is free
 * to whoever holds the prefix.
 *
 * @param address - The client's address as the kernel gives it, empty where the socket reports none.
 * @returns The key of the count.
 *
 * @example Two addresses of one IPv6 network share a count
 * ```typescript
 * addressKey('2001:db8:1:2:aaaa::1') // => '2001:db8:1:2'
 * addressKey('2001:db8:1:2::9') // => '2001:db8:1:2'
 * addressKey('203.0.113.7') // => '203.0.113.7'
 * addressKey('') // => 'unknown'
 * ```
 */
export function addressKey(address: string): string {
  if (address === '') return 'unknown'
  if (!address.includes(':') || address.includes('.')) return address
  const [head = '', tail] = address.split('::')
  const leading = head === '' ? [] : head.split(':')
  const trailing = tail === undefined || tail === '' ? [] : tail.split(':')
  const groups = [...leading, ...'0'.repeat(8 - leading.length - trailing.length).split(''), ...trailing]
  return groups.slice(0, 4).join(':')
}

/**
 * Counts the reads of the JSON routes against the client's address: the history, the package list and a package's size list. A badge,
 * the health and readiness probes and every other request pass uncounted: behind an image proxy every reader of a badge shares a few
 * addresses, and a badge answers from memory.
 *
 * @param options - The store, the rate and the clock.
 * @returns The step, to stand before the router.
 *
 * @example The limit of a service on a memory store
 * ```typescript
 * const reads = readLimit({ store: memoryKeyValueStore(), readsPerMinute: 600, now: Date.now })
 * // the 601st read of /v1/downloads from one address inside a minute answers 429 with Retry-After
 * ```
 */
export function readLimit(options: ReadLimitOptions): Step {
  return rateLimit(
    {
      name: 'reads',
      store: options.store,
      limit: options.readsPerMinute,
      perMs: 60000,
      subject: (request, context) =>
        (request.method === 'GET' || request.method === 'HEAD') && COUNTED.test(request.path)
          ? { tenant: TENANT, key: addressKey(context.client.address) }
          : null,
    },
    { now: options.now }
  )
}
