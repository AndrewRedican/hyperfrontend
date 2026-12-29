import type { Step } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { addressKey } from '@hyperfrontend/server/shield'
import { rateLimit } from '@hyperfrontend/server/store'
import { TENANT } from './state/documents'

/** What the read limits are built from. */
export interface ReadLimitOptions {
  /** Where the counts are kept. */
  readonly store: KeyValueStore
  /** How many reads of a JSON route one address may make a minute. */
  readonly readsPerMinute: number
  /** How many reads of a size report one address may make a minute. */
  readonly reportReadsPerMinute: number
  /** The clock the counts are kept on. */
  readonly now: () => number
}

// note: the JSON routes a read limit counts: the history, the package list, the release list and a package's size list; and a version's report, counted apart
const COUNTED = /^\/v1\/(?:downloads|packages|releases|sizes\/[^/]+\/[^/]+)$/
const REPORT = /^\/v1\/sizes\/[^/]+\/[^/]+\/[^/]+$/

/**
 * Counts reads of the routes a pattern matches against the client's address.
 *
 * @param name - The count's name in the store.
 * @param options - The store and the clock.
 * @param limit - How many reads one address may make a minute.
 * @param pattern - The paths counted.
 * @returns The step.
 */
function countReads(name: string, options: ReadLimitOptions, limit: number, pattern: RegExp): Step {
  return rateLimit(
    {
      name,
      store: options.store,
      limit,
      perMs: 60000,
      subject: (request, context) =>
        (request.method === 'GET' || request.method === 'HEAD') && pattern.test(request.path)
          ? { tenant: TENANT, key: addressKey(context.client.address) }
          : null,
    },
    { now: options.now }
  )
}

/**
 * Counts the reads of the JSON routes against the client's address: the history, the package list, the release list and a package's size
 * list together, and a version's report, a blob of up to 8 MiB, apart at its own rate. A badge, the health and readiness probes and every
 * other request pass uncounted: behind an image proxy every reader of a badge shares a few addresses, and a badge answers from memory.
 *
 * @param options - The store, the two rates and the clock.
 * @returns The two steps, to stand before the router.
 *
 * @example The limits of a service on a memory store
 * ```typescript
 * const reads = readLimits({ store: memoryKeyValueStore(), readsPerMinute: 600, reportReadsPerMinute: 60, now: Date.now })
 * // one address may read /v1/downloads 600 times at once and ten more each second after, and 60 reports and one more each second;
 * // a read past either answers 429 with Retry-After
 * ```
 */
export function readLimits(options: ReadLimitOptions): Step[] {
  return [
    countReads('reads', options, options.readsPerMinute, COUNTED),
    countReads('report-reads', options, options.reportReadsPerMinute, REPORT),
  ]
}
