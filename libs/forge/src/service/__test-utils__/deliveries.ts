import type { ScheduleOptions, ServiceEvent } from '@hyperfrontend/server'
import type { AuditLog, EnqueueOptions, JobQueue, LeasedJob } from '@hyperfrontend/server/store'
import type { HeldSecret } from '../environment'
import type { ForgeJobs } from '../jobs'
import type { WrittenEvent } from '../pushes/event'
import type { HookRecord, RegistryCollections, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { ForgeSettings } from '../settings'
import type { HandClock } from './service'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { memoryAuditLog, memoryJobQueue, memoryMetadataStore } from '@hyperfrontend/server/store'
import { webhookSchedule } from '../hooks/worker'
import { createJobs } from '../jobs'
import { writePushEvent } from '../pushes/event'
import { registryCollections } from '../registry/documents'
import { SETTINGS } from './service'

/** The id of the bench's repository, `acme/widgets`. */
export const REPOSITORY_ID = 'a'.repeat(32)

/** The id of the bench's hook. */
export const HOOK_ID = 'c'.repeat(32)

/** The URL of the bench's hook. */
export const HOOK_URL = 'https://hooks.acme.example/forge?source=spec'

/** The value of the bench's hook secret, `ci`. */
export const HOOK_SECRET = 'the-ci-secret-of-16+'

/** The value the bench's hook secret had before, when a spec sets it. */
export const PREVIOUS_SECRET = 'the-ci-secret-before'

/** The bench's hook, as its record holds it. */
export const HOOK: HookRecord = { schema: 1, url: HOOK_URL, events: ['push', 'tag'], secret: 'ci', createdAt: 0 }

/** The bench's repository, as its record holds it. */
export const REPOSITORY: RepositoryRecord = {
  schema: 1,
  id: REPOSITORY_ID,
  namespace: 'acme',
  name: 'widgets',
  visibility: 'private',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1048576,
  allowForcePush: false,
  mirror: null,
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
}

/** The settings of the bench: one outbound origin, the hook's, and one hook secret that names a previous variable. */
export const HOOK_SETTINGS: ForgeSettings = {
  ...SETTINGS,
  outbound: ['https://hooks.acme.example'],
  hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI', previous: 'FORGE_HOOK_CI_BEFORE' }],
}

/** A timer the worker set on the bench's clock. */
export interface BenchTimer {
  /** How long it was set for. */
  readonly ms: number
  /** Fires it, as the clock would once that long had passed. */
  readonly fire: () => void
  /** Whether the worker cleared it. */
  cleared: boolean
}

/** What a spec may change about the bench. */
export interface BenchSetup {
  /** The HTTP function of the instance's options; the global `fetch` when omitted, as an instance without the option. */
  readonly fetch?: typeof fetch
  /** The settings; the bench's own when omitted. */
  readonly settings?: ForgeSettings
  /** The held secrets by variable; the hook's own secret and no previous one when omitted. */
  readonly held?: Readonly<Record<string, string | null>>
  /** The URL of the hook written; the bench's own when omitted. */
  readonly url?: string
  /** The tenant; `forge` when omitted. */
  readonly tenant?: string
  /** The job queue; one in memory on the bench's clock when omitted. */
  readonly queue?: JobQueue
}

/** What an event the bench enqueues is written from, beside the bench's own. */
export interface BenchEvent {
  /** `push` or `tag`. */
  readonly event?: 'push' | 'tag'
  /** The hook's id in the job. */
  readonly hook?: string
  /** The repository's id in the job. */
  readonly repository?: string
  /** The repository's path in the job. */
  readonly path?: string
  /** The ref's name. */
  readonly ref?: string
}

/** What a spec switches about the instance the bench stands in for. */
export interface BenchState {
  /** Whether the instance holds its lease. */
  held: boolean
  /** Whether the bench's repository is being closed. */
  closing: boolean
}

/** The webhook worker on memory stores, a hand clock and a stand-in for everything else of a running instance. */
export interface WorkerBench {
  /** The schedule the worker is. */
  readonly schedule: ScheduleOptions
  /** The job queue. */
  readonly queue: JobQueue
  /** The queues as the instance counts them. */
  readonly jobs: ForgeJobs
  /** The audit log. */
  readonly audit: AuditLog
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** Wall time of the stores, in milliseconds; a spec moves it by hand. */
  readonly clock: HandClock
  /** Every timer the worker set, in order. */
  readonly timers: BenchTimer[]
  /** Every event the worker reported. */
  readonly events: ServiceEvent[]
  /** What a spec switches: the instance's lease, and the repository's closing mark. */
  readonly state: BenchState
  /** Enqueues one event for the bench's hook, under a policy of its own when given, and answers its delivery id and body. */
  enqueue(over?: BenchEvent, options?: EnqueueOptions): Promise<WrittenEvent>
  /** Runs one turn of the worker, under a signal of the spec's when given. */
  turn(signal?: AbortSignal): Promise<void>
  /** Leases what is due in the worker's queue, as a later turn would. */
  due(): Promise<readonly LeasedJob[]>
  /** The codes of the failures reported, in order. */
  codes(): string[]
}

/**
 * Builds the webhook worker over memory stores with one repository and one hook written, so that a spec drives single turns: no listener,
 * no schedule and no timer of the system's.
 *
 * @param setup - What differs from the bench's own.
 * @returns The worker's schedule with its stores, its clock, its timers and what it reported.
 *
 * @example One delivery through a stand-in receiver
 * ```typescript
 * const receiver = standInReceiver()
 * const bench = await workerBench({ fetch: receiver.fetch })
 * await bench.enqueue()
 * await bench.turn()
 * ```
 */
export async function workerBench(setup: BenchSetup = {}): Promise<WorkerBench> {
  const clock: HandClock = { now: 1765238400000 }
  const state: BenchState = { held: true, closing: false }
  const timers: BenchTimer[] = []
  const events: ServiceEvent[] = []
  const tenant = setup.tenant ?? 'forge'
  const queue = setup.queue ?? memoryJobQueue({}, { now: () => clock.now })
  const audit = memoryAuditLog({}, { now: () => clock.now })
  const collections = registryCollections(memoryMetadataStore({ maxDocumentBytes: 4194304 }, { now: () => clock.now }))
  const jobs = createJobs(queue, tenant)
  const held = setup.held ?? { FORGE_HOOK_CI: HOOK_SECRET, FORGE_HOOK_CI_BEFORE: null }
  const secrets: Readonly<Record<string, HeldSecret | null>> = fromEntries(
    entries(held).map(([variable, value]) => [variable, value === null ? null : { reveal: () => value }])
  )
  await collections.repositories.put(tenant, 'acme/widgets', REPOSITORY, null)
  await collections.hooks.put(tenant, `${REPOSITORY_ID}/${HOOK_ID}`, { ...HOOK, url: setup.url ?? HOOK_URL }, null)
  const runtime = {
    tenant,
    settings: setup.settings ?? HOOK_SETTINGS,
    options: { fetch: setup.fetch },
    values: { held: secrets },
    stores: { jobs: queue, audit },
    git: { closing: () => state.closing },
    lease: { held: () => state.held },
    clock: {
      now: () => clock.now,
      setTimeout: (callback: () => void, ms: number) => {
        const timer: BenchTimer = { ms, fire: callback, cleared: false }
        timers.push(timer)
        return timer
      },
      clearTimeout: (handle: unknown) => {
        ;(handle as BenchTimer).cleared = true
      },
    },
    report: (event: ServiceEvent) => events.push(event),
    now: () => clock.now,
  } as unknown as ForgeRuntime
  const schedule = webhookSchedule(runtime, { collections, jobs } as unknown as Registry)
  return {
    schedule,
    queue,
    jobs,
    audit,
    collections,
    clock,
    timers,
    events,
    state,
    enqueue: async (over = {}, options = undefined) => {
      const event = over.event ?? 'push'
      const path = over.path ?? 'acme/widgets'
      const repository = over.repository ?? REPOSITORY_ID
      const written = writePushEvent({
        event,
        id: repository,
        path,
        url: `https://git.acme.example/${path}`,
        ref: over.ref ?? 'refs/heads/main',
        before: '0'.repeat(40),
        after: '1'.repeat(40),
        pusher: { kind: 'unknown' },
        at: clock.now,
      })
      await jobs.enqueue(
        'webhooks',
        { hook: over.hook ?? HOOK_ID, repository, path, delivery: written.delivery, event, body: written.body },
        options
      )
      return written
    },
    turn: async (signal = new AbortController().signal) => {
      await schedule.turn({ signal, annotate: () => undefined })
    },
    due: () => queue.lease(jobs.nameOf('webhooks'), { leaseMs: 30000, limit: 100 }),
    codes: () => events.map((event) => (event.type === 'failure' ? event.code : event.type)),
  }
}

/**
 * Parses a delivery's body.
 *
 * @param body - The body as it was sent.
 * @returns The event it holds.
 *
 * @example The delivery id a body carries
 * ```typescript
 * eventOf(delivery.body)['delivery']
 * ```
 */
export function eventOf(body: string): Record<string, unknown> {
  return parse(body) as Record<string, unknown>
}
