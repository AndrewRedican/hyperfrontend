import type { Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { WriteLimitSettings } from './settings'
import { credentialKey } from '@hyperfrontend/server/identity'
import { rateLimit } from '@hyperfrontend/server/store'

/** The three counts the service holds requests to. */
export interface Limits {
  /** Counts every read against the client's address. A request that is no read, and a badge's, passes uncounted. */
  readonly reads: Step
  /** Counts every write against the credential that made it: one token, or one key. */
  readonly perCredential: Step<Identified>
  /** Counts a write against the run its path names. The service asks it only for a write that ends nothing. */
  readonly perRun: Step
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
  if (address === '') {
    return 'unknown'
  }
  if (!address.includes(':') || address.includes('.')) {
    return address
  }
  const [head = '', tail] = address.split('::')
  const leading = head === '' ? [] : head.split(':')
  const trailing = tail === undefined || tail === '' ? [] : tail.split(':')
  const groups = [...leading, ...'0'.repeat(8 - leading.length - trailing.length).split(''), ...trailing]
  return groups.slice(0, 4).join(':')
}

/**
 * Builds the service's three counts on one key-value store. Every write is counted per credential, so no holder of a run's credential can
 * spend another holder's allowance. A second count per run applies only to a write that ends nothing, so the reports a contradiction depends
 * on cannot be starved through a count that is shared. Reads are counted by client address.
 *
 * @param options - The store, the numbers and the clock.
 * @returns The three steps.
 *
 * @example The counts of a service on a memory store
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 * import config from '../service.config'
 *
 * const limits = createLimits({ store: memoryKeyValueStore(), writes: config.immutable.writeLimits, readsPerMinute: 600, now: Date.now })
 * // the 601st read of one address inside a minute answers 429 with Retry-After
 * ```
 */
export function createLimits(options: LimitOptions): Limits {
  const { store, writes, now } = options
  return {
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
