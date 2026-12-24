import type { ResolvedRetryPolicy } from '../service/retry'
import type { JsonValue } from '../service/run-contract'
import type { EnqueueOptions, JobQueue, JobQueueDeps, JobQueueMemoryOptions, LeasedJob, LeaseOptions } from './contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { random as mathRandom } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions } from '../service/option-checks'
import { refuse } from './built-in-support'
import {
  backoffMs,
  enqueueProblem,
  jobPolicy,
  jobProblem,
  leasedJob,
  leaseOptionsProblem,
  queueOptionProblems,
  queuePolicy,
  resolveLeaseOptions,
} from './jobs-job'
import { integerOptionProblem, jsonText, nameProblem, tenantProblem } from './rules'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['maxPayloadBytes', 'retry', 'maxJobs'])

/** One job as the queue keeps it. */
interface Held {
  /** The tenant the job was enqueued for. */
  readonly tenant: string
  /** The queue the job waits in. */
  readonly queue: string
  /** The job's id within its tenant. */
  readonly id: string
  /** The place of the job among all that were ever enqueued, which orders two jobs due at one instant. */
  readonly order: number
  /** The payload's JSON text. */
  readonly payloadText: string
  /** The clock's reading when the job was enqueued. */
  readonly createdAt: number
  /** The policy the job was enqueued with, fixed for its life. */
  readonly policy: ResolvedRetryPolicy
  /** When the job is due, while it is not leased. */
  runAt: number
  /** How many attempts are spent. */
  attempts: number
  /** How many times the job was handed out, which is the fence of `complete` and `retry`. */
  delivery: number
  /** When the lease runs out, or `null` while the job is not leased. */
  leaseUntil: number | null
}

/**
 * Builds a job queue in the memory of this process. It holds no timer and nothing to close, and it forgets a job the moment it is completed or dead.
 * A job is delivered at least once: it is counted when it is leased, a lease that runs out makes it due again at that moment while it has an attempt left,
 * and `complete` and `retry` act only for the delivery that still holds it. An `enqueue` while the queue holds `maxJobs` rejects with `store-full`.
 *
 * @param options - The bounds and the retry policy of the queue; each one left out takes its default.
 * @param deps - The clock and the source of jitter, which are `Date.now` and `Math.random` when left out.
 * @returns The queue, frozen.
 * @throws {TypeError} `Invalid memoryJobQueue options:` and one line per option outside its range, a line per problem of `retry` among them, and one per member that is no option.
 *
 * @example Enqueueing a job and working it
 * ```typescript
 * import { memoryJobQueue } from '@hyperfrontend/server/store'
 *
 * const jobs = memoryJobQueue({ retry: { attempts: 8, baseMs: 5000 } })
 * await jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
 * const [job] = await jobs.lease('webhooks', { leaseMs: 30000 })
 * try {
 *   await deliver(job.tenant, job.payload)
 *   await jobs.complete(job)
 * } catch {
 *   await jobs.retry(job) // 'retrying', or 'dead' after the eighth attempt
 * }
 * ```
 */
export function memoryJobQueue(options: JobQueueMemoryOptions = {}, deps: JobQueueDeps = {}): JobQueue {
  checkOptions('memoryJobQueue', options, OPTIONS, (given) => [
    ...queueOptionProblems(given),
    integerOptionProblem('maxJobs', given['maxJobs'], 1, 10000000),
  ])
  const { maxPayloadBytes = 65536, maxJobs = 100000 } = options
  const now = deps.now ?? dateNow
  const random = deps.random ?? mathRandom
  const ofQueue = queuePolicy(options)
  // note: The jobs of each tenant by id, and the last id each tenant was given, which never restarts.
  const tenants = createMap<string, Map<string, Held>>()
  const counters = createMap<string, number>()
  let total = 0
  let enqueued = 0

  const forget = (job: Held): void => {
    const jobs = tenants.get(job.tenant) as Map<string, Held>
    jobs.delete(job.id)
    total -= 1
    if (jobs.size === 0) {
      tenants.delete(job.tenant)
    }
  }
  const all = (): Held[] => [...tenants.values()].flatMap((jobs) => [...jobs.values()])
  // why: a delivery holds its job until something moves it, so a lease that has run out still counts until a `lease` call hands the job back
  const heldBy = (job: LeasedJob): Held | null => {
    refuse(jobProblem(job))
    const held = tenants.get(job.tenant)?.get(job.id)
    return held !== undefined && held.leaseUntil !== null && held.delivery === job.delivery ? held : null
  }
  const handBack = (at: number): void => {
    for (const job of all()) {
      if (job.leaseUntil !== null && job.leaseUntil <= at) {
        if (job.attempts >= job.policy.attempts) {
          forget(job)
        } else {
          // why: the lease was the delay, so the job is due from the moment it ran out and waits no further
          job.runAt = job.leaseUntil
          job.leaseUntil = null
        }
      }
    }
  }

  return freeze({
    enqueue: async (tenant: string, queue: string, payload: JsonValue, enqueueOptions?: EnqueueOptions) => {
      const reading = jsonText(payload, maxPayloadBytes)
      refuse(tenantProblem(tenant), nameProblem(queue), reading.problem, enqueueProblem(enqueueOptions))
      refuse(total >= maxJobs ? 'store-full' : null)
      const id = `${(counters.get(tenant) ?? 0) + 1}`
      const createdAt = now()
      const runAt = createdAt + (enqueueOptions?.delayMs ?? 0)
      const jobs = tenants.get(tenant) ?? createMap<string, Held>()
      enqueued += 1
      total += 1
      counters.set(tenant, (counters.get(tenant) ?? 0) + 1)
      jobs.set(id, {
        tenant,
        queue,
        id,
        order: enqueued,
        payloadText: reading.text as string,
        createdAt,
        policy: jobPolicy(enqueueOptions, ofQueue),
        runAt,
        attempts: 0,
        delivery: 0,
        leaseUntil: null,
      })
      tenants.set(tenant, jobs)
      return freeze({ tenant, queue, id, createdAt, runAt })
    },
    lease: async (queue: string, leaseOptions: LeaseOptions) => {
      refuse(nameProblem(queue), leaseOptionsProblem(leaseOptions))
      const { leaseMs, limit } = resolveLeaseOptions(leaseOptions)
      const at = now()
      handBack(at)
      const due = all()
        .filter((job) => job.queue === queue && job.leaseUntil === null && job.runAt <= at)
        .sort((left, right) => left.runAt - right.runAt || left.order - right.order)
        .slice(0, limit)
      return freeze(
        due.map((job) => {
          job.attempts += 1
          job.delivery += 1
          job.leaseUntil = at + leaseMs
          return leasedJob({
            tenant: job.tenant,
            queue,
            id: job.id,
            payloadText: job.payloadText,
            createdAt: job.createdAt,
            attempt: job.attempts,
            maxAttempts: job.policy.attempts,
            delivery: job.delivery,
            leaseUntil: job.leaseUntil,
          })
        })
      )
    },
    complete: async (job: LeasedJob) => {
      const held = heldBy(job)
      if (held === null) {
        return false
      }
      forget(held)
      return true
    },
    retry: async (job: LeasedJob) => {
      const held = heldBy(job)
      if (held === null) {
        return 'lost' as const
      }
      // why: the wait is computed from the attempts this queue counted, never from what the caller's copy of the job says
      const wait = backoffMs(held.policy, held.attempts, random)
      if (wait === null) {
        forget(held)
        return 'dead' as const
      }
      held.runAt = now() + wait
      held.leaseUntil = null
      return 'retrying' as const
    },
  })
}
