/* lint-disable workspace/lib-require-jsdoc-example */
import type { JsonValue, ServiceEvent, Step } from '@hyperfrontend/server'
import type { Collection, KeyValueStore, MetadataDocument, MetadataStore } from '@hyperfrontend/server/store'
import type { DataLayout } from './data-dir'
import { randomBytes } from 'node:crypto'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { storeLease, typedCollection } from '@hyperfrontend/server/store'
import { readInstanceMark, writeInstanceMark } from './data-dir'

/** The instance's counters: how many repositories and profiles it holds, and the id that binds its stores to its data directory. */
export type Counters = {
  /** Always 1. */
  readonly schema: 1
  /** The repositories the registry holds. */
  readonly repositories: number
  /** The profiles, owners' included. */
  readonly profiles: number
  /** The instance's id, which `instance.json` holds too. */
  readonly instance: string
}

/** What a turn of a schedule is handed, when it runs while the instance holds its lease. */
export interface InstanceLease {
  /** Whether this process holds the lease now: it took or renewed it within the lease's time and has not lost it since. */
  held(): boolean
  /** One renewal: renews a held lease, and takes back a lost one, reporting the loss once. Never skipped for a lost lease. */
  renew(): Promise<void>
  /** Gives the lease up, so a successor need not wait for it to run out. */
  release(): Promise<void>
}

/** What the lease is taken with. */
export interface InstanceLeaseDeps {
  /** Wall time in milliseconds. */
  readonly now: () => number
  /** Waits a number of milliseconds, or less when the signal aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>
  /** Where the loss of the lease is reported. */
  readonly report: (event: ServiceEvent) => void
  /** Aborts the wait for the lease at boot. */
  readonly signal: AbortSignal
  /** The holder's text; `forge-` and 16 random hexadecimal characters when omitted. */
  readonly holder?: string
}

/** Name of the lease a running instance holds, so that only one process serves the data directory at a time. */
export const LEASE_NAME = 'instance'
/** How long a lease lasts after it was taken or last renewed. */
export const LEASE_TTL_MS = 30000
/** How often the holder renews the lease, well inside its time. */
export const LEASE_RENEW_MS = 10000
/** How long a start tries to take the lease before it gives up. */
const LEASE_WAIT_MS = 45000
const LEASE_TRY_MS = 1000

const INSTANCE_ID = /^[0-9a-f]{32}$/

/**
 * Tells whether a stored value is the counters document.
 *
 * @param value - A stored value.
 * @returns `true` for exactly the four members, each of its type.
 */
function isCounters(value: JsonValue): value is Counters {
  if (typeof value !== 'object' || value === null || isArray(value)) return false
  const named = ['schema', 'repositories', 'profiles', 'instance']
  const record = value as Readonly<Record<string, JsonValue>>
  return (
    keys(record).length === named.length &&
    named.every((name) => hasOwn(record, name)) &&
    record['schema'] === 1 &&
    isSafeInteger(record['repositories']) &&
    isSafeInteger(record['profiles']) &&
    typeof record['instance'] === 'string' &&
    INSTANCE_ID.test(record['instance'])
  )
}

/**
 * Opens the counters collection.
 *
 * @param metadata - The metadata store.
 * @returns The collection, whose one document is `instance`.
 */
export function countersCollection(metadata: MetadataStore): Collection<Counters> {
  return typedCollection(metadata, 'counters', isCounters)
}

/**
 * Writes a new instance id into stores that hold none, or takes the one another process wrote first.
 *
 * @param counters - The collection of the counters, whose document `instance` holds the id.
 * @param tenant - Whose counters document holds the id.
 * @returns The id the stores hold once the write is over.
 */
async function claimInstance(counters: Collection<Counters>, tenant: string): Promise<string> {
  const instance = randomBytes(16).toString('hex')
  const written = await counters.put(tenant, 'instance', { schema: 1, repositories: 0, profiles: 0, instance }, null)
  // why: two processes that boot on empty stores race to write the id before either holds the lease, and the one whose write is refused takes the id that won
  return ((written ?? (await counters.get(tenant, 'instance'))) as MetadataDocument<Counters>).value.instance
}

/**
 * Binds the data directory to the stores at boot: a directory without its mark takes the stores' id, a store without the id beside a
 * directory that names one fails the start, and with neither a new id is written to both.
 *
 * @param layout - The data directory's layout.
 * @param metadata - The metadata store.
 * @param tenant - The instance's tenant, which keys the counters document.
 * @returns The instance id, written to both sides when neither held one.
 */
export async function bindInstance(layout: DataLayout, metadata: MetadataStore, tenant: string): Promise<string> {
  const mark = readInstanceMark(layout)
  const counters = countersCollection(metadata)
  const stored = await counters.get(tenant, 'instance')
  if (stored === null && mark !== null) {
    throw createError(`the stores hold no instance; this data directory belongs to tenant ${mark.tenant} and instance ${mark.instance}`)
  }
  if (stored !== null && mark !== null && (mark.tenant !== tenant || mark.instance !== stored.value.instance)) {
    throw createError(
      `this data directory belongs to tenant ${mark.tenant} and instance ${mark.instance}; the stores are tenant ${tenant} and instance ${stored.value.instance}`
    )
  }
  const instance = stored?.value.instance ?? (await claimInstance(counters, tenant))
  if (mark === null) writeInstanceMark(layout, { tenant, instance })
  return instance
}

/**
 * Takes the instance's lease for its tenant at boot, trying every second for up to 45 s, so two processes on one store and one tenant
 * never both start.
 *
 * @param keyValue - The key-value store the lease lives in.
 * @param tenant - The instance's tenant, under which the lease is kept.
 * @param deps - The clock, the wait, the report and the boot's signal.
 * @returns The lease, held by this process.
 */
export async function takeInstanceLease(keyValue: KeyValueStore, tenant: string, deps: InstanceLeaseDeps): Promise<InstanceLease> {
  const lease = storeLease(keyValue, tenant, { holder: deps.holder ?? `forge-${randomBytes(8).toString('hex')}` })
  const started = deps.now()
  let heldUntil = 0
  let lost = false
  for (;;) {
    const at = deps.now()
    if (await lease.acquire(LEASE_NAME, LEASE_TTL_MS)) {
      heldUntil = at + LEASE_TTL_MS
      break
    }
    if (at - started >= LEASE_WAIT_MS || deps.signal.aborted) throw createError('another Forge process holds this data directory')
    await deps.sleep(LEASE_TRY_MS, deps.signal)
  }
  const held = (): boolean => !lost && deps.now() < heldUntil
  return freeze({
    held,
    renew: async () => {
      const at = deps.now()
      const kept = held() ? await lease.renew(LEASE_NAME, LEASE_TTL_MS) : await lease.acquire(LEASE_NAME, LEASE_TTL_MS)
      if (kept) {
        heldUntil = at + LEASE_TTL_MS
        lost = false
        return
      }
      if (!lost) {
        lost = true
        deps.report({
          type: 'failure',
          code: 'instance-lease-lost',
          name: 'Error',
          method: null,
          route: null,
          path: null,
          schedule: 'instance-lease',
        })
      }
    },
    release: async () => {
      await lease.release(LEASE_NAME)
    },
  })
}

/**
 * Refuses a request that would write while the instance does not hold its lease: every write route runs it before it writes anything or
 * spawns a child.
 *
 * @param lease - The instance's lease.
 * @returns A step that answers 503 `instance-lease-lost` without the lease, and passes on with it.
 */
export function requireLease(lease: Pick<InstanceLease, 'held'>): Step {
  return (_request, _context, next) => {
    if (!lease.held()) throw httpError(503, 'instance-lease-lost', { 'Retry-After': '10' })
    return next()
  }
}

/**
 * Wraps a schedule's turn so that it runs only while the instance holds its lease, and is skipped, reporting nothing more, without it.
 *
 * @param lease - The instance's lease.
 * @param turn - The schedule's own turn.
 * @returns A turn that asks for the lease first and does nothing without it.
 */
export function whileHeld<Context>(
  lease: Pick<InstanceLease, 'held'>,
  turn: (context: Context) => void | Promise<void>
): (context: Context) => void | Promise<void> {
  return (context) => (lease.held() ? turn(context) : undefined)
}

/**
 * Leaves out of a schedule's events what is not news: a turn that completed.
 *
 * @param report - The runner's report.
 * @returns A report that passes every failure and every turn that did not complete.
 */
export function newsOnly(report: (event: ServiceEvent) => void): (event: ServiceEvent) => void {
  return (event) => {
    if (event.type !== 'turn' || event.outcome !== 'completed') report(event)
  }
}
