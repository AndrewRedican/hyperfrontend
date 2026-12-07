import type { Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { PublishLimitSettings } from './settings'
import { credentialKey } from '@hyperfrontend/server/identity'
import { rateLimit } from '@hyperfrontend/server/store'

/** The three counts the service holds requests to. */
export interface Limits {
  /** Counts every request against the client's address. */
  readonly requests: Step
  /** Counts every publish against the credential that made it: one token, or one key. */
  readonly perCredential: Step<Identified>
  /** Counts a publish against the tenant and the name its path names. */
  readonly perName: Step
}

/** What the limits are built from. */
export interface LimitOptions {
  /** Where the counts are kept. */
  readonly store: KeyValueStore
  /** The two counts of a publish. */
  readonly publishes: PublishLimitSettings
  /** How many requests one address may make a minute. */
  readonly requestsPerMinute: number
  /** The clock the counts are kept on. */
  readonly now: () => number
}

// note: The tenant the count of an address is kept under: a request may have no caller, so the service uses a name of its own.
const SERVICE_TENANT = 'artifact-host'

/**
 * Names what a request is counted against: an IPv4 address as it is, and an IPv6 address by its first 64 bits, since the rest of one is
 * free to whoever holds the prefix.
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
 * Builds the service's three counts on one key-value store. Every request is counted by client address, publishes included, so a flood of
 * bad tokens from one address is bounded before any is verified. A publish is counted per credential, and per name, which bounds how fast one
 * name can fill its tenant's quota whatever number of tokens a publisher asks for.
 *
 * @param options - The store, the numbers and the clock.
 * @returns The three steps.
 *
 * @example The counts of a service on a memory store
 * ```typescript
 * import { memoryKeyValueStore } from '@hyperfrontend/server/store'
 * import config from '../service.config'
 *
 * const limits = createLimits({ store: memoryKeyValueStore(), publishes: config.immutable.publishLimits, requestsPerMinute: 600, now: Date.now })
 * // the 601st request of one address inside a minute answers 429 with Retry-After
 * ```
 */
export function createLimits(options: LimitOptions): Limits {
  const { store, publishes, now } = options
  return {
    requests: rateLimit(
      {
        name: 'requests',
        store,
        limit: options.requestsPerMinute,
        perMs: 60000,
        subject: (_request, context) => ({ tenant: SERVICE_TENANT, key: addressKey(context.client.address) }),
      },
      { now }
    ),
    perCredential: rateLimit<Identified>(
      {
        name: 'publishes.credential',
        store,
        ...publishes.perCredential,
        subject: (_request, context) => ({ tenant: context.principal.tenant, key: credentialKey(context.principal) }),
      },
      { now }
    ),
    perName: rateLimit(
      {
        name: 'publishes.name',
        store,
        ...publishes.perName,
        subject: (request) => ({ tenant: request.params['tenant'] as string, key: request.params['name'] as string }),
      },
      { now }
    ),
  }
}
