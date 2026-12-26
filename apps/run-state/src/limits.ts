import type { Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { WriteLimitSettings } from './settings'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { credentialKey } from '@hyperfrontend/server/identity'
import { addressKey } from '@hyperfrontend/server/shield'
import { rateLimit } from '@hyperfrontend/server/store'

/** The counts the service holds requests to. */
export interface Limits {
  /** Counts every read against the client's address. A request that is no read, and a badge's, passes uncounted. */
  readonly reads: Step
  /** Counts every write against the credential that made it: one token, or one key. */
  readonly perCredential: Step<Identified>
  /** Counts a write against the run its path names. The service asks it only for a write that ends nothing. */
  readonly perRun: Step
  /** Counts a delivery of the CI host against the repository whose secret signed it: the one route that takes no credential to count by. */
  deliveries(tenant: string, repositoryId: string): Step
}

/** What the limits are built from. */
export interface LimitOptions {
  /** Where the counts are kept. */
  readonly store: KeyValueStore
  /** The two counts of a write. */
  readonly writes: WriteLimitSettings
  /** How many reads one address may make a minute. */
  readonly readsPerMinute: number
  /** The clock the counts are kept on. */
  readonly now: () => number
}

// note: The path of a badge: a tenant's build or coverage image.
const BADGE = /^\/v1\/[^/]+\/(?:badge|coverage)\.svg$/

/**
 * Tells whether a path is a badge's, which no read limit counts.
 *
 * @param path - The request's decoded path.
 * @returns `true` for a build or coverage badge of a tenant.
 */
function isBadge(path: string): boolean {
  return BADGE.test(path)
}

// note: The tenant the count of an address is kept under: a read has no caller, so the service uses a name of its own.
const SERVICE_TENANT = 'run-state'

// note: How many deliveries one repository's webhook may make a minute: far above the few events a run sends, far below what floods a store.
const DELIVERIES_PER_MINUTE = 120

/**
 * Builds the service's counts on one key-value store. Every write is counted per credential, so no holder of a run's credential can
 * spend another holder's allowance. A second count per run applies only to a write that ends nothing, so the reports a contradiction depends
 * on cannot be starved through a count that is shared. Reads are counted by client address, and the CI host's deliveries by the repository
 * whose secret signed them, 120 a minute.
 *
 * @param options - The store, the numbers and the clock.
 * @returns The three steps, and the count of each repository's deliveries.
 *
 * @example The counts of a service on a memory store
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 * import config from '../service.config'
 *
 * const limits = createLimits({ store: memoryKeyValueStore(), writes: config.immutable.writeLimits, readsPerMinute: 600, now: Date.now })
 * // one address may make 600 reads at once and ten more each second after; a read past that answers 429 with Retry-After
 * ```
 */
export function createLimits(options: LimitOptions): Limits {
  const { store, writes, now } = options
  const deliveries = createMap<string, Step>()
  return {
    deliveries: (tenant, repositoryId) => {
      const key = `${tenant} ${repositoryId}`
      const found = deliveries.get(key)
      if (found !== undefined) {
        return found
      }
      const counted = rateLimit(
        { name: 'deliveries', store, limit: DELIVERIES_PER_MINUTE, perMs: 60000, subject: () => ({ tenant, key: repositoryId }) },
        { now }
      )
      deliveries.set(key, counted)
      return counted
    },
    reads: rateLimit(
      {
        name: 'reads',
        store,
        limit: options.readsPerMinute,
        perMs: 60000,
        // why: behind an image proxy every reader of a badge shares a few addresses, and a badge answers from memory, so counting it would only break images
        subject: (request, context) =>
          (request.method === 'GET' || request.method === 'HEAD') && !isBadge(request.path)
            ? { tenant: SERVICE_TENANT, key: addressKey(context.client.address) }
            : null,
      },
      { now }
    ),
    perCredential: rateLimit<Identified>(
      {
        name: 'writes.credential',
        store,
        ...writes.perCredential,
        subject: (_request, context) => ({ tenant: context.principal.tenant, key: credentialKey(context.principal) }),
      },
      { now }
    ),
    perRun: rateLimit(
      {
        name: 'writes.run',
        store,
        ...writes.perRun,
        subject: (request) => ({
          tenant: request.params['tenant'] as string,
          key: `${request.params['host'] ?? request.query.get('host')}/${request.params['run'] ?? request.query.get('run')}`,
        }),
      },
      { now }
    ),
  }
}
