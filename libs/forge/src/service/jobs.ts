/* lint-disable workspace/lib-require-jsdoc-example */
import type { JsonValue } from '@hyperfrontend/server'
import type { EnqueueOptions, JobQueue } from '@hyperfrontend/server/store'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The two queues of an instance, named after its tenant. */
export type QueueKind = 'webhooks' | 'mirror-push'

/** What one queue did in this process since it started. */
export interface QueueCounts {
  /** Jobs this process enqueued. */
  readonly enqueued: number
  /** Jobs this process finished: completed, or ended dead. */
  readonly finished: number
}

/** The instance's queues, and what this process did with them. */
export interface ForgeJobs {
  /** The queue's name: `<tenant>-webhooks` or `<tenant>-mirror-push`, since a queue hands out a job of any tenant. */
  nameOf(kind: QueueKind): string
  /** Enqueues a job and counts it. */
  enqueue(kind: QueueKind, payload: JsonValue, options?: EnqueueOptions): Promise<void>
  /** Counts a job finished. */
  finished(kind: QueueKind): void
  /** The counts of each queue, by its name. */
  counts(): Readonly<Record<string, QueueCounts>>
}

/** The counts of one queue as this process keeps them. */
interface MutableCounts {
  /** Jobs enqueued. */
  enqueued: number
  /** Jobs finished. */
  finished: number
}

// note: The queues, in the order the status lists them.
const KINDS: readonly QueueKind[] = /*#__PURE__*/ freeze(['webhooks', 'mirror-push'])

/**
 * Builds the queues of an instance: the job queue counts nothing, so the status reports only what this process enqueued and finished.
 *
 * @param jobs - The job queue.
 * @param tenant - The instance's tenant.
 * @returns The queues.
 */
export function createJobs(jobs: JobQueue, tenant: string): ForgeJobs {
  const counts = createMap<QueueKind, MutableCounts>(KINDS.map((kind) => [kind, { enqueued: 0, finished: 0 }]))
  const nameOf = (kind: QueueKind): string => `${tenant}-${kind}`
  return freeze({
    nameOf,
    enqueue: async (kind: QueueKind, payload: JsonValue, options?: EnqueueOptions) => {
      await jobs.enqueue(tenant, nameOf(kind), payload, options)
      ;(counts.get(kind) as MutableCounts).enqueued += 1
    },
    finished: (kind: QueueKind) => {
      ;(counts.get(kind) as MutableCounts).finished += 1
    },
    counts: () => fromEntries(KINDS.map((kind) => [nameOf(kind), { ...(counts.get(kind) as QueueCounts) }])),
  })
}
